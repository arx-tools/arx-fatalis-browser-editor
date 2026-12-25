import { expect, test, type Page } from '@playwright/test'
import { testLayout } from '../support/layouts.ts'
import { editorUrlForLevel, seedLayout, waitForLevel } from './support/editor.ts'

/**
 * The number of blue pixels on the overlay of the top view.
 *
 * @remarks
 * The fixed views draw the fog on the 2D overlay, over the dots of the lights: a see-through blue fill and a solid blue
 * outline, so a pixel of the circle has a blue channel and no red or green.
 *
 * @param page The page of the editor.
 *
 * @returns The count of the pixels of the circles.
 */
async function fogPixelsOf(page: Page): Promise<number> {
  return await page.locator('[data-widget-kind="fixed-view"] canvas.lights').evaluate((node) => {
    const canvas = node as HTMLCanvasElement
    const context = canvas.getContext('2d')

    if (context === null) {
      return 0
    }

    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    let count = 0

    for (let index = 0; index < data.length; index = index + 4) {
      const red = data[index] ?? 0
      const green = data[index + 1] ?? 0
      const alpha = data[index + 3] ?? 0

      if (alpha > 0 && red < 60 && green < 60) {
        count = count + 1
      }
    }

    return count
  })
}

test('the fogs of the level are drawn, and F turns them off and on', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.addInitScript(() => {
    localStorage.removeItem('fogsVisible')
    localStorage.removeItem('zonesVisible')
  })

  await page.goto(editorUrlForLevel(1))

  const view = page.locator('[data-widget-kind="3d-view"]')
  const stage = view.locator('[data-fogs]')

  await expect(stage).toBeVisible()
  await expect
    .poll(
      async () => {
        return Number(await stage.getAttribute('data-fogs'))
      },
      { timeout: 90_000 },
    )
    .toBeGreaterThan(0)

  const keys = page.locator('[data-widget-kind="keyboard-shortcuts"]')

  await expect(keys.getByText('Fogs', { exact: true })).toBeVisible()
  // the fogs start on, the zones start off: the two reads of the level have their own defaults
  await expect(keys.getByRole('button', { name: 'Hide the fogs' })).toHaveAttribute('aria-pressed', 'true')
  await expect(keys.getByRole('button', { name: 'Show the zones' })).toHaveAttribute('aria-pressed', 'false')

  await page.keyboard.press('KeyF')

  await expect(keys.getByRole('button', { name: 'Show the fogs' })).toHaveAttribute('aria-pressed', 'false')

  await page.keyboard.press('KeyF')

  await expect(keys.getByRole('button', { name: 'Hide the fogs' })).toHaveAttribute('aria-pressed', 'true')
})

test('the top view draws the fog as a blue circle, and F takes it away', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, testLayout)
  await page.addInitScript(() => {
    localStorage.removeItem('fogsVisible')
    localStorage.removeItem('lightsVisible')
  })

  await page.goto(editorUrlForLevel(1))
  await waitForLevel(page)

  const overlay = page.locator('[data-widget-kind="fixed-view"] canvas.lights')

  await expect(overlay).toBeVisible()
  // the circle is on the overlay of the view, not in its 3D scene: the fog is a read of the level, over the dots of the
  // lights
  await expect
    .poll(
      async () => {
        return await fogPixelsOf(page)
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)

  await page.keyboard.press('KeyF')

  await expect
    .poll(
      async () => {
        return await fogPixelsOf(page)
      },
      { timeout: 60_000 },
    )
    .toBe(0)

  await page.keyboard.press('KeyF')

  await expect
    .poll(
      async () => {
        return await fogPixelsOf(page)
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)
})
