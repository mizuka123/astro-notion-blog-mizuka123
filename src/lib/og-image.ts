import sharp from 'sharp'

// 相対 import を持たせないこと。node --test が型を落とすだけで直接読み込む
// ため、拡張子なしの import があると og-image.test.ts が動かなくなる

// OGP の推奨サイズ。Twitter の summary_large_image も Facebook も
// 1.91:1 で切り出すため、この比率で作っておけば切られない
export const OG_WIDTH = 1200
export const OG_HEIGHT = 630

// 元画像を引き伸ばしてぼかした背景の上に、全体が収まるように拡大・縮小した
// 画像を重ねる。切り取らずに 1.91:1 を埋めるための手法
const BACKGROUND_BLUR = 24

const JPEG_QUALITY = 80

/**
 * 枠に収めるのに拡大が要る大きさか。幅と高さのどちらかが枠以上なら、
 * 収めるには縮小（か等倍）になるので false
 */
export const needsEnlargement = (width: number, height: number): boolean =>
  width < OG_WIDTH && height < OG_HEIGHT

/**
 * 生成した OGP 画像のファイル名。
 *
 * 拡大した画像は別の名前にする。以前は拡大せずに `og-<名前>.jpg` へ
 * 書いていたので、同じ名前のまま中身だけ変えると、X などの SNS が URL を
 * キーに持っている古い画像を使い続ける。中身が変わらない大きい画像の
 * URL は変えない。拡大した画像の作り方を次に変えるときは、この接頭辞も変えること。
 *
 * `og-` と `.jpg` は ASCII なので、エンコード済みの名前に付けてから
 * デコードしても、デコードしてから付けても同じ結果になる。
 * そのため URL 用とディスク用で同じ関数を使い回せる。
 * ただし拡張子のドットがパーセントエンコード（%2E）されている場合は
 * 拡張子を剥がせず og-<名前>.jpg.jpg のような名前になる。
 * encodeURIComponent はドットをエンコードしないので実際には起きないが、
 * 「どんな名前でも同じ」ではないことは書いておく
 */
export const ogImageName = (filename: string, enlarged: boolean): string =>
  `${enlarged ? 'og-enlarged-' : 'og-'}${filename.replace(/\.[^.]+$/, '')}.jpg`

/** src から 1200x630 の OGP 画像を作って dest に書く */
export const generateOgImage = async (
  src: string,
  dest: string
): Promise<void> => {
  const background = await sharp(src)
    .resize(OG_WIDTH, OG_HEIGHT, { fit: 'cover' })
    .blur(BACKGROUND_BLUR)
    .toBuffer()

  // 枠より小さい画像も拡大する。以前は前景がぼやけるのを避けて
  // withoutEnlargement を付けていたが、199x112 のような画像がカードの中央に
  // 小さく浮き、何の画像か分からなかった。多少ぼやけても大きく見せる
  const foreground = await sharp(src)
    .resize(OG_WIDTH, OG_HEIGHT, { fit: 'inside' })
    .toBuffer()

  await sharp(background)
    .composite([{ input: foreground, gravity: 'center' }])
    .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
    .toFile(dest)
}
