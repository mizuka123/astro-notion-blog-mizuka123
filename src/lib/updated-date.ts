/**
 * 記事の更新日。
 *
 * 更新日は «中身を直したときだけ手で入れる» 値で、Notion 記事は
 * DB の「更新日」、アーカイブ記事は frontmatter の updated から来る。
 * Notion の last_edited_time は使わない（誤字を直しただけでも変わるため）。
 */

// 日本時間での日付（'YYYY-MM-DD'）にする。日付として読めなければ空文字。
// 'YYYY-MM-DD' は時刻もタイムゾーンも持たないので、そのまま返す。
// 時刻付き（Notion で時刻を入れた場合や、frontmatter にクォート無しで
// 書いて ISO 8601 になった場合）は +9 時間してから UTC として日付を読む。
// getFullYear() などのローカル時刻の関数を使うと、ビルドする環境の
// タイムゾーン（Cloudflare は UTC、手元は JST）で日付が 1 日ずれる
const toJstDate = (value: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}(T.+)?$/.test(value)) {
    return ''
  }
  const time = new Date(value).getTime()
  if (Number.isNaN(time)) {
    return ''
  }
  if (value.includes('T')) {
    return new Date(time + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
  }
  // '2026-02-31' のような実在しない日付は、Date が翌月に繰り越して
  // 読んでしまう。読み直して元の文字列に戻らなければ捨てる
  return new Date(time).toISOString().slice(0, 10) === value ? value : ''
}

/**
 * 記事ページに出す公開日と更新日の組。更新日を出さない記事では null。
 *
 * 更新日が無い、日付として読めない、公開日と同じ日、公開日より前の
 * どれかなら出さない。画面の表示（PostDate.astro）、構造化データの
 * dateModified（SiteHead.astro）、sitemap の lastmod（astro.config.mjs が
 * dateModified を読む）が食い違わないよう、判定はここだけで行う
 */
export const getUpdatedDates = (
  published: string,
  updated: string | undefined
): { published: string; updated: string } | null => {
  const publishedDate = toJstDate(published)
  const updatedDate = toJstDate(updated ?? '')
  // 'YYYY-MM-DD' どうしなので、文字列の比較がそのまま日付の比較になる
  return publishedDate && updatedDate > publishedDate
    ? { published: publishedDate, updated: updatedDate }
    : null
}
