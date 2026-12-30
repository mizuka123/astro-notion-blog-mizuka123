import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import sharp from 'sharp'
import {
  generateOgImage,
  needsEnlargement,
  ogImageName,
  OG_HEIGHT,
  OG_WIDTH,
} from './og-image.ts'

let dir = ''
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'og-image-'))
})
after(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

/**
 * 白地の上下左右を赤・緑・青・黄で縁取った画像から OGP 画像を作り、中央から
 * 外へ白が続く範囲と、そのすぐ外の色を返す。背景も同じ画像から作られて縁の
 * 色を含むので、画面の端からではなく中央から探す
 */
const foregroundOf = async (width: number, height: number, b: number) => {
  const src = path.join(dir, `${width}x${height}.png`)
  const dest = path.join(dir, `${width}x${height}.jpg`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="#fff"/>
    <rect width="${b}" height="${height}" fill="#00f"/>
    <rect x="${width - b}" width="${b}" height="${height}" fill="#ff0"/>
    <rect width="${width}" height="${b}" fill="#f00"/>
    <rect y="${height - b}" width="${width}" height="${b}" fill="#0f0"/>
  </svg>`
  await sharp(Buffer.from(svg)).png().toFile(src)
  await generateOgImage(src, dest)

  const { data, info } = await sharp(dest)
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.equal(info.width, OG_WIDTH)
  assert.equal(info.height, OG_HEIGHT)

  const pixel = (x: number, y: number) => {
    const i = (y * info.width + x) * info.channels
    return [...data.subarray(i, i + 3)]
  }
  // 中央から (dx, dy) の方向へ進み、白でなくなるまでの距離を返す
  const whiteLength = (dx: number, dy: number) => {
    let n = 0
    while (
      pixel(OG_WIDTH / 2 + dx * n, OG_HEIGHT / 2 + dy * n).every((c) => c > 128)
    ) {
      n++
    }
    return n
  }
  return { pixel, whiteLength }
}

// 199x112・600x337・617x324 は実際の記事の画像の大きさ
for (const [width, height] of [
  [199, 112],
  [600, 337],
  [617, 324],
  [100, 100],
  [1672, 941],
  [800, 2000],
]) {
  test(`${width}x${height} を縦横比を保って枠いっぱいに収める`, async () => {
    const scale = Math.min(OG_WIDTH / width, OG_HEIGHT / height)
    const border = Math.max(4, Math.round(Math.min(width, height) / 10))
    const { pixel, whiteLength } = await foregroundOf(width, height, border)

    // 4 辺の縁が、枠いっぱいに収めたときの位置に、元の色で残っていること
    for (const [name, dx, dy, size, color] of [
      ['左', -1, 0, width, [0, 0, 255]],
      ['右', 1, 0, width, [255, 255, 0]],
      ['上', 0, -1, height, [255, 0, 0]],
      ['下', 0, 1, height, [0, 255, 0]],
    ] as const) {
      // 拡大と JPEG の圧縮でにじむので、数 px のずれは許す
      const expected = (size / 2 - border) * scale
      const actual = whiteLength(dx, dy)
      assert.ok(
        Math.abs(actual - expected) <= 5,
        `${name}: ${actual} (expected ${expected})`
      )
      const middle = Math.round((size / 2 - border / 2) * scale)
      const rgb = pixel(OG_WIDTH / 2 + dx * middle, OG_HEIGHT / 2 + dy * middle)
      assert.ok(
        rgb.every((c, k) => Math.abs(c - color[k]) < 40),
        `${name}の色: ${rgb} (expected ${color})`
      )
    }
  })
}

test('幅と高さの両方が枠より小さいときだけ拡大とみなす', () => {
  assert.equal(needsEnlargement(199, 112), true)
  assert.equal(needsEnlargement(1199, 629), true)
  assert.equal(needsEnlargement(1200, 300), false)
  assert.equal(needsEnlargement(400, 630), false)
  assert.equal(needsEnlargement(1672, 941), false)
})

test('拡大した画像だけ名前が変わる', () => {
  assert.equal(ogImageName('photo.png', false), 'og-photo.jpg')
  assert.equal(ogImageName('photo.png', true), 'og-enlarged-photo.jpg')
  assert.equal(
    decodeURIComponent(ogImageName('%E5%86%99%E7%9C%9F.v2.png', true)),
    ogImageName('写真.v2.png', true)
  )
})
