/**
 * One place of the row of the pages: a page number, or the gap the ellipsis stands for.
 */
export type PageItem = {
  /**
   * The kind of the place: a page to go to, or the gap between two stretches of pages.
   */
  readonly kind: 'page' | 'gap'
  /**
   * The page of the place, counted from one (0 for a gap).
   */
  readonly page: number
}

/**
 * How many places the row of the pages holds at most, the two steps and the ellipses included.
 *
 * @remarks
 * The row of the examples of the owner is nine places: the first page, the ellipsis, the five pages around the current
 * one, the ellipsis and the last page (2026-12-12, the owner).
 */
const MAX_SLOTS = 9

/**
 * The places of a row of pages: the current page with two on either side, the first and the last page, and the ellipsis
 * where a stretch of pages is left out.
 *
 * @remarks
 * A list of nine pages or fewer shows every page without an ellipsis (`1 2 3 4 5`); a longer one keeps the places at
 * nine, so the row does not grow with the list (2026-12-12, the owner).
 *
 * @param page The current page, counted from one.
 * @param pageCount How many pages the list has (at least one).
 *
 * @returns The places of the row, in order.
 */
export function pageItemsOf(page: number, pageCount: number): PageItem[] {
  const pages = Math.max(1, Math.trunc(pageCount))

  if (pages <= MAX_SLOTS) {
    return Array.from({ length: pages }, (_, index) => {
      return { kind: 'page' as const, page: index + 1 }
    })
  }

  const start = Math.max(2, page - 2)
  const end = Math.min(pages - 1, page + 2)
  const middle = Array.from({ length: end - start + 1 }, (_, index) => {
    return { kind: 'page' as const, page: start + index }
  })
  let items: PageItem[] = [{ kind: 'page', page: 1 }]

  if (start > 2) {
    items = [...items, { kind: 'gap', page: 0 }]
  }

  items = [...items, ...middle]

  if (end < pages - 1) {
    items = [...items, { kind: 'gap', page: 0 }]
  }

  return [...items, { kind: 'page', page: pages }]
}
