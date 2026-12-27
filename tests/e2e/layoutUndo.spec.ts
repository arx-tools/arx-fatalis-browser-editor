import { expect, test, type Page } from '@playwright/test'
import type { LayoutNode } from '../../src/editor/modules/layout/layoutNode.ts'
import { editorUrl, waitForLayoutSettled } from './support/editor.ts'

/**
 * The box of a widget on the dock, in whole pixels.
 *
 * @param page The page to read.
 * @param kind The kind of the widget.
 *
 * @returns The box of its node.
 */
async function boxOf(page: Page, kind: string): Promise<{ left: number; top: number; width: number; height: number }> {
  return await page.locator(`.lm-DockPanel-widget[data-widget-kind="${kind}"]`).evaluate((node) => {
    const box = node.getBoundingClientRect()

    return {
      left: Math.round(box.left),
      top: Math.round(box.top),
      width: Math.round(box.width),
      height: Math.round(box.height),
    }
  })
}

/**
 * A step back of a layout keeps the ratios of its flexible children.
 *
 * @remarks
 * The first layout of the dock used to be built from the weights of the tree, where a flexible child is a share of the
 * space the locks leave and lumino reads every weight as a share of the whole split: a ratio next to a locked pixel
 * size collapsed to the css minimums, and the pass wrote the collapsed 50-50 back as a new state — the step looked like
 * a redo (the owner's bug, 2026-11-09).
 */
test('a step back to another ratio of two free widgets keeps the layout and the history', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })

  // two states of the same column: the first has the fixed view at 0.6, the second at 0.5
  const factory: LayoutNode = {
    type: 'split',
    orientation: 'vertical',
    sizes: [
      { kind: 'auto', ratio: 0.5 },
      { kind: 'auto', ratio: 0.5 },
    ],
    children: [
      { type: 'widget', kind: '3d-view' },
      { type: 'widget', kind: 'fixed-view' },
    ],
  }
  const first: LayoutNode = {
    ...factory,
    sizes: [
      { kind: 'auto', ratio: 0.4 },
      { kind: 'auto', ratio: 0.6 },
    ],
  }

  await page.addInitScript(
    (states: string) => {
      localStorage.setItem('layoutPreset', JSON.stringify('layout-1'))
      localStorage.setItem('layoutList', JSON.stringify([{ id: 'layout-1', label: 'Layout 1', custom: true }]))
      localStorage.setItem(
        'layoutHistories',
        JSON.stringify({ 'layout-1': { states: JSON.parse(states) as unknown, index: 1 } }),
      )
    },
    JSON.stringify([first, factory]),
  )

  await page.goto(editorUrl())
  await waitForLayoutSettled(page)

  // the factory state first: the two widgets are the same height
  const viewBefore = await boxOf(page, '3d-view')
  const fixedBefore = await boxOf(page, 'fixed-view')

  expect(Math.abs(viewBefore.height - fixedBefore.height)).toBeLessThanOrEqual(2)

  // the step of the row, and the first state comes back
  await page.locator('header button[aria-label="Presets"]').click()
  await page
    .locator('.preset-row', { hasText: /^Layout 1/ })
    .locator('button.step')
    .first()
    .click()
  await waitForLayoutSettled(page)

  const view = await boxOf(page, '3d-view')
  const fixed = await boxOf(page, 'fixed-view')
  const share = view.height / (view.height + fixed.height)

  expect(share).toBeGreaterThan(0.37)
  expect(share).toBeLessThan(0.43)

  // and the step is where it went: the history has two states, and the cursor is on the first one. The write of the
  // histories is debounced, so the storage is asked until it has the step (a kept dock settles faster than a rebuilt one)
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() => {
        return localStorage.getItem('layoutHistories')
      })

      if (stored === null) {
        return undefined
      }

      const entry = (JSON.parse(stored) as { 'layout-1': { states: unknown[]; index: number } })['layout-1']

      return { states: entry.states.length, index: entry.index }
    })
    .toEqual({ states: 2, index: 0 })
})
