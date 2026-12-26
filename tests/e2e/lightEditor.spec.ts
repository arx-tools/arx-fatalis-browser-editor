import { expect, test, type Page } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { editorUrl, nextFrames, screenshotDifference, seedLayout, waitForLayoutSettled } from './support/editor.ts'

/**
 * The layout of the light work without the Light Editor: the list and the walkable view.
 */
const LIST_ONLY_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.lightInspector },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
} as const

/**
 * Opens the Lighter preset, where the Light Editor and the Light Inspector sit under the controls.
 *
 * @param page The page of the test.
 */
async function openLighter(page: Page): Promise<void> {
  await page.goto(editorUrl())
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)
}

/**
 * Picks the first light of the list.
 *
 * @param page The page of the test.
 */
async function pickFirstLight(page: Page): Promise<void> {
  await page.locator('[data-widget-kind="light-inspector"] .light').first().click()
}

test('the Light Editor writes the intensity of a light, and the undo takes it back', async ({ page }) => {
  await openLighter(page)
  await pickFirstLight(page)

  const editor = page.locator('[data-widget-kind="light-editor"]')
  const intensity = editor.locator('input[aria-label="Intensity"]')

  await expect(intensity).not.toHaveValue('')

  const before = await intensity.inputValue()

  await intensity.fill('2.5')
  await intensity.press('Tab')

  await expect(page.getByRole('button', { name: /Undo/ })).toBeEnabled()

  await page.getByRole('button', { name: /Undo/ }).click()

  await expect(intensity).toHaveValue(before)
})

/**
 * A number field keeps the value of the light while the text is not a number, and shows the red edge.
 *
 * @remarks
 * A half cleared field must not blank the light of the level (2026-11-21, the owner): the text stays as it is typed, the
 * light keeps the value it had, and the edge of the field says the text is not a number. Leaving the field puts the
 * number back, the way the camera form does.
 */
test('a number field keeps the value when the text is not a number, and shows the red edge', async ({ page }) => {
  await openLighter(page)
  await pickFirstLight(page)

  const editor = page.locator('[data-widget-kind="light-editor"]')
  const intensity = editor.locator('input[aria-label="Intensity"]')

  await expect(intensity).not.toHaveValue('')

  const before = await intensity.inputValue()

  // a text that is not a number: the red edge, and the text stays as typed
  await intensity.fill('abc')
  await expect(intensity).toHaveClass(/invalid/)
  await expect(intensity).toHaveValue('abc')

  // an emptied field is not a number either: the same edge, and the light keeps its value under the text
  await intensity.fill('')
  await expect(intensity).toHaveClass(/invalid/)

  // leaving the field puts the number of the light back, and the edge goes
  await intensity.blur()
  await expect(intensity).toHaveValue(before)
  await expect(intensity).not.toHaveClass(/invalid/)
})

test('a selection of different lights is refused with its reasons', async ({ page }) => {
  await openLighter(page)

  const inspector = page.locator('[data-widget-kind="light-inspector"]')

  await inspector.locator('.light').nth(0).click()
  await inspector
    .locator('.light')
    .nth(1)
    .click({ modifiers: ['Shift'] })

  const editor = page.locator('[data-widget-kind="light-editor"]')

  await expect(editor).toContainText("Can't edit lights on selection:")
  await expect(editor.locator('input[aria-label="Intensity"]')).toHaveCount(0)
})

test('the color picker changes the color of the light', async ({ page }) => {
  await openLighter(page)
  await pickFirstLight(page)

  const editor = page.locator('[data-widget-kind="light-editor"]')
  // the patch of the picker is the color: the hex is not on the widget any more (2026-11-23, the owner)
  const swatch = editor.locator('.LightColorPicker .ColorSwatch').first()

  await expect(swatch).toBeVisible()

  // the patch is a square, as tall as the three sliders, in every browser. The width comes from a `ResizeObserver` of
  // the sliders, which fires on the frame after the mount: the test polls the two boxes until they agree, instead of
  // reading the first layout (a flake under the load of the suite, when the 52 px default was measured, TODO 334)
  await expect
    .poll(
      async () => {
        return await editor.evaluate((widget) => {
          const patch = widget.querySelector<HTMLElement>('.swatch')
          const sliders = widget.querySelector<HTMLElement>('.sliders')

          if (patch === null || sliders === null) {
            return 'the light editor has no patch or sliders'
          }

          const patchBox = patch.getBoundingClientRect()
          const slidersBox = sliders.getBoundingClientRect()
          const width = Math.round(patchBox.width)
          const height = Math.round(patchBox.height)
          const slidersHeight = Math.round(slidersBox.height)

          if (width === height && height === slidersHeight) {
            return 'the patch is a square, as tall as the sliders'
          }

          return `the patch is ${String(width)}×${String(height)}, the sliders are ${String(slidersHeight)} tall`
        })
      },
      { timeout: 10_000 },
    )
    .toBe('the patch is a square, as tall as the sliders')

  const before = await swatch.evaluate((node) => {
    return getComputedStyle(node).backgroundColor
  })

  await editor.locator('input[aria-label="Hue"]').first().fill('200')

  await expect
    .poll(async () => {
      return await swatch.evaluate((node) => {
        return getComputedStyle(node).backgroundColor
      })
    })
    .not.toBe(before)
  await expect(page.getByRole('button', { name: /Undo/ })).toBeEnabled()
})

/**
 * The debug spheres of the falloff are off, and the switch of each is kept in the local storage.
 *
 * @remarks
 * The game's debug view draws the fall start sphere in green and the fall end in red around a light; the editor shows
 * them for the light the editor edits, on a switch of its own, so they do not come with the hover (2026-11-23, the
 * owner, TODO 249). The switches are view preferences of the browser: the local storage keeps them.
 */
test('the fall sphere switches start off, and the local storage keeps them', async ({ page }) => {
  await openLighter(page)
  await pickFirstLight(page)

  const editor = page.locator('[data-widget-kind="light-editor"]')
  const fallStart = editor.getByRole('button', { name: 'Fall start sphere', exact: true })
  const fallEnd = editor.getByRole('button', { name: 'Fall end sphere', exact: true })

  await expect(fallStart).toHaveAttribute('aria-pressed', 'false')
  await expect(fallStart.locator('svg')).toHaveClass(/lucide-eye-off/u)
  await expect(fallEnd).toHaveAttribute('aria-pressed', 'false')
  await expect(fallEnd.locator('svg')).toHaveClass(/lucide-eye-off/u)

  await fallStart.click()
  await expect(fallStart).toHaveAttribute('aria-pressed', 'true')
  await expect(fallStart.locator('svg')).toHaveClass(/lucide-eye/u)
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('fallStartSphereVisible')
      })
    })
    .toBe('true')
  const storedEnd = await page.evaluate(() => {
    return localStorage.getItem('fallEndSphereVisible')
  })

  expect(storedEnd).toBeNull()
})

/**
 * The Shift of a text field does not light the magnet of the walkable view.
 *
 * @remarks
 * While a field has the keyboard, Shift selects the text in it: the magnet of the 3D view (and the coarse step of the
 * rotate gizmo) must not follow that key (2026-11-23, the owner).
 */
test('the Shift of a text field does not light the magnet of the walkable view', async ({ page }) => {
  await openLighter(page)
  await pickFirstLight(page)

  const editor = page.locator('[data-widget-kind="light-editor"]')
  const magnet = page.locator('[data-widget-kind="3d-view"] .snap-toggle')

  await expect(magnet).toBeVisible()
  await expect(magnet).toHaveAttribute('data-shifted', 'false')

  await editor.locator('input[aria-label="Intensity"]').focus()
  await page.keyboard.down('Shift')

  await expect(magnet).toHaveAttribute('data-shifted', 'false')

  await page.keyboard.up('Shift')
})

/**
 * The two columns of the flags are split by a faint rule.
 *
 * @remarks
 * The six flags of the basic group (and the twelve of the advanced one) are two columns: the caption on the left, the
 * switch on the right, and the switches of the two columns form two ragged edges. The rule between them is what tells
 * the eye which switch belongs to which caption (2026-11-22, the owner): a 1px line of the faint border color in the
 * middle of the gap. It is a pseudo-element of the grid, so the flags stay one two-column grid.
 */
test('the two columns of the flags are split by a faint rule', async ({ page }) => {
  await openLighter(page)
  await pickFirstLight(page)

  const rule = await page
    .locator('[data-widget-kind="light-editor"] .flags')
    .first()
    .evaluate((grid) => {
      const layout = getComputedStyle(grid)
      const line = getComputedStyle(grid, '::after')

      return {
        columns: layout.gridTemplateColumns.split(' ').length,
        gap: Number.parseFloat(layout.columnGap),
        height: Number.parseFloat(line.height),
        width: line.width,
        background: line.backgroundColor,
        gridHeight: grid.getBoundingClientRect().height,
      }
    })

  // the two columns of flags, and the rule in the middle of the gap
  expect(rule.columns).toBe(2)
  expect(rule.gap).toBe(16)
  expect(rule.width).toBe('1px')
  expect(rule.background).not.toBe('rgba(0, 0, 0, 0)')

  // the rule runs down the rows of the group, not just the first one
  expect(rule.height).toBeCloseTo(rule.gridHeight, 1)
})

/**
 * The palette of the level follows a light edit without leaving the field.
 *
 * @remarks
 * The light editor writes the light on the frame of every input, and the palette of the `Arx` profile has to follow it:
 * the surface of the level around the light changes color on the picture, not after the field is left. The undo bakes
 * the same corners back, so the picture of the level before the edit comes back exactly.
 */
test('the Light Editor bakes the palette live, and the undo takes it back', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 850 })

  await page.goto(editorUrl())
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  // the palette is what the Arx profile draws, and only the static lights are in it
  const controls = page.locator('[data-widget-kind="lighting-controls"] select')

  await expect(controls).toBeVisible({ timeout: 60_000 })
  await controls.selectOption('Arx')

  const inspector = page.locator('[data-widget-kind="light-inspector"]')

  await expect(inspector.locator('.light').first()).toBeVisible({ timeout: 60_000 })
  await inspector.locator('select.shape-filter').selectOption('star')

  const row = inspector.locator('.light').first()

  // the jump puts the light in the middle of the walkable view, so its surface is on the picture
  await row.locator('.jump').click()
  await nextFrames(page, 3)
  await page.waitForTimeout(500)

  // the entities are off: their markers are a display of their own, and the white ring of the one under the crosshair
  // would change the picture between the two screenshots (2026-11-24, the owner: the hover of a marker stays when the
  // pointer is let go, the way the hover of a light does)
  await page.keyboard.press('e')
  await nextFrames(page, 3)
  await page.waitForTimeout(200)

  const stage = page.locator('[data-widget-kind="3d-view"] canvas.stage')
  const before = await stage.screenshot()
  const intensity = page.locator('[data-widget-kind="light-editor"] input[aria-label="Intensity"]')

  await expect(intensity).not.toHaveValue('')

  await intensity.fill('20')
  await intensity.press('Tab')
  await nextFrames(page, 3)

  const brighter = await stage.screenshot()
  const lit = await screenshotDifference(page, before, brighter)

  // the light is much brighter: the surface around it is lighter, not a few of its edges
  expect(lit.differing).toBeGreaterThan(100)
  expect(lit.secondSum).toBeGreaterThan(lit.firstSum)

  await page.getByRole('button', { name: /Undo/ }).click()
  await nextFrames(page, 3)

  const undone = await stage.screenshot()
  const back = await screenshotDifference(page, before, undone)

  // the palette is the same as before the edit: a still camera draws the same picture
  expect(back.differing).toBe(0)
})

/**
 * The fields of a light follow its flags: a static light has no flicker, a fire has its numbers, and a field a flag
 * takes away keeps its value.
 *
 * @remarks
 * A light of level 8 is picked and its flags are set to a known state: the widget shows the flicker only for a
 * semi-dynamic light, the four numbers of the fire only for a fire or a smoke, and the flare only for a flare (TODO 278).
 * The dead flags (`Off`, `No casted`) are not on the widget, and the bits a light carries stay in the file.
 */
test('the fields of the Light Editor follow the flags of the light', async ({ page }) => {
  await openLighter(page)
  await pickFirstLight(page)

  const editor = page.locator('[data-widget-kind="light-editor"]')

  /**
   * Turns a flag of the light to a state.
   *
   * @param name The label of the flag.
   * @param on Whether the flag goes on.
   */
  async function setFlag(name: string, on: boolean): Promise<void> {
    const button = editor.getByRole('button', { name, exact: true })
    const pressed = (await button.getAttribute('aria-pressed')) === 'true'

    if (pressed !== on) {
      await button.click()
    }
  }

  // a static light: no flicker, no fire numbers, no flare
  await setFlag('Semi-dynamic', false)
  await setFlag('Spawns fire', false)
  await setFlag('Spawns smoke', false)
  await setFlag('Flare', false)

  await expect(editor.locator('.field', { hasText: 'Flicker' })).toHaveCount(0)
  await expect(editor.locator('input[aria-label="exRadius"]')).toHaveCount(0)
  await expect(editor.locator('input[aria-label="exFlareSize"]')).toHaveCount(0)
  await expect(editor.getByRole('button', { name: 'Color legacy', exact: true })).toHaveCount(0)
  await expect(editor.getByRole('button', { name: 'Fix flare size', exact: true })).toHaveCount(0)

  // the dead flags are not on the widget
  await expect(editor.getByRole('button', { name: 'Off', exact: true })).toHaveCount(0)
  await expect(editor.getByRole('button', { name: 'No casted', exact: true })).toHaveCount(0)

  // a semi-dynamic light shows the flicker
  await setFlag('Semi-dynamic', true)
  await expect(editor.locator('.field', { hasText: 'Flicker' })).toHaveCount(1)

  // the fields a flag brings are under a horizontal rule: the same rule as the one between the two columns of the
  // flags, laid down, with the same 8px above and below (2026-11-23, the owner)
  const separator = editor.locator('.separator')

  await expect(separator).toHaveCount(1)

  const rule = await editor.evaluate((widget) => {
    const line = widget.querySelector<HTMLElement>('.separator')
    const flags = widget.querySelector<HTMLElement>('.flags')
    const flicker = [...widget.querySelectorAll<HTMLElement>('.field')].find((field) => {
      return field.querySelector('.caption')?.textContent === 'Flicker'
    })

    if (line === null || flags === null || flicker === undefined) {
      throw new Error('the light editor has no line, no flags or no flicker')
    }

    const lineBox = line.getBoundingClientRect()
    const flagsBox = flags.getBoundingClientRect()
    const flickerBox = flicker.getBoundingClientRect()
    const style = getComputedStyle(line)

    return {
      height: lineBox.height,
      above: Math.round(lineBox.top - flagsBox.bottom),
      below: Math.round(flickerBox.top - lineBox.bottom),
      background: style.backgroundColor,
    }
  })

  expect(rule.height).toBe(1)
  expect(rule.above).toBe(8)
  expect(rule.below).toBe(8)
  expect(rule.background).not.toBe('rgba(0, 0, 0, 0)')

  // the fire shows its numbers, and the values survive the flag
  await setFlag('Spawns fire', true)

  const radius = editor.locator('input[aria-label="exRadius"]')

  await expect(radius).toHaveCount(1)
  await radius.fill('42')
  await radius.press('Tab')
  await expect(editor.getByRole('button', { name: 'Color legacy', exact: true })).toHaveCount(1)

  await setFlag('Spawns fire', false)
  await expect(radius).toHaveCount(0)
  await setFlag('Spawns fire', true)
  await expect(radius).toHaveValue('42')

  // the flare shows its size and its flag
  await setFlag('Flare', true)
  await expect(editor.locator('input[aria-label="exFlareSize"]')).toHaveCount(1)
  await expect(editor.getByRole('button', { name: 'Fix flare size', exact: true })).toHaveCount(1)

  await setFlag('Flare', false)
  await expect(editor.locator('input[aria-label="exFlareSize"]')).toHaveCount(0)
  await expect(editor.getByRole('button', { name: 'Fix flare size', exact: true })).toHaveCount(0)

  // a fire without the flicker: the rule still marks where the fields of the flags begin
  await setFlag('Semi-dynamic', false)
  await expect(editor.locator('.separator')).toHaveCount(1)
})

/**
 * A light that starts extinguished puts the level out at once.
 *
 * @remarks
 * A semi-dynamic light is drawn by the dynamic layer, and the layer's table is its own colors over the baked ones. When
 * the light goes out the layer has no table to write, and the colors of the last lit frame would stay on the level: the
 * level has to go dark (2026-11-26, the owner: the light of the `starts extinguished` flag kept lighting the level, and
 * the layer only caught up when another flag was written).
 *
 * The blank level is the one of the test: its only light is the one that burns, so the picture is the layer's answer
 * without a second light confounding it.
 */
test('a light that starts extinguished puts the level out at once', async ({ page }) => {
  await page.goto('/?map=blank-flat')
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  // the camera goes to the light: the floor around it is what the light does
  await page.locator('[data-widget-kind="light-inspector"] .jump').first().click()
  await nextFrames(page, 3)

  const editor = page.locator('[data-widget-kind="light-editor"]')
  const stage = page.locator('[data-widget-kind="3d-view"] canvas').first()

  /**
   * Turns a flag of the light to a state.
   *
   * @param name The label of the flag.
   * @param on Whether the flag goes on.
   */
  async function setFlag(name: string, on: boolean): Promise<void> {
    const button = editor.getByRole('button', { name, exact: true })
    const pressed = (await button.getAttribute('aria-pressed')) === 'true'

    if (pressed !== on) {
      await button.click()
    }
  }

  // the layer of the dynamic lights draws the semi-dynamic light of the blank level
  await page.locator('#dynamic-lights').click()
  await nextFrames(page, 3)

  await setFlag('Semi-dynamic', true)
  await page.waitForTimeout(800)
  await nextFrames(page, 3)

  const burning = await stage.screenshot()

  await setFlag('Extinguishable', true)
  await setFlag('Starts extinguished', true)
  await page.waitForTimeout(1200)
  await nextFrames(page, 3)

  const out = await stage.screenshot()
  const difference = await screenshotDifference(page, burning, out)

  // the light is out: the floor goes dark, and the colors of the lit frame do not stay
  expect(difference.differing).toBeGreaterThan(50)
  expect(difference.firstSum).toBeGreaterThan(difference.secondSum)
})

/**
 * A light picked before the widget was on the dock: the preset that shows the editor mounts it with the selection
 * already in the store (2026-11-30, the owner).
 *
 * @remarks
 * The fields of the editor are written by the watch of the selection, so a widget that mounts after the pick sees no
 * change: without `immediate` the form would show its defaults (the zeros) until the next pick.
 */
test('the Light Editor reads a light that was picked before the widget was on the dock', async ({ page }) => {
  // the editor is not on the dock while the light is picked
  await seedLayout(page, LIST_ONLY_LAYOUT)
  await page.goto(editorUrl())

  await expect(page.locator('[data-widget-kind="light-editor"]')).toHaveCount(0)

  await page.locator('[data-widget-kind="light-inspector"] [data-light-index="0"]').click()

  // the preset that shows the editor: the widget mounts with the light already selected
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const intensity = page.locator('[data-widget-kind="light-editor"] input[aria-label="Intensity"]')

  // the light of the level has an intensity, and the empty form shows the zero
  await expect(intensity).not.toHaveValue('0')
})

/**
 * The editor names the light it edits, so the author can tell which row of the list it is (2026-11-23, the owner).
 */
test('the Light Editor names the light it edits, like the list does', async ({ page }) => {
  await openLighter(page)
  await pickFirstLight(page)

  const editor = page.locator('[data-widget-kind="light-editor"]')
  const row = page.locator('[data-widget-kind="light-inspector"] .light').first()
  const rowLabel = (await row.locator('.index').textContent()) ?? ''

  await expect(editor.locator('.WidgetHeading .selection')).toHaveText(rowLabel)
})
