import fs from 'node:fs'
import path from 'node:path'
import type { AstroIntegration } from 'astro'
import sharp from 'sharp'
import { getAllPosts } from '../lib/notion/client'
import { ogImageLocalPath } from '../lib/blog-helpers'
import { generateOgImage, needsEnlargement } from '../lib/og-image'

const localSourcePath = (url: URL): string => {
  const [dir, filename] = url.pathname.split('/').slice(-2)
  // downloadFile() と同じ規約。ディレクトリ名はエンコードのまま、
  // ファイル名は decodeURIComponent した名前で保存されている
  return path.join('public/notion', dir, decodeURIComponent(filename))
}

export default (): AstroIntegration => ({
  name: 'og-image-generator',
  hooks: {
    // featured-image-downloader より後に登録すること。
    // Astro は integrations の配列順に astro:build:start を直列で await する
    // （node_modules/astro/dist/integrations/hooks.js の runHookBuildStart）
    'astro:build:start': async () => {
      const posts = await getAllPosts()

      const rawUrls = posts
        .map((post) => post.FeaturedImage?.Url)
        .filter((url): url is string => !!url)

      const failures: string[] = []

      // 複数の記事が同じ画像を使っていると同じパスへ二重に書き込むことになる。
      // downloadFiles() と同じく、保存先パスをキーに重複を除く
      const urls: URL[] = []
      const seen = new Set<string>()
      for (const rawUrl of rawUrls) {
        let url!: URL
        try {
          url = new URL(rawUrl)
        } catch (err) {
          console.error(`og-image-generator: invalid URL: ${rawUrl}`)
          console.error(err)
          failures.push(`${rawUrl} (invalid URL)`)
          continue
        }
        const key = url.pathname.split('/').slice(-2).join('/')
        if (seen.has(key)) {
          continue
        }
        seen.add(key)
        urls.push(url)
      }

      // 生成し直すかどうかを元画像の更新時刻で判定しようとしたが、
      // downloadFile() は毎回無条件に上書きするため元が常に新しくなり、
      // 判定が効かない。さらに生成パラメータ（サイズやぼかし量）を変えても
      // 時刻は変わらないので、古い画像が残ったことに気づけない。
      // 毎回作り直す方が安全で、実測でも 20 枚で数十秒に収まる
      let generated = 0

      for (const url of urls) {
        const src = localSourcePath(url)

        if (!fs.existsSync(src)) {
          // featured-image-downloader が落とせていれば起こらない。
          // 起きたなら両者のパスの組み立てがずれているということなので、
          // 黙って飛ばさず失敗として扱う
          console.error(`og-image-generator: source not found: ${src}`)
          failures.push(`${src} (source not found)`)
          continue
        }

        // 手元のビルドでは前回の画像が public/notion に残っている。
        // ogImageUrlPath() はあるファイルを使うので、名前が変わったときに
        // 古い方を拾わないよう、生成の前に両方の名前を消しておく
        const dests = [true, false].map((enlarged) =>
          ogImageLocalPath(url, enlarged)
        )

        try {
          dests.forEach((dest) => fs.rmSync(dest, { force: true }))
          const { width, height } = await sharp(src).metadata()
          await generateOgImage(
            src,
            ogImageLocalPath(url, needsEnlargement(width, height))
          )
          generated++
        } catch (err) {
          // 途中まで書かれた JPEG が残ると、ogImageUrlPath() が
          // 「生成済み」と判定して壊れた画像を og:image にしてしまう。
          // downloadFile() と同じく消しておく。
          // 後始末の失敗で本来のエラーを覆い隠さないよう、ここでは投げない
          try {
            dests.forEach((dest) => fs.rmSync(dest, { force: true }))
          } catch (cleanupErr) {
            console.error(
              `og-image-generator: failed to remove ${dests.join(', ')}`
            )
            console.error(cleanupErr)
          }
          console.error(`og-image-generator: failed to generate from ${src}`)
          console.error(err)
          failures.push(src)
        }
      }

      console.log(
        `og-image-generator: generated ${generated} of ${urls.length}` +
          ` (${rawUrls.length} posts with a featured image)`
      )

      // 黙って元画像にフォールバックすると、数 MB の画像が OGP として
      // 配信され続けても誰も気づかない。downloadFiles() と同じく、
      // 1 件でも失敗したらビルドを止める
      if (failures.length > 0) {
        throw new Error(
          `og-image-generator: ${failures.length} of ${urls.length} images failed:\n` +
            failures.map((failure) => `  - ${failure}`).join('\n')
        )
      }
    },
  },
})
