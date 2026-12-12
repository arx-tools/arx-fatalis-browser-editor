import { describe, it, type TestContext } from 'node:test'
import { pageItemsOf } from '../../../src/editor/modules/pager.ts'

/**
 * The places of a row of pages, as `1 … 48 49 50 51 52 … 100` for the eye of the test.
 *
 * @param page The current page.
 * @param pageCount How many pages the list has.
 *
 * @returns The places, in one line.
 */
function rowOf(page: number, pageCount: number): string {
  return pageItemsOf(page, pageCount)
    .map((item) => {
      if (item.kind === 'gap') {
        return '…'
      }

      return String(item.page)
    })
    .join(' ')
}

void describe('pageItemsOf', () => {
  void it('shows a short list without an ellipsis', (t: TestContext) => {
    t.assert.strictEqual(rowOf(2, 5), '1 2 3 4 5')
    t.assert.strictEqual(rowOf(9, 9), '1 2 3 4 5 6 7 8 9')
  })

  void it('keeps two pages on either side of the current one, and the ends', (t: TestContext) => {
    t.assert.strictEqual(rowOf(50, 100), '1 … 48 49 50 51 52 … 100')
    t.assert.strictEqual(rowOf(101, 125), '1 … 99 100 101 102 103 … 125')
  })

  void it('meets the first page without an ellipsis after it', (t: TestContext) => {
    t.assert.strictEqual(rowOf(1, 100), '1 2 3 … 100')
    t.assert.strictEqual(rowOf(2, 100), '1 2 3 4 … 100')
    t.assert.strictEqual(rowOf(3, 100), '1 2 3 4 5 … 100')
  })

  void it('meets the last page without an ellipsis before it', (t: TestContext) => {
    t.assert.strictEqual(rowOf(100, 100), '1 … 98 99 100')
    t.assert.strictEqual(rowOf(99, 100), '1 … 97 98 99 100')
  })

  void it('keeps the row at nine places at most', (t: TestContext) => {
    t.assert.strictEqual(pageItemsOf(50, 100).length, 9)
    t.assert.ok(pageItemsOf(10, 10).length <= 9)
    t.assert.ok(pageItemsOf(1, 100).length <= 9)
  })
})
