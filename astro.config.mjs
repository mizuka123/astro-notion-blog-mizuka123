import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import icon from 'astro-icon';
import { CUSTOM_DOMAIN, BASE_PATH } from './src/server-constants';
import { stripBasePath } from './src/lib/blog-helpers';
import CoverImageDownloader from './src/integrations/cover-image-downloader';
import CustomIconDownloader from './src/integrations/custom-icon-downloader';
import FeaturedImageDownloader from './src/integrations/featured-image-downloader';
import FileIconDownloader from './src/integrations/file-icon-downloader';
import OgImageGenerator from './src/integrations/og-image-generator';
import PublicNotionCopier from './src/integrations/public-notion-copier';
import rehypeArchiveHeadings from './src/lib/rehype-archive-headings';
import rehypeArchiveSrcset from './src/lib/rehype-archive-srcset';
import rehypeImageDimensions from './src/lib/rehype-image-dimensions';
import remarkArchiveDescription from './src/lib/remark-archive-description';
import remarkArchiveImages from './src/lib/remark-archive-images';
import remarkArchiveRawImageDimensions from './src/lib/remark-archive-raw-image-dimensions';
import remarkArchiveRelativeImages from './src/lib/remark-archive-relative-images';
import rehypeLazyImages from './src/lib/rehype-lazy-images';
import rehypeProductBox from './src/lib/rehype-product-box';
import sitemap from '@astrojs/sitemap';

/*
 * sitemap に載せないページ。
 *
 * これまで sitemap() は無指定で、出力された 643 ページのうち 642 件
 * （sitemap が元から外す 404.html を除く全部）が載っていた。今回
 * /category/ と /tag/ を 299 ページ増やすが、そのうち 186 ページ
 * （カテゴリー pc-web の 1 件 + タグ 185 件）には noindex を出している。
 * 「インデックスするな」と書いたページを sitemap で「インデックスしろ」と
 * 差し出すのは自己矛盾で、Google は sitemap 全体の信頼度を下げる。
 *
 * 判定は «出来上がった HTML に noindex が入っているか» で行う。
 * どのページを noindex にするかは src/lib/archive-taxonomy.ts が決めていて
 * （記事数が INDEX_MIN_POSTS 未満か、記事集合が他のタクソノミーと完全一致
 * するか）、ページ側はその結果を noindex として出しているだけ。
 * ここで同じ条件をもう一度書くと、条件を足したときに «noindex なのに
 * sitemap に載る» 食い違いが生まれる。出力を見れば食い違いようがない。
 *
 * ここで frontmatter を読み直さないのには別の理由もある。astro.config.mjs は
 * Markdown プラグインが入る前に評価されるため、この文脈で
 * import.meta.glob('src/pages/archive/*.md') を実行すると .md の解析に
 * 失敗して設定の読み込みごと落ちる（実際に落ちた）。
 *
 * @astrojs/sitemap の filter は astro:build:done、つまり全ページを
 * 書き出した後に呼ばれるので、この時点で dist の HTML は揃っている。
 *
 * この «出力を読む» 作りのせいで、integrations の並びに制約がある。
 * astro:build:done で dist の HTML を «後加工する» インテグレーションを
 * 下の sitemap() より «後ろ» に足さないこと。Astro は build:done を
 * integrations の登録順に呼ぶので、後ろに置いたものが noindex の meta を
 * 足したり消したりしても、sitemap はもう判定を終えている。
 * 現在 build:done を持つのは src/integrations/public-notion-copier.ts だけで
 * （実測、src 配下の build:done は 1 件）、書き込み先が dist/notion 配下に
 * 閉じている＝ページの HTML を触らないので、sitemap() より前にある今の
 * 並びでも後ろでも結果は変わらない。無害なのは «たまたま» ではなく
 * 書き込み範囲が閉じているからで、そこが変わったら並びも見直すこと
 */
// outDir は下の defineConfig で指定していない＝既定の ./dist。
// もし outDir を変えるなら、ここも合わせること
const DIST_DIR = fileURLToPath(new URL('./dist', import.meta.url));

// robots の meta は SiteHead.astro が <head> のほぼ先頭に出す。
// 全文を読むと 900 ページ分の HTML（数十 MB）をビルドの最後に
// 読み込むことになるので、先頭だけで足りる大きさに切る
const HEAD_BYTES = 4096;

const hasNoindexMeta = (filePath) => {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(HEAD_BYTES);
    const read = fs.readSync(fd, buffer, 0, HEAD_BYTES, 0);
    // content の «一部に» noindex があれば拾う。以前は content="noindex" と
    // 完全一致で見ていたが、それは src/components/SiteHead.astro が今ちょうど
    // その 1 語だけを出しているから通っていただけで、'noindex, follow' のような
    // «robots の書式として普通の» 追記をした瞬間にどのページもマッチしなくなり、
    // 183 ページが無言で sitemap に戻る（ビルドも lint も通ってしまう）。
    // SiteHead.astro 側の meta の直前にも、この正規表現の存在を注記してある。
    //
    // name と content を先読みで別々に見ているのは、属性の «順序» に
    // 依存しないため。name="robots" が content より前に来ることを当てに
    // すると、SiteHead.astro 側で属性を並べ替えただけで（出力する値は
    // 何も変えていないのに）186 ページが無言で sitemap に戻る
    return /<meta(?=[^>]*name="robots")[^>]*content="[^"]*noindex/.test(
      buffer.toString('utf8', 0, read)
    );
  } catch {
    // 読めなかったページは «載せる» 側に倒す。sitemap から取りこぼすと
    // 新しいページが発見されなくなるのに対し、余分に載っているだけなら
    // ページ側の noindex が効いて実害が出ない
    return false;
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd);
    }
  }
};

// sitemap の URL に対応する dist の HTML のパス。URL として読めなければ null
const pageFilePath = (page) => {
  let pathname;
  try {
    // filter に渡るのは site を含む絶対 URL。日本語スラッグは
    // %E6%B0%B4... の形で来るので、実ファイル名に戻してから突き合わせる
    pathname = decodeURIComponent(new URL(page).pathname);
  } catch {
    return null;
  }

  // BASE_PATH は URL には入るが dist の中には入らないので剥がす。
  // build.format は未指定＝既定の 'directory' なので、/category/gadget/ は
  // dist/category/gadget/index.html に対応する
  const relative = stripBasePath(pathname).replace(/^\/+/, '');
  return path.join(DIST_DIR, relative, 'index.html');
};

const isIndexablePage = (page) => {
  const filePath = pageFilePath(page);
  return filePath === null || !hasNoindexMeta(filePath);
};

/*
 * 更新日がある記事だけ sitemap に lastmod を入れる。
 *
 * 更新日は SiteHead.astro が記事の JSON-LD に出した dateModified を読む。
 * noindex と同じく出力を見るので、ページの申告と sitemap が食い違わない。
 * dateModified が無いページには lastmod を入れない（公開日でもビルド日時でも
 * 代用しない）。
 *
 * JSON-LD は <head> の先頭 4096 バイトに収まる保証が無いので全文を読む。
 * 対象は sitemap に載るページだけで、同期で読んでもビルド時間には響かない。
 *
 * ここから例外を投げないこと。@astrojs/sitemap は serialize の例外を
 * ログに出すだけで、ビルドは成功したまま sitemap が作られなくなる
 */
const addLastmod = (item) => {
  const filePath = pageFilePath(item.url);
  if (filePath === null) {
    return item;
  }
  try {
    const jsonLd = fs
      .readFileSync(filePath, 'utf8')
      .match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
    const lastmod = jsonLd && JSON.parse(jsonLd[1]).dateModified;
    return lastmod ? { ...item, lastmod } : item;
  } catch {
    return item;
  }
};

const getSite = function () {
  if (CUSTOM_DOMAIN) {
    return new URL(BASE_PATH, `https://${CUSTOM_DOMAIN}`).toString();
  }
  if (process.env.VERCEL && process.env.VERCEL_URL) {
    return new URL(BASE_PATH, `https://${process.env.VERCEL_URL}`).toString();
  }
  if (process.env.CF_PAGES) {
    if (process.env.CF_PAGES_BRANCH !== 'main') {
      return new URL(BASE_PATH, process.env.CF_PAGES_URL).toString();
    }
    return new URL(
      BASE_PATH,
      `https://${new URL(process.env.CF_PAGES_URL).host
        .split('.')
        .slice(1)
        .join('.')}`
    ).toString();
  }

  return new URL(BASE_PATH, 'http://localhost:4321').toString();
};

// https://astro.build/config
export default defineConfig({
  site: getSite(),
  base: BASE_PATH,
  // Astro 7 で compressHTML の既定が true から 'jsx' に変わった。'jsx' は
  // 改行をまたぐ要素間の空白を消す（React と同じ規則）。既定のままビルド
  // すると全 1030 ページで表示上の空白が変わった（実測。フッターの
  // 「Powered by astro-notion-blog」が「Powered byastro-notion-blog」に、
  // サイト名のアイコンと「みずかるちゃー」の間の空白が消える、など）。
  // 見た目を Astro 5 から変えないよう、従来の既定値を明示しておく
  compressHTML: true,
  markdown: {
    // Shiki は 1 行のトークン化が tokenizeTimeLimit（既定 500ms）を超えると、
    // その行の残りを色の無い 1 トークンにして打ち切る。ビルドで最初に出てくる
    // 言語の最初の行は正規表現のコンパイルを抱えていて遅く（archive/5093 の
    // 1 つ目の php で、何もしていない状態でも約 260ms）、ビルドの負荷次第で
    // 500ms を超えて途中から色が付かなくなる。ハイライトの結果がビルドごとに
    // 揺れていた（#160）のはこのため。
    // Astro の shikiConfig には時間制限を渡す項目が無いので、codeToHast に
    // 渡るオプションを preprocess で書き換えて制限を外す（0 = 無制限）。
    // Astro は highlight のたびにオプションのオブジェクトを新しく作るので、
    // 書き換えは他の呼び出しに漏れない。
    // 代償: 時間制限は、正規表現がいつまでも終わらない事故への Shiki の保険で、
    // 無制限にすると、そうした行があればビルドがそこで止まる。
    // それでも制限を «引き上げる» のではなく «外す» のは、有限の制限だと
    // 超えたときに黙って色分けが崩れる（#160 の問題そのもの）から。
    // 止まれば気づけるが、黙って崩れると気づけない。
    // 対象のアーカイブ記事のコードブロックは 6 つ（php 3、html 2、shell 1）で、
    // 中身は固定（アーカイブ記事は増えない）。
    // Notion 記事のコードブロック（src/components/notion-blocks/Code.astro）は
    // Prism で色付けしていて、この設定の影響を受けない
    shikiConfig: {
      transformers: [
        {
          name: 'no-tokenize-time-limit',
          preprocess(_code, options) {
            options.tokenizeTimeLimit = 0;
          },
        },
      ],
    },
    // Astro 7 から Markdown の既定の処理系が remark/rehype（unified）ではなく
    // Sätteri になり、下の remark/rehype プラグインはそのままでは走らない。
    // プラグインはどれも unified の mdast/hast を前提に書いてあるので、
    // @astrojs/markdown-remark の unified() を処理系に明示して従来どおり動かす。
    // markdown.remarkPlugins / rehypePlugins に直接置く書き方も Astro が
    // unified() に寄せて動かしてはくれるが、非推奨で警告が出るためこちらに移した
    processor: unified({
      // カエレバの商品ボックスがばらけた <p> のままだと、
      // 自動広告が商品名と購入リンクの間に入る。1 つの要素にまとめる。
      // そのうえで自前の画像に loading="lazy" と width/height を付ける。
      // rehypeProductBox は <p> を <div> で包み直すだけで画像の順序を
      // 変えないため、3 つの順序はどれでも結果は同じ。
      // rehypeArchiveHeadings が触るのは見出しのタグ名と className で、
      // 他の 3 つは <p> <a> <div> と <img> しか触らない。触る集合が
      // 交わらないので、これもどこに置いても結果は変わらない。
      // rehypeArchiveSrcset は画像に srcset と sizes を足すだけで（#134）、
      // 寸法は width / height を読まずに自分でファイルから読むので、
      // これも順序に依存しない
      rehypePlugins: [
        rehypeProductBox,
        rehypeLazyImages,
        rehypeImageDimensions,
        rehypeArchiveSrcset,
        rehypeArchiveHeadings,
      ],
      // 本文から meta description を作る。frontmatter に description の
      // 項目が無いため、remark 側で file.data.astro.frontmatter に書き込む。
      // remarkArchiveImages は本文のローカル画像の URL を同じ仕組みで渡し、
      // LayoutMd.astro が og:image と JSON-LD の image を選ぶのに使う。
      // 2 つは frontmatter の別の項目を書くだけなので順序は結果に影響しない。
      // remarkArchiveRelativeImages は生 HTML の <img src="images/..."> を
      // /archive/images/... に直す（#126）。remarkArchiveImages より前に置き、
      // 直した URL を本文の画像として拾わせる。remarkArchiveDescription は
      // html ノードを読まないので、こちらとの順序は結果に影響しない。
      // remarkArchiveRawImageDimensions は生 HTML の <img> に width / height を
      // 足す（#152。rehypeImageDimensions からは生 HTML が見えないため）。
      // src が /archive/images/ になっていないと対象外と判定するので、
      // 必ず remarkArchiveRelativeImages の «後» に置くこと。前に置くと
      // 12 個とも黙って寸法が付かない。remarkArchiveImages は src だけを
      // 読むので、属性が増えても拾う URL は変わらない
      remarkPlugins: [
        remarkArchiveRelativeImages,
        remarkArchiveRawImageDimensions,
        remarkArchiveDescription,
        remarkArchiveImages,
      ],
    }),
  },
  integrations: [
    icon(),
    CoverImageDownloader(),
    CustomIconDownloader(),
    FeaturedImageDownloader(),
    // FeaturedImageDownloader の後であること。落としたファイルを読んで
    // OGP 用の 1200x630 を作る
    OgImageGenerator(),
    FileIconDownloader(),
    PublicNotionCopier(),
    sitemap({ filter: isIndexablePage, serialize: addLastmod }),
  ],
});
