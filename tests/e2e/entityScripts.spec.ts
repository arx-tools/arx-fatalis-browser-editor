import { expect, test, type Locator, type Page } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { editorUrlForLevel, seedLayout } from './support/editor.ts'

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
 * The number of the lines of the main script of the fixture (the CRLF file of the `human_base` model).
 */
const MAIN_SCRIPT_LINES = 2196

/**
 * The comment the tests type into a script, which the file of the fixture does not hold.
 */
const MARKER = '// edited by the test'

/**
 * The pieces of the page the tests read.
 */
type ScriptRig = {
  readonly dialog: Locator
  readonly list: Locator
  readonly row: Locator
  readonly index: string
  readonly main: Locator
  readonly instance: Locator
}

/**
 * Opens level 8, searches the npcs of the fixture, and opens the scripts of one of them.
 *
 * @remarks
 * The main script of the `human_base` model is in the fixture data dir (2196 lines), and the instance script is not: the
 * second panel is the empty panel of a file the directory does not have.
 *
 * @param page The page to drive.
 *
 * @returns The dialog, the row and the two panels.
 */
async function openTheScripts(page: Page): Promise<ScriptRig> {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SCRIPT_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()

  // the list fills as the level arrives: the five folders of the DLF are the signal (the player, and the four
  // categories of the entities). The rows are under the folders, and a folder starts closed
  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })

  // the search opens every folder, and leaves the rows of the npcs of the fixture
  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator('[data-entity-index]').first()

  await expect(row).toBeVisible()

  const index = (await row.getAttribute('data-entity-index')) ?? '0'

  // the code icon of the row opens the scripts of the entity
  await row.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')
  const main = dialog.locator('[data-script="main"] [data-editable="main"]')
  const instance = dialog.locator('[data-script="instance"] [data-editable="instance"]')

  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('aria-label', /^Scripts of /u)
  await expect(main).toHaveAttribute('contenteditable', 'true')
  await expect(instance).toHaveAttribute('contenteditable', 'true')

  return { dialog, list, row, index, main, instance }
}

/**
 * Reads the text of a panel.
 *
 * @param panel The element of the panel.
 *
 * @returns The text the field holds.
 */
async function textOf(panel: Locator): Promise<string> {
  return (await panel.textContent()) ?? ''
}

/**
 * Puts the caret at the end of a panel, and gives the field the focus.
 *
 * @remarks
 * `Ctrl+End` is not the same gesture in every engine of the suite (firefox keeps the caret of a field where the click put
 * it), and the caret is the setup of the typing, not the step the test measures: the selection of the page names it.
 *
 * @param panel The element of the panel.
 */
async function putCaretAtEndOf(panel: Locator): Promise<void> {
  await panel.evaluate((node) => {
    const element = node as HTMLElement

    element.focus()

    const selection = globalThis.getSelection()

    if (selection === null) {
      return
    }

    const range = globalThis.document.createRange()

    range.selectNodeContents(element)
    range.collapse(false)
    selection.removeAllRanges()
    selection.addRange(range)
  })
}

/**
 * Selects a range of the text of a panel.
 *
 * @param panel The element of the field.
 * @param start The offset the selection starts at.
 * @param end The offset it ends at.
 */
async function selectTextOf(panel: Locator, start: number, end: number): Promise<void> {
  await panel.evaluate(
    (node, offsets) => {
      const element = node as HTMLElement

      element.focus()

      const textNode = element.firstChild

      if (textNode === null) {
        return
      }

      if (textNode.nodeType !== Node.TEXT_NODE) {
        return
      }

      const selection = globalThis.getSelection()

      if (selection === null) {
        return
      }

      const range = globalThis.document.createRange()

      range.setStart(textNode, offsets.start)
      range.setEnd(textNode, offsets.end)
      selection.removeAllRanges()
      selection.addRange(range)
    },
    { start, end },
  )
}

/**
 * Reads the offsets the lines of a text start at.
 *
 * @param lines The lines of the text.
 *
 * @returns The offset of every line, in order.
 */
function lineStartsOf(lines: readonly string[]): number[] {
  const starts = [0]

  for (let line = 1; line < lines.length; line++) {
    starts.push((starts[line - 1] ?? 0) + (lines[line - 1]?.length ?? 0) + 1)
  }

  return starts
}

/**
 * Reads a line with an indentation, and without the one it had.
 *
 * @param lines The lines the line comes from.
 * @param line Which line of the list the indentation goes before.
 * @param indent The width of the indentation to put before it.
 *
 * @returns The text of the line, with the spaces of the level before it.
 */
function lineIndentedOf(lines: readonly string[], line: number, indent: number): string {
  const content = lines[line] ?? ''

  // the lines of the fixture are one space in, and the test changes that space to the level it reads
  return `${' '.repeat(indent)}${content.slice(1)}`
}

/**
 * Reads the number of the ranges of the highlights of the page.
 *
 * @param page The page to read.
 *
 * @returns The count of the ranges of every kind the tests look at.
 */
async function highlightCountsOf(page: Page): Promise<{ command: number; comment: number; variable: number }> {
  return await page.evaluate(() => {
    const registry = globalThis.CSS?.highlights

    return {
      command: registry?.get('asl-command')?.size ?? 0,
      comment: registry?.get('asl-comment')?.size ?? 0,
      variable: registry?.get('asl-variable')?.size ?? 0,
    }
  })
}

test('the panel of a script edits with the colors of the language and the undo of the browser', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)
  const numbers = dialog.locator('[data-script="main"] .gutter .number')

  // the panel holds the file of the fixture, line for line
  await expect(numbers.first()).toHaveText('1')
  await expect(numbers).toHaveCount(MAIN_SCRIPT_LINES)
  await expect(main).toContainText('TRAMPLE_ATTACK')

  // the colors of the language are the highlights of the page: the text of the field keeps its nodes, so the browser
  // keeps its own undo (TODO 374, 381)
  const colours = await highlightCountsOf(page)

  expect(colours.command).toBeGreaterThan(0)
  expect(colours.comment).toBeGreaterThan(0)
  expect(colours.variable).toBeGreaterThan(0)
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toHaveCount(0)

  // the aids of the reading (2026-12-04, the owner): a dot for every space, an arrow for every tab, and a line at every
  // tab stop below the indentation of a line. The file of the fixture has both spaces and tabs, and the language reads
  // a tab as two columns (the tab size of the extension of the language)
  const marks = dialog.locator('[data-marks="main"]')
  const marksBefore = (await marks.textContent()) ?? ''

  expect(marksBefore).toContain('·')
  expect(marksBefore).toContain('→')
  await expect
    .poll(async () => {
      return await dialog.locator('[data-guides="main"] .guide').count()
    })
    .toBeGreaterThan(0)
  expect(
    await main.evaluate((node) => {
      return getComputedStyle(node).tabSize
    }),
  ).toBe('2')

  // the layers of the aids stand in the coordinates of the whole script, not of the window the panel shows: the field
  // is as tall as the scroll box, so a scroll does not cut the dots and the guides (2026-12-04, the owner)
  const layers = await page.evaluate(() => {
    const code = globalThis.document.querySelector('[data-script="main"]')
    const field = code?.querySelector('.field')

    return { scroll: code?.scrollHeight ?? 0, field: field?.getBoundingClientRect().height ?? 0 }
  })

  expect(layers.field).toBeGreaterThanOrEqual(layers.scroll - 2)

  // a line far down the script has its guides too (the ones of the window are read again on the scroll)
  await dialog.locator('[data-script="main"] .text').evaluate((node) => {
    const code = node.closest('.code')

    if (code !== null) {
      code.scrollTop = 1000 * 14.85
    }
  })

  await expect
    .poll(async () => {
      return await dialog.locator('[data-guides="main"] .guide').count()
    })
    .toBeGreaterThan(0)

  // a character typed at the end of the script is an edit: the panel marks it, and it is not in the archive of an
  // export yet
  const before = await textOf(main)

  await putCaretAtEndOf(main)
  await page.keyboard.type('X')

  // the text of the field changed: the engines put the caret of the end of the file on different sides of the newline
  // the file ends with, so the test reads the text itself and not the place of the character in it
  await expect
    .poll(async () => {
      return (await textOf(main)) !== before
    })
    .toBe(true)

  // the layer of the marks follows the field: the character is a blank in it, and the lines of the marks move with it
  await expect
    .poll(async () => {
      return ((await marks.textContent()) ?? '') !== marksBefore
    })
    .toBe(true)
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toBeVisible()

  // the mark says what it means on the pointer: the code is not the file of the data directory (2026-12-05, the owner)
  await dialog.locator('[data-panel="main"] [data-mark="edited"]').hover()
  await expect(page.locator('.v-popper--theme-tooltip .v-popper__inner:visible')).toContainText(
    'The code differs from the original script that can be found in the pak files',
  )

  // the undo of the field is the undo of the text, not of the level: the character goes, and the marks with it
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return (await textOf(main)) === before
    })
    .toBe(true)
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toHaveCount(0)
})

test('an edit of a script survives a reload, and the revert of the panel takes it back', async ({ page }) => {
  const rig = await openTheScripts(page)
  const { dialog, main, list } = rig

  await putCaretAtEndOf(main)
  await page.keyboard.type(MARKER)

  await expect
    .poll(async () => {
      const text = await textOf(main)

      return text.includes(MARKER)
    })
    .toBe(true)
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toBeVisible()

  // the close writes what the dialog waited on, and the row of the entity marks the script it has an edit of
  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)
  await expect(rig.row).toHaveAttribute('data-scripts-edited', 'true')

  const recorded = await page.evaluate(() => {
    return Object.keys(localStorage).filter((key) => {
      return key.startsWith('editedScript:')
    })
  })

  expect(recorded).toHaveLength(1)

  // a reload of the page: the level opens again, and the record of the script is still in the browser storage
  await page.reload()
  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })
  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator(`[data-entity-index="${rig.index}"]`)

  await expect(row).toHaveAttribute('data-scripts-edited', 'true')
  await row.locator('.scripts').click()

  const reopened = page.locator('[role="dialog"]')
  const reopenedMain = reopened.locator('[data-script="main"] [data-editable="main"]')

  await expect(reopenedMain).toContainText(MARKER)
  await expect(reopened.locator('[data-panel="main"] [data-mark="edited"]')).toBeVisible()

  // the revert forgets the record: the panel shows the file again, and the row loses its dot
  await reopened.locator('[data-panel="main"] button[aria-label="Revert to the data directory"]').click()

  await expect(reopenedMain).not.toContainText(MARKER)
  await expect(reopened.locator('[data-panel="main"] [data-mark="edited"]')).toHaveCount(0)

  await reopened.locator('button[aria-label="Close"]').click()

  await expect(row).not.toHaveAttribute('data-scripts-edited', 'true')
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return Object.keys(localStorage).filter((key) => {
          return key.startsWith('editedScript:')
        }).length
      })
    })
    .toBe(0)
})

test('a script the data directory does not have starts empty, and its edit is kept', async ({ page }) => {
  const rig = await openTheScripts(page)
  const { dialog, list } = rig

  // the instance script of the fixture is not in the data directory: the panel is empty, and the header says why
  await expect(dialog.locator('[data-panel="instance"] [data-mark="missing"]')).toBeVisible()
  await expect(dialog.locator('[data-script="instance"] .gutter .number')).toHaveCount(0)

  // the click in the empty box of the panel (under the empty field) takes the caret into the script
  await dialog.locator('[data-script="instance"]').click({ position: { x: 30, y: 200 } })
  await page.keyboard.type('  SET #created_by_the_editor 1')
  // a press of Enter is a newline of the script, not a block of the browser: the gutter numbers the second line too,
  // and the new line starts with the indentation of the line the break is on (2026-12-05, the owner)
  await page.keyboard.press('Enter')
  await page.keyboard.type('TIMERdelay 1 2')

  await expect(dialog.locator('[data-script="instance"] .gutter .number')).toHaveCount(2)
  await expect(dialog.locator('[data-panel="instance"] [data-mark="edited"]')).toBeVisible()

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(rig.row).toHaveAttribute('data-scripts-edited', 'true')

  // the record of a file the directory does not have is kept the same way: the panel comes back with the text
  const row = list.locator(`[data-entity-index="${rig.index}"]`)

  await row.locator('.scripts').click()

  const reopened = page.locator('[role="dialog"]')
  const reopenedInstance = reopened.locator('[data-script="instance"] [data-editable="instance"]')

  // the dialog reads the file and the record: the text of the panel is the signal
  await expect(reopenedInstance).toContainText('SET #created_by_the_editor 1')

  const reopenedText = await textOf(reopenedInstance)
  const reopenedLines = reopenedText.split('\n')

  // the first line was typed two spaces in, and the Enter took the indentation to the second one
  expect(reopenedLines[0]).toBe('  SET #created_by_the_editor 1')
  expect(reopenedLines[1]).toBe('  TIMERdelay 1 2')
  await expect(reopened.locator('[data-script="instance"] .gutter .number')).toHaveCount(2)
  await expect(reopened.locator('[data-panel="instance"] [data-mark="missing"]')).toBeVisible()
  await expect(reopened.locator('[data-panel="instance"] [data-mark="edited"]')).toBeVisible()
})

test('Tab indents the selected lines by a level, and Shift+Tab takes it back', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)

  await expect(dialog.locator('[data-script="main"] .gutter .number')).toHaveCount(MAIN_SCRIPT_LINES)

  const startText = await textOf(main)
  const lines = startText.split('\n')

  // the first lines of the fixture are one space in, and a level of the language is two spaces
  expect(lines[1]).toBe(' IF (^MYSPELL_SPEED == 1) RETURN')
  expect(lines[2]?.startsWith(' TIMERflash')).toBe(true)

  const starts = lineStartsOf(lines)

  // from the start of the second line to the end of the third one
  await selectTextOf(main, starts[1] ?? 0, (starts[2] ?? 0) + (lines[2]?.length ?? 0))
  await page.keyboard.press('Tab')

  const indentedText = await textOf(main)
  const indented = indentedText.split('\n')

  // a line of one space goes to two, and the selection stays on the lines, so the next press works on them too
  expect(indented[1]).toBe(lineIndentedOf(lines, 1, 2))
  expect(indented[2]).toBe(lineIndentedOf(lines, 2, 2))

  await page.keyboard.press('Tab')

  const deeperText = await textOf(main)
  const deeper = deeperText.split('\n')

  expect(deeper[1]).toBe(lineIndentedOf(lines, 1, 4))
  expect(deeper[2]).toBe(lineIndentedOf(lines, 2, 4))

  await page.keyboard.press('Shift+Tab')

  const outdentedText = await textOf(main)
  const outdented = outdentedText.split('\n')

  expect(outdented[1]).toBe(lineIndentedOf(lines, 1, 2))
  expect(outdented[2]).toBe(lineIndentedOf(lines, 2, 2))

  await page.keyboard.press('Shift+Tab')

  const atTheStartText = await textOf(main)
  const atTheStart = atTheStartText.split('\n')

  // the level below two spaces is the start of the line, and the lines keep their text
  expect(atTheStart[1]).toBe(lineIndentedOf(lines, 1, 0))
  expect(atTheStart[2]).toBe(lineIndentedOf(lines, 2, 0))
})
