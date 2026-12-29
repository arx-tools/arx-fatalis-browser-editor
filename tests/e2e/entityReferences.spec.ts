import { expect, test, type Locator, type Page } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { editorUrlForLevel, seedLayout, setSourceOf } from './support/editor.ts'

/**
 * The editor of the code mirror, as a test reads it through the seam of the component.
 */
type CodeMirrorField = HTMLElement & {
  __arxEditorView?: {
    coordsAtPos: (offset: number) => { readonly left: number; readonly top: number; readonly bottom: number }
  }
}

/**
 * The layout of the script work: the entity list (the row opens the dialog) beside the view of the level.
 */
const SCRIPT_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 420 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
} as const

/**
 * The offset of a word in the script of a test.
 *
 * @param source The script of the test.
 * @param text The word to find.
 * @param from The offset to search from.
 *
 * @returns The offset of the first character of the word.
 */
function offsetIn(source: string, text: string, from = 0): number {
  return source.indexOf(text, from)
}

/**
 * Reads the place of a word on the screen.
 *
 * @param field The field of the script.
 * @param offset The offset of the first character of the word in the script.
 *
 * @returns The middle of the first character of the word.
 */
async function boxOfWordOf(field: Locator, offset: number): Promise<{ readonly x: number; readonly y: number }> {
  return await field.evaluate((node, at) => {
    const view = (node as CodeMirrorField).__arxEditorView

    if (view === undefined) {
      return { x: 0, y: 0 }
    }

    const box = view.coordsAtPos(at)

    return { x: box.left + 4, y: (box.top + box.bottom) / 2 }
  }, offset)
}

/**
 * Opens level 8 and opens the scripts of the first human_base entity.
 *
 * @param page The page to drive.
 *
 * @returns The dialog, the entity list and the main script panel.
 */
async function openTheScripts(page: Page): Promise<{
  readonly dialog: Locator
  readonly list: Locator
  readonly main: Locator
}> {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SCRIPT_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })

  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator('[data-entity-index]').first()

  await expect(row).toBeVisible()
  await row.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')
  const main = dialog.locator('[data-script="main"] .cm-content')

  await expect(dialog).toBeVisible()
  await expect(main).toBeEditable()

  return { dialog, list, main }
}

test('an entity name in a script shows its info popup, underlines under control and its call to action jumps to it', async ({
  page,
}) => {
  const { dialog, list, main } = await openTheScripts(page)
  const source = `ON INIT {
  SENDEVENT CUSTOM human_base_0122 "OK"
  ACCEPT
}
`

  await setSourceOf(main, source)

  const at = offsetIn(source, 'human_base_0122')
  const box = await boxOfWordOf(main, at)

  await page.mouse.move(box.x, box.y)

  const popup = page.locator('.asl-entity-popup')

  await expect(popup).toBeVisible({ timeout: 10_000 })
  await expect(popup).toContainText('human_base_0122')
  await expect(popup).toContainText('Entity of this level')
  await expect(popup.getByRole('link', { name: 'Jump to entity', exact: true })).toBeVisible()

  await page.keyboard.down('Control')
  await page.mouse.move(box.x + 1, box.y)

  await expect
    .poll(async () => {
      return await main.locator('.asl-jump-target').count()
    })
    .toBe(1)
  await expect(main.locator('.asl-jump-target')).toHaveCSS('text-underline-offset', '4px')

  await page.keyboard.up('Control')

  await popup.getByRole('link', { name: 'Jump to entity', exact: true }).click()

  await expect(dialog).toHaveCount(0)
  await expect(list.locator('[data-entity-index="5"]')).toHaveClass(/is-selected/)
})

test('a control click on an entity name opens the scripts of that entity', async ({ page }) => {
  const { dialog, list, main } = await openTheScripts(page)
  const source = `ON INIT {
  SENDEVENT CUSTOM human_base_0122 "OK"
  ACCEPT
}
`

  await setSourceOf(main, source)

  const box = await boxOfWordOf(main, offsetIn(source, 'human_base_0122'))

  await page.keyboard.down('Control')
  await page.mouse.click(box.x, box.y)
  await page.keyboard.up('Control')

  await expect(dialog).toHaveAttribute('aria-label', 'Scripts of human_base_0122')
  await expect(dialog.locator('[data-entity="5"]')).toBeVisible()
  await expect(list.locator('[data-entity-index="5"]')).toHaveClass(/is-selected/)
})

test('the player word in a script is a reference, with its own popup and script dialog', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)
  const source = `ON INIT {
  SENDEVENT CUSTOM player "OK"
  ACCEPT
}
`

  await setSourceOf(main, source)

  const box = await boxOfWordOf(main, offsetIn(source, 'player'))

  await page.mouse.move(box.x, box.y)

  const popup = page.locator('.asl-entity-popup')

  await expect(popup).toBeVisible({ timeout: 10_000 })
  await expect(popup).toContainText('player')
  await expect(popup.getByRole('link', { name: 'Jump to player', exact: true })).toBeVisible()

  await page.keyboard.down('Control')
  await page.mouse.click(box.x, box.y)
  await page.keyboard.up('Control')

  await expect(dialog).toHaveAttribute('aria-label', 'Scripts of player')
  await expect(dialog.locator('[data-script="instance"]')).toHaveCount(0)
})

test('the entity name of an INVENTORY ADD_FROM_SCENE argument is a reference too', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)
  const source = `ON INIT {
  INVENTORY ADD_FROM_SCENE "note_0034"
  ACCEPT
}
`

  await setSourceOf(main, source)

  const box = await boxOfWordOf(main, offsetIn(source, 'note_0034'))

  await page.mouse.move(box.x, box.y)

  const popup = page.locator('.asl-entity-popup')

  await expect(popup).toBeVisible({ timeout: 10_000 })
  await expect(popup).toContainText('note_0034')
  await expect(popup.getByRole('link', { name: 'Jump to entity', exact: true })).toBeVisible()

  await page.keyboard.down('Control')
  await page.mouse.click(box.x, box.y)
  await page.keyboard.up('Control')

  await expect(dialog).toHaveAttribute('aria-label', 'Scripts of note_0034')
  await expect(dialog.locator('[data-entity="12"]')).toBeVisible()
})
