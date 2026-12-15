import { getAllPosts, getDatabase } from '../lib/notion/client'
import { getPostLink } from '../lib/blog-helpers'
import { archiveEntries } from '../lib/archive-frontmatter'

/**
 * /llms.txt。AI（ChatGPT・Claude・Perplexity など）がサイトの中身を
 * 把握するための、記事の一覧を Markdown で書いたテキスト。
 * 形式は https://llmstxt.org/ の提案に沿う（H1 にサイト名、引用に概要、
 * H2 ごとにリンクの一覧）。
 *
 * 載せるのは検索エンジンにも見せている記事だけ。noindex にした薄い
 * アーカイブ記事（#183）と下書きは載せない。«検索には出さないが AI には
 * 読ませる» という食い違いを作らないため。
 *
 * 新しい記事には Notion の Excerpt を説明として添える。アーカイブ記事の
 * 説明文は remark プラグインが本文から作るもので、frontmatter だけを
 * 読む archive-frontmatter.ts からは取れないので、タイトルと日付だけにする
 */
export async function GET() {
  const [posts, database] = await Promise.all([getAllPosts(), getDatabase()])
  const site = import.meta.env.SITE

  // Markdown のリンク文字列に入ると壊れる角括弧と改行を除く
  const clean = (text: string): string =>
    text.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim()

  const postLines = posts.map((post) => {
    const url = new URL(getPostLink(post.Slug), site).toString()
    const excerpt = clean(post.Excerpt)
    return `- [${clean(post.Title)}](${url})${excerpt ? `: ${excerpt}` : ''}`
  })

  const archiveLines = archiveEntries
    .filter((entry) => !entry.frontmatter.draft && !entry.frontmatter.noindex)
    .slice()
    .sort((a, b) => b.frontmatter.date.localeCompare(a.frontmatter.date))
    .map(
      (entry) =>
        `- [${clean(entry.frontmatter.title)}](${new URL(entry.url, site).toString()}): ${entry.frontmatter.date}`
    )

  const body = [
    `# ${clean(database.Title)}`,
    '',
    `> ${clean(database.Description)}`,
    '',
    '個人ブログです。実際に買って使ったカメラ・ガジェットのレビューを中心に、趣味の記事を書いています。',
    '',
    '## 新しい記事',
    '',
    ...postLines,
    '',
    '## アーカイブ記事（2014 年以降、WordPress 時代の記事）',
    '',
    ...archiveLines,
    '',
  ].join('\n')

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}
