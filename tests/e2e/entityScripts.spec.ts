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
  const main = dialog.locator('[data-script="main"] textarea')
  const instance = dialog.locator('[data-script="instance"] textarea')

  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('aria-label', /^Scripts of /u)
  await expect(main).toBeEditable()
  await expect(instance).toBeEditable()

  return { dialog, list, row, index, main, instance }
}

/**
 * Reads the text of a panel.
 *
 * @param panel The field of the panel.
 *
 * @returns The text the field holds.
 */
async function textOf(panel: Locator): Promise<string> {
  return await panel.inputValue()
}

/**
 * Reads the number of the lines the gutter of a panel numbers.
 *
 * @param dialog The dialog to read.
 * @param panel The key of the panel (`main` or `instance`).
 *
 * @returns The number of the rows of the numbers of the lines.
 */
async function numberedLinesOf(dialog: Locator, panel: 'main' | 'instance'): Promise<number> {
  const text = (await dialog.locator(`[data-script="${panel}"] .gutter .numbers`).textContent()) ?? ''

  if (text === '') {
    return 0
  }

  return text.split('\n').length
}

/**
 * Puts the caret at the end of a panel, and gives the field the focus.
 *
 * @remarks
 * The caret is the setup of the typing, not the step the test measures: the selection of the field names it.
 *
 * @param panel The field of the panel.
 */
async function putCaretAtEndOf(panel: Locator): Promise<void> {
  await panel.evaluate((node) => {
    const field = node as HTMLTextAreaElement

    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  })
}

/**
 * Selects a range of the text of a panel.
 *
 * @param panel The field of the panel.
 * @param start The offset the selection starts at.
 * @param end The offset it ends at.
 */
async function selectTextOf(panel: Locator, start: number, end: number): Promise<void> {
  await panel.evaluate(
    (node, offsets) => {
      const field = node as HTMLTextAreaElement

      field.focus()
      field.setSelectionRange(offsets.start, offsets.end)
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

test('the panel of a script edits with the colors of the language and the undo of the browser', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)

  // the panel holds the file of the fixture, line for line
  await expect
    .poll(async () => {
      return await numberedLinesOf(dialog, 'main')
    })
    .toBe(MAIN_SCRIPT_LINES)
  await expect(main).toHaveValue(/TRAMPLE_ATTACK/u)

  // the colors of the language are the pieces of the text under the field: the field keeps its own value and the
  // browser its own undo (2026-12-06, the owner: the one editor of the two)
  await expect(dialog.locator('[data-script="main"] .segment-asl-command').first()).toBeVisible()
  await expect(dialog.locator('[data-script="main"] .segment-asl-comment').first()).toBeVisible()
  await expect(dialog.locator('[data-script="main"] .segment-asl-variable').first()).toBeVisible()
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toHaveCount(0)

  // the aids of the reading (2026-12-04, the owner): a dot for every space, an arrow for every tab, and a line at every
  // tab stop below the indentation of a line. The file of the fixture has both spaces and tabs, and the language reads
  // a tab as two columns (the tab size of the extension of the language)
  const marks = dialog.locator('[data-script="main"] .marks')
  const marksBefore = (await marks.textContent()) ?? ''

  expect(marksBefore).toContain('·')
  expect(marksBefore).toContain('→')
  await expect
    .poll(async () => {
      return await dialog.locator('[data-script="main"] .guides .guide').count()
    })
    .toBeGreaterThan(0)
  expect(
    await main.evaluate((node) => {
      return getComputedStyle(node).tabSize
    }),
  ).toBe('2')

  // the field scrolls its text, and the layers follow it: the colors and the marks are read whole, and the guides are
  // read again for the window the field shows (2026-12-04, the owner: the aids of a script of thousands of lines)
  const scrolls = await page.evaluate(() => {
    const script = globalThis.document.querySelector('[data-script="main"]')
    const field = script?.querySelector('textarea')

    return { client: field?.clientHeight ?? 0, scroll: field?.scrollHeight ?? 0 }
  })

  expect(scrolls.scroll).toBeGreaterThan(scrolls.client)

  // a line far down the script has its guides too (the ones of the window are read again on the scroll)
  await main.evaluate((node) => {
    const field = node as HTMLTextAreaElement

    field.scrollTop = 1000 * 14.85
  })

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        const script = globalThis.document.querySelector('[data-script="main"]')
        const field = script?.querySelector('textarea')
        const top = field?.scrollTop ?? 0
        const height = field?.clientHeight ?? 0

        if (field === undefined || field === null || top === 0) {
          return false
        }

        // the guides of the window stand in the coordinates of the whole script, and the scroll moves the layer with it
        return [...(script?.querySelectorAll('.guide') ?? [])].some((guide) => {
          const lineTop = Number.parseFloat((guide as HTMLElement).style.top)

          return lineTop >= top - 40 && lineTop <= top + height
        })
      })
    })
    .toBe(true)

  // the boxes of the layers stay on the field, and only their text moves under the scroll: a layer that moved its own
  // box slipped out of the panel (the text over the header), and a page of scroll took it off the field altogether
  // (2026-12-06, the owner)
  const boxes = await page.evaluate(() => {
    const script = globalThis.document.querySelector('[data-script="main"]')

    function boxOf(element: Element | null | undefined): { top: number; bottom: number } | undefined {
      if (element === null || element === undefined) {
        return undefined
      }

      const rect = element.getBoundingClientRect()

      return { top: rect.top, bottom: rect.bottom }
    }

    return {
      field: boxOf(script?.querySelector('.field')),
      highlight: boxOf(script?.querySelector('.highlight')),
      marks: boxOf(script?.querySelector('.marks')),
      scrollTop: (script?.querySelector('textarea') as HTMLTextAreaElement | null)?.scrollTop ?? 0,
    }
  })

  expect(boxes.scrollTop).toBeGreaterThan(1000)
  expect(boxes.field).toBeDefined()
  expect(Math.abs((boxes.highlight?.top ?? 0) - (boxes.field?.top ?? Number.NaN))).toBeLessThanOrEqual(1)
  expect(Math.abs((boxes.highlight?.bottom ?? 0) - (boxes.field?.bottom ?? Number.NaN))).toBeLessThanOrEqual(1)
  expect(Math.abs((boxes.marks?.top ?? 0) - (boxes.field?.top ?? Number.NaN))).toBeLessThanOrEqual(1)
  expect(Math.abs((boxes.marks?.bottom ?? 0) - (boxes.field?.bottom ?? Number.NaN))).toBeLessThanOrEqual(1)

  // the guides of the window stand in the field, not above it: the layer of the guides moved its own box the same way
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        const script = globalThis.document.querySelector('[data-script="main"]')
        const field = script?.querySelector('.field')?.getBoundingClientRect()

        if (field === undefined) {
          return false
        }

        return [...(script?.querySelectorAll('.guide') ?? [])].some((guide) => {
          const rect = guide.getBoundingClientRect()

          return rect.bottom > field.top && rect.top < field.bottom
        })
      })
    })
    .toBe(true)

  // the layers move with the scroll of the field, so a dot stays under the character it marks
  await expect
    .poll(async () => {
      const scrollTopValue = await main.evaluate((node) => {
        return (node as HTMLTextAreaElement).scrollTop
      })
      const transform = await marks.evaluate((element) => {
        return (element.firstElementChild as HTMLElement | null)?.style.transform ?? ''
      })

      return scrollTopValue > 0 && transform.includes(`-${String(scrollTopValue)}px`)
    })
    .toBe(true)

  // a character typed at the end of the script is an edit: the panel marks it, and it is not in the archive of an
  // export yet
  await putCaretAtEndOf(main)

  const before = await textOf(main)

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

  // the undo of the field is the undo of the text, not the undo of the level: the character goes, and the marks with it
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return (await textOf(main)) === before
    })
    .toBe(true)
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toHaveCount(0)
})

test('a pasted text keeps its line ends as newlines', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)

  await putCaretAtEndOf(main)

  // a paste of a text with the line ends of a file of the game: the clipboard carries CRLF, and the script is a text of
  // newlines (the export writes the text back into the file)
  const pasted = 'SET #pasted_a 1\r\nSET #pasted_b 2\r\n// pasted'

  await main.evaluate((node, text) => {
    const data = new DataTransfer()

    data.setData('text/plain', text)

    // firefox does not take the clipboard data in the init of the event: the test gives it the way a real paste does
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })

    Object.defineProperty(event, 'clipboardData', { value: data })
    node.dispatchEvent(event)
  }, pasted)

  await expect
    .poll(async () => {
      const text = await textOf(main)

      return text.endsWith('SET #pasted_a 1\nSET #pasted_b 2\n// pasted')
    })
    .toBe(true)

  // a carriage return in the text would break the line ends of the script
  const afterPaste = await textOf(main)

  expect(afterPaste.includes('\r')).toBe(false)
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toBeVisible()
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
  const reopenedMain = reopened.locator('[data-script="main"] textarea')

  await expect
    .poll(async () => {
      const text = await reopenedMain.inputValue()

      return text.includes(MARKER)
    })
    .toBe(true)
  await expect(reopened.locator('[data-panel="main"] [data-mark="edited"]')).toBeVisible()

  // the revert forgets the record: the panel shows the file again, and the row loses its dot
  await reopened.locator('[data-panel="main"] button[aria-label="Revert to the data directory"]').click()

  await expect
    .poll(async () => {
      const text = await reopenedMain.inputValue()

      return text.includes(MARKER)
    })
    .toBe(false)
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
  await expect(dialog.locator('[data-script="instance"] .gutter .numbers')).toHaveText('')

  // the field of the panel takes the caret from a click in its box (the field is the whole panel under the numbers)
  await dialog.locator('[data-script="instance"]').click({ position: { x: 200, y: 200 } })
  await page.keyboard.type('  SET #created_by_the_editor 1')
  // a press of Enter keeps the indentation of the line it breaks: the gutter numbers the second line too, and the new
  // line starts with the whitespace of the one before it (2026-12-05, the owner)
  await page.keyboard.press('Enter')
  await page.keyboard.type('TIMERdelay 1 2')

  await expect
    .poll(async () => {
      return await numberedLinesOf(dialog, 'instance')
    })
    .toBe(2)
  await expect(dialog.locator('[data-panel="instance"] [data-mark="edited"]')).toBeVisible()

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(rig.row).toHaveAttribute('data-scripts-edited', 'true')

  // the record of a file the directory does not have is kept the same way: the panel comes back with the text
  const row = list.locator(`[data-entity-index="${rig.index}"]`)

  await row.locator('.scripts').click()

  const reopened = page.locator('[role="dialog"]')
  const reopenedInstance = reopened.locator('[data-script="instance"] textarea')

  // the dialog reads the file and the record: the text of the panel is the signal
  await expect
    .poll(async () => {
      const text = await reopenedInstance.inputValue()

      return text.includes('SET #created_by_the_editor 1')
    })
    .toBe(true)

  const reopenedText = await textOf(reopenedInstance)
  const reopenedLines = reopenedText.split('\n')

  // the first line was typed two spaces in, and the Enter took the indentation to the second one
  expect(reopenedLines[0]).toBe('  SET #created_by_the_editor 1')
  expect(reopenedLines[1]).toBe('  TIMERdelay 1 2')
  await expect
    .poll(async () => {
      return await numberedLinesOf(reopened, 'instance')
    })
    .toBe(2)
  await expect(reopened.locator('[data-panel="instance"] [data-mark="missing"]')).toBeVisible()
  await expect(reopened.locator('[data-panel="instance"] [data-mark="edited"]')).toBeVisible()
})

test('Tab indents the selected lines by a level, and Shift+Tab takes it back', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)

  await expect
    .poll(async () => {
      return await numberedLinesOf(dialog, 'main')
    })
    .toBe(MAIN_SCRIPT_LINES)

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

test('the footer of a panel counts the lines, and switches the whitespace', async ({ page }) => {
  const { dialog } = await openTheScripts(page)

  const footer = dialog.locator('[data-panel="main"] .CodeEditorFooter')

  await expect(footer).toContainText(`${String(MAIN_SCRIPT_LINES)} lines`)

  const whitespace = footer.locator('.whitespace')

  await expect(whitespace).toHaveAttribute('aria-pressed', 'true')

  await whitespace.hover()

  await expect(page.locator('.v-popper--theme-tooltip .v-popper__inner:visible')).toContainText('Show whitespace')

  await whitespace.click()

  await expect(whitespace).toHaveAttribute('aria-pressed', 'false')

  // the marks of the whitespace leave the field of the panel too
  await expect(dialog.locator('[data-script="main"] .marks')).toHaveText('')
})
