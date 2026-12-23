import { expect, test, type Locator, type Page } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { editorUrlForLevel, seedLayout, setSourceOf } from './support/editor.ts'

/**
 * The editor of the code mirror, as the test reads it through the seam of the component.
 */
type CodeMirrorField = HTMLElement & {
  __arxEditorView?: {
    dispatch: (spec: unknown) => void
    focus: () => void
    coordsAtPos: (offset: number) => { readonly left: number; readonly top: number; readonly bottom: number }
  }
}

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
 * Opens the scripts of the first human_base entity of level 8.
 *
 * @param page The page to drive.
 *
 * @returns The field of the main script.
 */
async function openTheMainScript(page: Page): Promise<Locator> {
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

  return main
}

/**
 * The offset of a word in a script of a test.
 *
 * @param source The script of the test.
 * @param text The word to find.
 *
 * @returns The offset of the first character of the word.
 */
function offsetIn(source: string, text: string): number {
  return source.indexOf(text)
}

/**
 * Reads the place of a word on the screen.
 *
 * @param field The field of the script.
 * @param offset The offset in the script.
 *
 * @returns The middle of the character at the offset.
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
 * Puts the caret at an offset of the script.
 *
 * @param field The field of the script.
 * @param offset The offset in the script.
 */
async function putCaretOf(field: Locator, offset: number): Promise<void> {
  await field.focus()
  await field.evaluate((node, at) => {
    const view = (node as CodeMirrorField).__arxEditorView

    if (view === undefined) {
      return
    }

    view.dispatch({ selection: { anchor: at, head: at } })
    view.focus()
  }, offset)
}

test('a click inside a variable with underscores marks it even when it stands once', async ({ page }) => {
  const main = await openTheMainScript(page)
  const source = `ON INIT {
  SET §reflection_mode 1
  ACCEPT
}
`

  await setSourceOf(main, source)

  const point = await boxOfWordOf(main, offsetIn(source, '§reflection_mode') + 6)

  await page.mouse.click(point.x, point.y)

  await expect
    .poll(async () => {
      return await main.locator('.asl-occurrence').count()
    })
    .toBe(1)
  await expect(main.locator('.asl-occurrence-current')).toHaveCount(1)
})

test('the Escape of a rename closes only the rename, and the next closes the dialog', async ({ page }) => {
  const main = await openTheMainScript(page)
  const source = 'ON INIT {\n  SET §chatpos 1\n  IF (§chatpos == 0) ACCEPT\n  ACCEPT\n}\n'

  await setSourceOf(main, source)
  await putCaretOf(main, offsetIn(source, '§chatpos') + 2)

  await page.keyboard.press('F2')

  const input = page.locator('#asl-rename-input')

  await expect(input).toBeVisible()
  await input.press('Escape')
  await expect(input).toHaveCount(0)

  const dialog = page.locator('[role="dialog"]')

  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('the exact command match stays in the completion list', async ({ page }) => {
  const main = await openTheMainScript(page)
  const list = page.locator('.cm-tooltip-autocomplete')

  await setSourceOf(main, '')
  await putCaretOf(main, 0)

  await page.keyboard.type('S')
  await expect(list.locator('.cm-completionLabel', { hasText: /^SET$/u })).toBeVisible()

  await page.keyboard.type('E')
  await expect(list.locator('.cm-completionLabel', { hasText: /^SET$/u })).toBeVisible()

  await page.keyboard.type('T')
  await expect(list.locator('.cm-completionLabel', { hasText: /^SET$/u })).toBeVisible()
})

test('the tooltip of a system variable says its type and what it is', async ({ page }) => {
  const main = await openTheMainScript(page)
  const source = 'ON INIT {\n  IF (^$PARAM1 == "x") ACCEPT\n}\n'

  await setSourceOf(main, source)

  const point = await boxOfWordOf(main, offsetIn(source, '^$PARAM1') + 2)

  await page.mouse.move(point.x, point.y)

  const popup = page.locator('.asl-symbol-popup')

  await expect(popup).toBeVisible({ timeout: 10_000 })
  await expect(popup).toContainText('^$PARAM1')
  await expect(popup).toContainText('system variable, string')
  await expect(popup).toContainText('1st parameter that the event handler receives')
})

test('the tooltip of ^rnd_ says the upper bound is exclusive', async ({ page }) => {
  const main = await openTheMainScript(page)
  const source = 'SET #x ^RND_2\n'

  await setSourceOf(main, source)

  const point = await boxOfWordOf(main, offsetIn(source, '^RND_2') + 2)

  await page.mouse.move(point.x, point.y)

  const popup = page.locator('.asl-symbol-popup')

  await expect(popup).toBeVisible({ timeout: 10_000 })
  await expect(popup).toContainText('system variable, number')
  await expect(popup).toContainText('^RND_<amount> generates a random number at runtime')
  await expect(popup).toContainText('<amount> (exclusive)')
  await expect(popup).toContainText('^RND_0 is forbidden')
})
