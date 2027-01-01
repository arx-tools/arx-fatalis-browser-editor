import { Buffer } from 'node:buffer'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { lineCountOf } from '../../src/editor/modules/editorText/lines.ts'
import { editorUrlForLevel, seedLayout, setSourceOf, sourceOf } from './support/editor.ts'
import { LEVEL_FIXTURE_DIR } from './support/levelFixture.ts'

/**
 * The editor of the code mirror, as a test reads it through the seam of the component.
 */
type CodeMirrorField = HTMLElement & {
  __arxEditorView?: {
    state: {
      doc: {
        toString: () => string
        length: number
        lines: number
        lineAt: (offset: number) => { readonly number: number; readonly text: string }
      }
      selection: { main: { head: number } }
    }
    coordsAtPos: (offset: number) => { readonly left: number; readonly top: number; readonly bottom: number }
    dispatch: (spec: unknown) => void
    focus: () => void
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
 * The number of the lines of the main script of the fixture (the CRLF file of the `human_base` model).
 */
const MAIN_SCRIPT_LINES = 2196

/**
 * The comment the tests type into a script, which the file of the fixture does not hold.
 */
const MARKER = '// edited by the test'

/**
 * The three files of level 8, as the fixture data dir keeps them.
 */
const LEVEL_FILES = ['level8.dlf', 'fast.fts', 'level8.llf'] as const

/**
 * The path of the main script of the model of the npcs, at the place the game keeps it.
 */
const NPC_SCRIPT_PATH = 'graph/obj3d/interactive/npc/human_base/human_base.asl'

/**
 * The text of the script the zip of the test carries.
 */
const ZIP_SCRIPT = '// the script of the zip\nON INIT\n{\n  NOP\n}\n'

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
 * Searches the npcs of the fixture in the list, and opens the scripts of one of them.
 *
 * @param page The page to drive.
 * @param list The entity list widget of the page.
 *
 * @returns The dialog, the row and the two panels.
 */
async function openTheScriptsOfList(page: Page, list: Locator): Promise<ScriptRig> {
  // the search opens every folder, and leaves the rows of the npcs of the fixture
  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator('[data-entity-index]').first()

  await expect(row).toBeVisible()

  const index = (await row.getAttribute('data-entity-index')) ?? '0'

  // the code icon of the row opens the scripts of the entity
  await row.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')
  const main = dialog.locator('[data-script="main"] .cm-content')
  const instance = dialog.locator('[data-script="instance"] .cm-content')

  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('aria-label', /^Scripts of /u)
  await expect(main).toBeEditable()
  await expect(instance).toBeEditable()

  // the badge of the header says where the script came from: the main script is the file of the data directory
  await expect(dialog.locator('[data-panel="main"] .ScriptSourceBadge')).toHaveText('arx')

  return { dialog, list, row, index, main, instance }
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

  return await openTheScriptsOfList(page, list)
}

/**
 * Reloads the page of the scripts, and opens the scripts of the same entity again.
 *
 * @param page The page to drive.
 *
 * @returns The dialog, the row and the two panels.
 */
async function openTheScriptsAfterReload(page: Page): Promise<ScriptRig> {
  await page.reload()

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })

  return await openTheScriptsOfList(page, list)
}

/**
 * Reads the text of a panel.
 *
 * @param panel The field of the panel.
 *
 * @returns The text the field holds.
 */
async function textOf(panel: Locator): Promise<string> {
  return await sourceOf(panel)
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
  const text = await sourceOf(dialog.locator(`[data-script="${panel}"] .cm-content`))

  return lineCountOf(text)
}

/**
 * Puts the selection of a panel on a range of its text, and gives the field the focus.
 *
 * @param panel The field of the panel.
 * @param start The offset the selection starts at.
 * @param end The offset it ends at; the same as `start` for a caret.
 */
async function putCaretOf(panel: Locator, start: number, end = start): Promise<void> {
  await panel.focus()
  await panel.evaluate(
    (node, offsets) => {
      const editor = (node as CodeMirrorField).__arxEditorView

      if (editor === undefined) {
        return
      }

      editor.dispatch({ selection: { anchor: offsets.start, head: offsets.end } })
      editor.focus()
    },
    { start, end },
  )
}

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
 * Reads the text of the line of the caret.
 *
 * @param field The field of the script.
 *
 * @returns The line the caret stands on.
 */
async function caretLineOf(field: Locator): Promise<string> {
  return await field.evaluate((node) => {
    const view = (node as CodeMirrorField).__arxEditorView

    if (view === undefined) {
      return ''
    }

    return view.state.doc.lineAt(view.state.selection.main.head).text
  })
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
  const length = await panel.evaluate((node) => {
    return (node as CodeMirrorField).__arxEditorView?.state.doc.length ?? 0
  })

  await putCaretOf(panel, length)
}

/**
 * Selects a range of the text of a panel.
 *
 * @param panel The field of the panel.
 * @param start The offset the selection starts at.
 * @param end The offset it ends at.
 */
async function selectTextOf(panel: Locator, start: number, end: number): Promise<void> {
  await putCaretOf(panel, start, end)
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

test('the panel of a script edits with the colors of the language and the undo of the script', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)

  // the panel holds the file of the fixture, line for line
  await expect
    .poll(async () => {
      return await numberedLinesOf(dialog, 'main')
    })
    .toBe(MAIN_SCRIPT_LINES)
  await expect
    .poll(async () => {
      const text = await textOf(main)

      return text.includes('TRAMPLE_ATTACK')
    })
    .toBe(true)

  // the colors of the language are the marks of the pieces of the source: the field keeps its own text and the panel
  // keeps the undo of the script (2026-12-06, the owner: the one editor of the two)
  await expect(dialog.locator('[data-script="main"] .segment-asl-command').first()).toBeVisible()
  await expect(dialog.locator('[data-script="main"] .segment-asl-comment').first()).toBeVisible()
  await expect(dialog.locator('[data-script="main"] .segment-asl-variable').first()).toBeVisible()
  await expect(dialog.locator('[data-panel="main"] .revert')).toBeDisabled()
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toHaveCount(0)

  // the aids of the reading (2026-12-04, the owner): a dot for every space, an arrow for every tab, and a line at every
  // tab stop below the indentation of a line. The file of the fixture has both spaces and tabs, and the language reads
  // a tab as two columns (the tab size of the extension of the language)
  const spaces = dialog.locator('[data-script="main"] .cm-highlightSpace')
  const tabs = dialog.locator('[data-script="main"] .cm-highlightTab')

  await expect(spaces.first()).toBeVisible()
  await expect(tabs.first()).toBeVisible()
  await expect
    .poll(async () => {
      return await dialog.locator('[data-script="main"] .cm-line[style*="--guides"]').count()
    })
    .toBeGreaterThan(0)
  expect(
    await main.evaluate((node) => {
      return getComputedStyle(node).tabSize
    }),
  ).toBe('2')

  // the numbers stand on the rows of the text: the padding of the panel moves the two together
  const rowTops = await page.evaluate(() => {
    const script = globalThis.document.querySelector('[data-script="main"]')
    const firstNumber = [...(script?.querySelectorAll(':scope .cm-lineNumbers .cm-gutterElement') ?? [])].find(
      (element) => {
        return globalThis.getComputedStyle(element).visibility !== 'hidden'
      },
    )
    const lines = [...(script?.querySelectorAll(':scope .cm-content .cm-line') ?? [])]

    return {
      number: firstNumber?.getBoundingClientRect().top ?? Number.NaN,
      line: lines[0]?.getBoundingClientRect().top ?? Number.NaN,
    }
  })

  expect(Math.abs(rowTops.number - rowTops.line)).toBeLessThanOrEqual(1)

  // the field scrolls its text (the code mirror draws the window of the document, not the whole script)
  const scrolls = await page.evaluate(() => {
    const script = globalThis.document.querySelector('[data-script="main"]')
    const field = script?.querySelector('.cm-scroller')

    return { client: field?.clientHeight ?? 0, scroll: field?.scrollHeight ?? 0 }
  })

  expect(scrolls.scroll).toBeGreaterThan(scrolls.client)

  const scroller = dialog.locator('[data-script="main"] .cm-scroller')

  // a line far down the script has its guides too: the field reads the aids of the window again on the scroll
  await scroller.evaluate((element) => {
    element.scrollTop = 1000 * 14.85
  })

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        const script = globalThis.document.querySelector('[data-script="main"]')
        const field = script?.querySelector<HTMLElement>('.cm-scroller')
        const scrollerBox = field?.getBoundingClientRect()

        if (field === null || field === undefined || scrollerBox === undefined || field.scrollTop === 0) {
          return false
        }

        return [
          ...(script?.querySelectorAll<HTMLElement>(':scope .cm-content .cm-line[style*="--guides"]') ?? []),
        ].some((line) => {
          const rect = line.getBoundingClientRect()

          return rect.bottom > scrollerBox.top && rect.top < scrollerBox.bottom
        })
      })
    })
    .toBe(true)

  // the numbers and the text stand on the rows of the field after the scroll: the first pair the window shows is on the
  // same row, and the gutter stays on the left edge of the scroller (it does not slip over the header of the panel)
  const scrolledRows = await page.evaluate(() => {
    const script = globalThis.document.querySelector('[data-script="main"]')
    const scroller = script?.querySelector('.cm-scroller')
    const scrollerBox = scroller?.getBoundingClientRect()

    function firstVisibleOf(selector: string): { top: number } | undefined {
      return [...(script?.querySelectorAll(selector) ?? [])]
        .filter((element) => {
          return globalThis.getComputedStyle(element).visibility !== 'hidden'
        })
        .map((element) => {
          return element.getBoundingClientRect()
        })
        .find((rect) => {
          return (
            scrollerBox !== undefined &&
            scrollerBox !== null &&
            rect.bottom > scrollerBox.top &&
            rect.top < scrollerBox.bottom
          )
        })
    }

    const numberRect = firstVisibleOf(':scope .cm-lineNumbers .cm-gutterElement')
    const lineRect = firstVisibleOf(':scope .cm-content .cm-line')

    return {
      scrollTop: (scroller as HTMLElement | null | undefined)?.scrollTop ?? 0,
      numberTop: numberRect?.top ?? Number.NaN,
      lineTop: lineRect?.top ?? Number.NaN,
      gutterLeft: script?.querySelector('.cm-gutters')?.getBoundingClientRect().left ?? Number.NaN,
      scrollerLeft: scrollerBox?.left ?? Number.NaN,
    }
  })

  expect(scrolledRows.scrollTop).toBeGreaterThan(1000)
  expect(Math.abs(scrolledRows.numberTop - scrolledRows.lineTop)).toBeLessThanOrEqual(1)
  expect(Math.abs(scrolledRows.gutterLeft - scrolledRows.scrollerLeft)).toBeLessThanOrEqual(1)

  // a character typed at the end of the script is an edit: the reset of the panel is enabled, and the export writes it
  // into the archive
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

  await expect(dialog.locator('[data-panel="main"] .revert')).toBeEnabled()
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toHaveText('edited')

  // the reset, the undo and the redo of the panel stand in one row in its header (2026-12-14, the owner)
  const header = dialog.locator('[data-panel="main"] header')

  await expect(header.locator('.revert')).toBeVisible()
  await expect(header.locator('.history-undo')).toBeVisible()
  await expect(header.locator('.history-redo')).toBeVisible()

  // the undo of the field is the undo of the text, not the undo of the level: the character goes, and the reset goes off
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return (await textOf(main)) === before
    })
    .toBe(true)
  await expect(dialog.locator('[data-panel="main"] .revert')).toBeDisabled()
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
  await expect(dialog.locator('[data-panel="main"] .revert')).toBeEnabled()
})

test('the prettify button formats the script as one step, and the undo takes it back', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)
  const source = 'ON INIT {\n\tSET #a 1   \n\n\n SET #b 2\n}\n'
  const formatted = 'ON INIT {\n  SET #a 1\n\n  SET #b 2\n}\n'

  await setSourceOf(main, source)

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe(source)

  const prettify = dialog.locator('[data-panel="main"] .prettify')

  await expect(prettify).toBeEnabled()
  await prettify.click()

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe(formatted)

  await dialog.locator('[data-panel="main"] .history-undo').click()

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe(source)

  await dialog.locator('[data-panel="main"] .history-redo').click()

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe(formatted)
})

test('Control+/ toggles the comment of an ASL line', async ({ page }) => {
  const { main } = await openTheScripts(page)

  await setSourceOf(main, 'SET #a 1\nSET #b 2\n')
  await main.click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+/')

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe('// SET #a 1\nSET #b 2\n')

  await page.keyboard.press('Control+/')

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe('SET #a 1\nSET #b 2\n')
})

test('an edit of a script survives a reload, and the revert of the panel takes it back', async ({ page }) => {
  const rig = await openTheScripts(page)
  const { dialog, main, list } = rig
  const mainRow = list.locator('.tree-main').filter({ hasText: 'human_base' }).first()

  await putCaretAtEndOf(main)
  await page.keyboard.type(MARKER)

  await expect
    .poll(async () => {
      const text = await textOf(main)

      return text.includes(MARKER)
    })
    .toBe(true)
  await expect(dialog.locator('[data-panel="main"] .revert')).toBeEnabled()

  // the close writes what the dialog waited on: the main row marks the edited main script, and the instance row stays
  // unmarked
  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)
  await expect(mainRow).toHaveAttribute('data-scripts-edited', 'true')
  await expect(rig.row).not.toHaveAttribute('data-scripts-edited', 'true')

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

  await expect(mainRow).toHaveAttribute('data-scripts-edited', 'true')
  await expect(row).not.toHaveAttribute('data-scripts-edited', 'true')
  await row.locator('.scripts').click()

  const reopened = page.locator('[role="dialog"]')
  const reopenedMain = reopened.locator('[data-script="main"] .cm-content')

  await expect
    .poll(async () => {
      const text = await sourceOf(reopenedMain)

      return text.includes(MARKER)
    })
    .toBe(true)
  await expect(reopened.locator('[data-panel="main"] .revert')).toBeEnabled()

  // the revert forgets the record: the panel shows the file again, and the main row loses its dot
  await reopened.locator('[data-panel="main"] button[aria-label="Revert to the data directory"]').click()

  await expect
    .poll(async () => {
      const text = await sourceOf(reopenedMain)

      return text.includes(MARKER)
    })
    .toBe(false)
  await expect(reopened.locator('[data-panel="main"] .revert')).toBeDisabled()

  await reopened.locator('button[aria-label="Close"]').click()

  await expect(row).not.toHaveAttribute('data-scripts-edited', 'true')
  await expect(mainRow).not.toHaveAttribute('data-scripts-edited', 'true')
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

test('the reset of a panel keeps the redo of its edited text', async ({ page }) => {
  const { dialog, list, main } = await openTheScripts(page)

  await expect
    .poll(async () => {
      const text = await textOf(main)

      return text.includes('TRAMPLE_ATTACK')
    })
    .toBe(true)

  const original = await textOf(main)

  await putCaretAtEndOf(main)
  await page.keyboard.type(MARKER)
  await expect
    .poll(async () => {
      const text = await textOf(main)

      return text.includes(MARKER)
    })
    .toBe(true)

  const edited = await textOf(main)
  const reset = dialog.locator('[data-panel="main"] .revert')

  await expect(reset).toBeEnabled()
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toHaveText('edited')
  await reset.click()

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe(original)
  await expect(reset).toBeDisabled()
  await expect(dialog.locator('[data-panel="main"] [data-mark="edited"]')).toHaveCount(0)

  const redo = dialog.locator('[data-panel="main"] .history-redo')

  await expect(redo).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // the close keeps the history of the reset, and opening the script again leaves the redo side on the screen
  const reopened = await openTheScriptsOfList(page, list)

  await expect
    .poll(async () => {
      return await textOf(reopened.main)
    })
    .toBe(original)

  const reopenedRedo = reopened.dialog.locator('[data-panel="main"] .history-redo')

  await expect(reopenedRedo).toBeEnabled()
  await reopenedRedo.click()
  await expect
    .poll(async () => {
      return await textOf(reopened.main)
    })
    .toBe(edited)
  await expect(reopened.dialog.locator('[data-panel="main"] [data-mark="edited"]')).toHaveText('edited')
})

test('the entity list filters the rows whose script has an edit', async ({ page }) => {
  const { dialog, list, main } = await openTheScripts(page)

  await putCaretAtEndOf(main)
  await page.keyboard.type(MARKER)
  await expect(dialog.locator('[data-panel="main"] .revert')).toBeEnabled()
  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)

  const editedRows = list.locator('.tree-main[data-scripts-edited="true"]')

  await expect(editedRows).toHaveCount(1)
  await expect(list.locator('.instance-row[data-scripts-edited="true"]')).toHaveCount(0)

  const editedCount = await editedRows.count()

  expect(editedCount).toBeGreaterThan(0)

  const filters = list.getByRole('button', { name: 'Filters' })
  const editedFilter = list.getByRole('menuitemcheckbox', { name: 'Has its script changed' })

  await filters.click()
  await editedFilter.click()
  await expect(editedFilter).toHaveAttribute('aria-checked', 'true')
  await filters.click()

  // the search is cleared, and the filter keeps the edited main row without its unedited instances
  await list.getByRole('searchbox', { name: 'Search entities' }).fill('')
  await expect(list.locator('.tree-row[data-scripts-edited="true"]')).toHaveCount(editedCount)
  await expect(list.locator('.row:not(.player-row)')).toHaveCount(0)
  await expect(list.locator('.player-row')).toHaveCount(0)

  // a search that only finds unedited rows keeps nothing while the filter is on
  await list.getByRole('searchbox', { name: 'Search entities' }).fill('system')
  await expect(list.locator('.tree-row[data-scripts-edited="true"]')).toHaveCount(0)
  await expect(list).toContainText('No edited entity matches the search.')

  // switching the filter off brings the searched rows back
  await filters.click()
  await editedFilter.click()
  await expect(editedFilter).toHaveAttribute('aria-checked', 'false')
  await filters.click()
  await expect
    .poll(async () => {
      return await list.locator('.row:not(.player-row)').count()
    })
    .toBeGreaterThan(0)
})

test('a script the data directory does not have starts empty, and its edit is kept', async ({ page }) => {
  const rig = await openTheScripts(page)
  const { dialog, list } = rig

  // the instance script of the fixture is not in the data directory: the panel is empty, and the header says why
  await expect(dialog.locator('[data-panel="instance"] [data-mark="missing"]')).toBeVisible()
  await expect
    .poll(async () => {
      return await textOf(dialog.locator('[data-script="instance"] .cm-content'))
    })
    .toBe('')

  // the field of the panel takes the caret from a click in its box
  await dialog.locator('[data-script="instance"] .cm-content').click({ position: { x: 200, y: 20 } })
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
  await expect(dialog.locator('[data-panel="instance"] .revert')).toBeEnabled()

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(rig.row).toHaveAttribute('data-scripts-edited', 'true')

  // the record of a file the directory does not have is kept the same way: the panel comes back with the text
  const row = list.locator(`[data-entity-index="${rig.index}"]`)

  await row.locator('.scripts').click()

  const reopened = page.locator('[role="dialog"]')
  const reopenedInstance = reopened.locator('[data-script="instance"] .cm-content')

  // the dialog reads the file and the record: the text of the panel is the signal
  await expect
    .poll(async () => {
      const text = await sourceOf(reopenedInstance)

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
  await expect(reopened.locator('[data-panel="instance"] .revert')).toBeEnabled()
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

test('the script of a panel folds its block, and the numbering jumps', async ({ page }) => {
  const { dialog } = await openTheScripts(page)

  const panel = dialog.locator('[data-script="main"]')
  const open = panel.locator('.fold-control-open')

  // the script has one block on the lines the window shows: the `ON INIT` of the fixture
  await expect(open).toHaveCount(1)
  await expect(open).toHaveCSS('opacity', '0')

  await panel.locator('.cm-foldGutter').hover()

  await expect(open).toHaveCSS('opacity', '1')

  await open.click()

  const placeholder = panel.locator('.cm-foldPlaceholder')

  await expect(placeholder).toHaveText('...')

  // the lines between the braces go, the line of the closing one stays, and the numbering jumps from the opening line
  const openingLine = panel.locator('.cm-content .cm-line').nth(6)

  await expect(openingLine).toContainText('ON INIT {')
  await expect(openingLine).toContainText('...')

  const numbers = await panel.evaluate((node) => {
    return [...node.querySelectorAll(':scope .cm-lineNumbers .cm-gutterElement')]
      .filter((element) => {
        return globalThis.getComputedStyle(element).visibility !== 'hidden'
      })
      .map((element) => {
        return (element.textContent ?? '').trim()
      })
  })

  expect(numbers.slice(0, 7)).toStrictEqual(['1', '2', '3', '4', '5', '6', '7'])
  expect(Number(numbers[7])).toBeGreaterThan(8)

  // the closed caret is there without the pointer, and it opens the block again
  await page.mouse.move(0, 0)

  const closed = panel.locator('.cm-foldGutter .fold-control-closed:visible')

  await expect(closed).toHaveCount(1)

  await closed.click()

  await expect(placeholder).toHaveCount(0)
})

test('the scripts of a zip open without the data dir (the files of the level win)', async ({ page }, testInfo) => {
  test.setTimeout(120_000)

  // the zip of a level carries the scripts of its own entities: the dialog reads them without a data dir (2026-12-13,
  // the owner: the panels were empty until the folder of the game arrived)
  const archive = new JSZip()

  for (const name of LEVEL_FILES) {
    archive.file(name, await readFile(join(LEVEL_FIXTURE_DIR, 'graph', 'levels', 'level8', name)))
  }

  archive.file(NPC_SCRIPT_PATH, ZIP_SCRIPT)

  const zipPath = testInfo.outputPath('level.zip')

  await writeFile(zipPath, Buffer.from(await archive.generateAsync({ type: 'arraybuffer' })))

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SCRIPT_LAYOUT)
  await page.goto(`/?fromZip=${encodeURIComponent(zipPath)}`)

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })

  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator('[data-entity-index]').first()

  await expect(row).toBeVisible()

  await row.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')

  await expect(dialog).toBeVisible()

  const main = dialog.locator('[data-script="main"] .cm-content')

  await expect
    .poll(
      async () => {
        return await sourceOf(main)
      },
      { timeout: 30_000 },
    )
    .toBe(ZIP_SCRIPT)

  // the file came from the zip of the level, and the badge of the header says so
  await expect(dialog.locator('[data-panel="main"] .ScriptSourceBadge')).toHaveText('custom')
})

test('the guides of an indented row stay at its start, and the markers of the caret row sit at its end', async ({
  page,
}) => {
  const { dialog, main } = await openTheScripts(page)

  const text = await sourceOf(main)
  const lines = text.split('\n')
  const which = lines.findIndex((line) => {
    return line.startsWith(' ')
  })

  expect(which).toBeGreaterThan(0)

  const start = lines.slice(0, which).reduce((sum, line) => {
    return sum + line.length + 1
  }, 0)

  await putCaretOf(main, start + 1)

  const line = dialog.locator('[data-script="main"] .cm-activeLine').first()

  await expect(line).toHaveCount(1)

  await expect
    .poll(async () => {
      return await line.evaluate((element) => {
        return Number.parseFloat(getComputedStyle(element, '::before').left)
      })
    })
    .toBeGreaterThan(0)

  // the background of the row is the guide of the indentation: the two markers of the caret are pseudo elements, so the
  // layers of the two do not take each other's place (the guide of an indented row was drawn at the end of it, the
  // 2026-12-13 bug of the owner)
  const styles = await line.evaluate((element) => {
    const before = getComputedStyle(element, '::before')

    return {
      background: getComputedStyle(element).backgroundImage,
      content: before.content,
      height: before.height,
      left: before.left,
    }
  })

  expect(styles.background).toContain('repeating-linear-gradient')
  expect(styles.content).toBe('""')
  expect(styles.height).toBe('1px')
  expect(Number.parseFloat(styles.left)).toBeGreaterThan(0)
})

test('the main script is not the instance script of another entity when the zip carries the instances only', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)

  // the level of the game, with its data dir: the dialog tells the two paths of the first npc
  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SCRIPT_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  let list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })

  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const firstRow = list.locator('[data-entity-index]').first()

  await expect(firstRow).toBeVisible()
  await firstRow.locator('.scripts').click()

  let dialog = page.locator('[role="dialog"]')

  await expect(dialog).toBeVisible()

  const mainPath = dialog.locator('[data-panel="main"] .path').textContent()
  const instancePath = dialog.locator('[data-panel="instance"] .path').textContent()
  const mainScript = (await mainPath) ?? ''
  const instanceScript = (await instancePath) ?? ''

  expect(mainScript).toContain('/marker.asl'.replace('marker', 'human_base'))
  expect(instanceScript).toContain('human_base_')

  await dialog.locator('button[aria-label="Close"]').click()

  // the zip of the level: the level files and the instance script of one entity, and no main script at all
  const archive = new JSZip()

  for (const name of LEVEL_FILES) {
    archive.file(name, await readFile(join(LEVEL_FIXTURE_DIR, 'graph', 'levels', 'level8', name)))
  }

  archive.file(instanceScript, '// the script of one instance\n')

  const zipPath = testInfo.outputPath('instances-only.zip')

  await writeFile(zipPath, Buffer.from(await archive.generateAsync({ type: 'arraybuffer' })))

  // the level of the zip opens without a data dir: the main panel has no file, and the panel of the instance has its own
  await page.goto(`/?fromZip=${encodeURIComponent(zipPath)}`)

  list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })

  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const rows = list.locator('[data-entity-index]')

  await expect(rows.first()).toBeVisible()

  // the first entity: its own instance script
  await rows.first().locator('.scripts').click()

  dialog = page.locator('[role="dialog"]')

  await expect(dialog).toBeVisible()

  const instanceField = dialog.locator('[data-script="instance"] .cm-content')

  await expect
    .poll(
      async () => {
        return await sourceOf(instanceField)
      },
      { timeout: 30_000 },
    )
    .toBe('// the script of one instance\n')

  // the main script is not in the zip and there is no data dir: the panel stays empty, and the badge of the source
  // is not there (the name of the instance script is not the main script of the model, 2026-12-13, the owner)
  expect(await sourceOf(dialog.locator('[data-script="main"] .cm-content'))).toBe('')
  await expect(dialog.locator('[data-panel="main"] .ScriptSourceBadge')).toHaveCount(0)
  await expect(dialog.locator('[data-panel="main"] [data-mark="missing"]')).toBeVisible()

  await dialog.locator('button[aria-label="Close"]').click()

  // the second entity: no script at all, and the main panel does not take the file of the first one
  await rows.nth(1).locator('.scripts').click()

  dialog = page.locator('[role="dialog"]')

  await expect(dialog).toBeVisible()

  expect(await sourceOf(dialog.locator('[data-script="main"] .cm-content'))).toBe('')
  expect(await sourceOf(dialog.locator('[data-script="instance"] .cm-content'))).toBe('')
  await expect(dialog.locator('[data-panel="main"] .ScriptSourceBadge')).toHaveCount(0)
})

/**
 * The script of the owner's example: a local variable set in two event blocks and read by interpolations in three, and
 * a label with a `goto` to it.
 */
const ASL_SYMBOLS_SOURCE = `ON INIT {
  SET §is_active 0
  HEROSAY "is active: ~§is_active~"
  ACCEPT
}

ON INITEND {
  SET §is_active 1
  HEROSAY "is active: ~§is_active~"
  ACCEPT
}

ON CUSTOM_EVENT {
  HEROSAY "is active: ~§is_active~"
  IF (§is_active == 1) HEROSAY "on"
  ACCEPT
}

>>done
goto done
`

test('the places of a variable are marked, its tooltip says the scope and the type, and a ctrl click jumps to the assignment above it', async ({
  page,
}) => {
  const { main } = await openTheScripts(page)

  await setSourceOf(main, ASL_SYMBOLS_SOURCE)

  // the caret on the use of the first block: the five places of the variable take a box, the one of the caret a step
  // stronger
  const firstUse = offsetIn(ASL_SYMBOLS_SOURCE, '§is_active', offsetIn(ASL_SYMBOLS_SOURCE, '~'))
  await putCaretOf(main, firstUse + 2)

  await expect
    .poll(async () => {
      return await main.locator('.asl-occurrence').count()
    })
    .toBe(6)
  await expect(main.locator('.asl-occurrence-current')).toHaveCount(1)

  // the tooltip of the variable: the sigil says the scope and the type, and the first assignment says its line
  await main.locator('.asl-occurrence-current').hover()

  const popup = page.locator('.asl-symbol-popup')

  await expect(popup).toBeVisible({ timeout: 10_000 })
  await expect(popup).toContainText('§is_active')
  await expect(popup).toContainText('local integer variable')
  await expect(popup).toContainText('First assigned at line 2')

  // the tooltip stands over the dialog: the popup is at the place of the pointer and the scrim of the dialog does not
  // hide it (2026-12-14, the owner: the tooltip of a name did not show in the modal)
  await expect
    .poll(
      async () => {
        return await page.evaluate(() => {
          const element = globalThis.document.querySelector('.asl-symbol-popup')

          if (element === null) {
            return false
          }

          const box = element.getBoundingClientRect()
          const middleX = box.width / 2
          const middleY = box.height / 2
          const at = globalThis.document.elementFromPoint(box.left + middleX, box.top + middleY)

          return at !== null && at.closest('.asl-symbol-popup') !== null
        })
      },
      { timeout: 10_000 },
    )
    .toBe(true)

  // the name under the pointer takes an underline while the control key is held
  const hovered = await boxOfWordOf(main, firstUse)

  await page.mouse.move(hovered.x, hovered.y)
  await page.keyboard.down('Control')
  await page.mouse.move(hovered.x + 1, hovered.y)

  await expect
    .poll(async () => {
      return await main.locator('.asl-jump-target').count()
    })
    .toBe(1)

  await page.keyboard.up('Control')

  // the control click of a use jumps to the assignment above it: the use of the third block goes to the SET of the
  // second block, which is the last assignment above it (2026-12-14, the owner)
  const thirdUse = offsetIn(ASL_SYMBOLS_SOURCE, '§is_active', offsetIn(ASL_SYMBOLS_SOURCE, 'CUSTOM_EVENT'))
  const box = await boxOfWordOf(main, thirdUse)

  await page.keyboard.down('Control')
  await page.mouse.click(box.x, box.y)
  await page.keyboard.up('Control')

  await expect
    .poll(async () => {
      return await caretLineOf(main)
    })
    .toBe('  SET §is_active 1')

  // the assignment itself has no jump: the click leaves the caret on it
  const assignment = offsetIn(ASL_SYMBOLS_SOURCE, '§is_active', offsetIn(ASL_SYMBOLS_SOURCE, 'SET §is_active 1'))
  const assignmentBox = await boxOfWordOf(main, assignment)

  await page.keyboard.down('Control')
  await page.mouse.click(assignmentBox.x, assignmentBox.y)
  await page.keyboard.up('Control')

  await expect
    .poll(async () => {
      return await caretLineOf(main)
    })
    .toBe('  SET §is_active 1')

  // the use of a plain expression (not an interpolation) jumps the same way: the variable of the condition goes to the
  // `set` above it (2026-12-14, the owner: the plain use of the ratman script took no underline and no jump)
  const plainUse = offsetIn(ASL_SYMBOLS_SOURCE, '§is_active', offsetIn(ASL_SYMBOLS_SOURCE, 'IF (§is_active'))
  const plainBox = await boxOfWordOf(main, plainUse)

  await page.keyboard.down('Control')
  await page.mouse.click(plainBox.x, plainBox.y)
  await page.keyboard.up('Control')

  await expect
    .poll(async () => {
      return await caretLineOf(main)
    })
    .toBe('  SET §is_active 1')
})

test('a goto jumps to its label, and the label says where it is defined', async ({ page }) => {
  const { main } = await openTheScripts(page)

  await setSourceOf(main, ASL_SYMBOLS_SOURCE)

  const target = offsetIn(ASL_SYMBOLS_SOURCE, 'done', offsetIn(ASL_SYMBOLS_SOURCE, 'goto'))

  await putCaretOf(main, target)

  // two places of the label: the mark and the goto
  await expect
    .poll(async () => {
      return await main.locator('.asl-occurrence').count()
    })
    .toBe(2)

  const hoverBox = await boxOfWordOf(main, target)

  await page.mouse.move(hoverBox.x, hoverBox.y)

  const popup = page.locator('.asl-symbol-popup')

  await expect(popup).toBeVisible({ timeout: 10_000 })
  await expect(popup).toContainText('done')
  await expect(popup).toContainText('label')
  await expect(popup).toContainText('Defined at line 19')

  const box = await boxOfWordOf(main, target)

  await page.keyboard.down('Control')
  await page.mouse.click(box.x, box.y)
  await page.keyboard.up('Control')

  await expect
    .poll(async () => {
      return await caretLineOf(main)
    })
    .toBe('>>done')
})

test('F2 renames the places of one sigil, and the sigil of the new word takes the places with it', async ({ page }) => {
  const { main } = await openTheScripts(page)
  const source = 'set #count 0\nset $count "a"\nherosay "~#count~ ~$count~"\n'

  await setSourceOf(main, source)

  // the caret on the `$count` of the second line: F2 opens the input on the whole word
  await putCaretOf(main, offsetIn(source, '$count', offsetIn(source, 'set $count')))
  await page.keyboard.press('F2')

  const panel = page.locator('.rename-popup')

  await expect(panel).toBeVisible()

  const input = page.locator('#asl-rename-input')

  expect(await input.inputValue()).toBe('$count')

  // the new word takes another sigil: the two places of the old `$count` go with it, and the `#count` stays
  await page.keyboard.type('#total')
  await page.keyboard.press('Enter')

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe('set #count 0\nset #total "a"\nherosay "~#count~ ~#total~"\n')

  await expect(panel).toHaveCount(0)
})

test('the kinds of a script take the colors of the language', async ({ page }) => {
  const { main } = await openTheScripts(page)
  const source = `ON INIT {
>>done
SET #count 1
IF (#count == 1) HEROSAY "a ~#count~"
SPELLCAST -smdf 20000 1.5
~#count~
GOTO done
// the note
}
`

  await setSourceOf(main, source)

  const colors = await main.evaluate((node) => {
    const kinds = [
      'command',
      'event',
      'flow',
      'variable',
      'string',
      'number',
      'label',
      'flag',
      'operator',
      'punctuation',
      'interpolation',
      'comment',
    ]
    const read: Record<string, string> = {}

    for (const kind of kinds) {
      const element = node.querySelector(`.segment-asl-${kind}`)

      if (element === null) {
        read[kind] = ''
      } else {
        read[kind] = globalThis.getComputedStyle(element).color
      }
    }

    return read
  })

  for (const color of Object.values(colors)) {
    expect(color).not.toBe('')
  }

  // the kinds the editor colored the same before (the default text color) are told apart now: a variable, a string, a
  // number, a label, a flag, an operator, an interpolation and a comment
  const plain = colors.command

  for (const kind of ['variable', 'string', 'number', 'label', 'flag', 'operator', 'interpolation', 'comment']) {
    expect(colors[kind]).not.toBe(plain)
  }
})

test('a command says what it does, and its fixed operands are offered', async ({ page }) => {
  const { main } = await openTheScripts(page)
  const source = '  set_shop yes\n'

  await setSourceOf(main, source)

  const box = await boxOfWordOf(main, offsetIn(source, 'set_shop'))

  await page.mouse.move(box.x, box.y)

  const popup = page.locator('.asl-command-popup')

  await expect(popup).toBeVisible({ timeout: 10_000 })
  await expect(popup).toContainText('set_shop')
  await expect(popup).toContainText("Whether the entity's inventory functions as a")
  await expect(popup).toContainText('items can only be taken out for gold')
  await expect(popup.locator('a[href="https://arx-tools.github.io/wiki/Script:shopmultiply"]')).toHaveText(
    'SHOP_MULTIPLY',
  )
  await expect(popup.locator('a[href="https://arx-tools.github.io/wiki/Script:shopcategory"]')).toHaveText(
    'SHOP_CATEGORY',
  )
  await expect(popup.locator('a[href="https://arx-tools.github.io/wiki/Script:Commands"]')).toBeVisible()

  // the completion of the operand offers the two values of the command, and Enter writes the choice
  await setSourceOf(main, 'SET_SHOP ')
  await putCaretAtEndOf(main)
  await page.keyboard.press('Control+Space')

  const list = page.locator('.cm-tooltip-autocomplete')

  await expect(list).toBeVisible()
  await expect(list.locator('.cm-completionLabel', { hasText: /^YES$/u })).toBeVisible()
  await expect(list.locator('.cm-completionLabel', { hasText: /^NO$/u })).toBeVisible()

  // the list of the script is pending for a moment after the typing (the debounce of the code mirror): the click takes
  // the choice only when it is active
  await page.waitForTimeout(300)
  await list.locator('.cm-completionLabel', { hasText: /^YES$/u }).click()

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe('SET_SHOP YES')
})

test('the completion follows the underscores of a command, and Escape closes only the list', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)

  await setSourceOf(main, '')
  await putCaretAtEndOf(main)
  await page.keyboard.type('set_')

  const list = page.locator('.cm-tooltip-autocomplete')

  // the engine strips the underscores, and the list follows the typed variant: set_ offers set_shop
  await expect(list).toBeVisible()
  await expect(list.locator('.cm-completionLabel', { hasText: /^set_shop$/u })).toBeVisible()

  await page.keyboard.type('s')

  await expect(list.locator('.cm-completionLabel', { hasText: /^set_shop$/u })).toBeVisible()

  // the Escape of the list closes the list only, and the dialog stays open
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(dialog).toBeVisible()

  // the list opens again on the word, and the choice writes the command with the underscore of the typed variant
  await page.keyboard.press('Control+Space')
  await expect(list).toBeVisible()
  await expect(list.locator('.cm-completionLabel', { hasText: /^set_shop$/u })).toBeVisible()

  // the list of the script is pending for a moment after the typing (the debounce of the code mirror): the click takes
  // the choice only when it is active
  await page.waitForTimeout(300)
  await list.locator('.cm-completionLabel', { hasText: /^set_shop$/u }).click()

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe('set_shop')

  // without a list the Escape closes the dialog again
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('a command tooltip shows on the instance panel too', async ({ page }) => {
  const { instance } = await openTheScripts(page)
  const source = 'ON CUSTOM {\n  SET_SHOP NO\n}\n'

  await setSourceOf(instance, source)

  const box = await boxOfWordOf(instance, offsetIn(source, 'SET_SHOP'))

  await page.mouse.move(box.x, box.y)

  const popup = page.locator('.asl-command-popup')

  await expect(popup).toBeVisible({ timeout: 10_000 })
  await expect(popup).toContainText('SET_SHOP')
  await expect(popup).toContainText("Whether the entity's inventory functions as a")
  await expect(popup).toContainText('items can only be taken out for gold')
})

test('a name of the instance script jumps to its definition in the main script', async ({ page }) => {
  const { main, instance } = await openTheScripts(page)
  const mainSource = 'SET §is_active 1\n>>done\n'
  const instanceSource = `ON INIT {
  IF (§is_active == 1) HEROSAY "on"
  GOTO done
}
`

  await setSourceOf(main, mainSource)
  await setSourceOf(instance, instanceSource)

  // the name has no definition of its own in the instance: the control key makes a link of it
  const use = offsetIn(instanceSource, '§is_active', offsetIn(instanceSource, 'IF'))
  const useBox = await boxOfWordOf(instance, use)

  await page.mouse.move(useBox.x, useBox.y)
  await page.keyboard.down('Control')
  await page.mouse.move(useBox.x + 1, useBox.y)

  await expect
    .poll(async () => {
      return await instance.locator('.asl-jump-target').count()
    })
    .toBe(1)

  await page.keyboard.up('Control')

  await page.keyboard.down('Control')
  await page.mouse.click(useBox.x, useBox.y)
  await page.keyboard.up('Control')

  await expect
    .poll(async () => {
      return await caretLineOf(main)
    })
    .toBe('SET §is_active 1')

  // a goto to a label the instance does not define goes to the mark of the main script
  const label = offsetIn(instanceSource, 'done', offsetIn(instanceSource, 'GOTO'))
  const labelBox = await boxOfWordOf(instance, label)

  await page.keyboard.down('Control')
  await page.mouse.click(labelBox.x, labelBox.y)
  await page.keyboard.up('Control')

  await expect
    .poll(async () => {
      return await caretLineOf(main)
    })
    .toBe('>>done')
})

test('the undo and the redo of a script stay with the panel across a close and a reload', async ({ page }) => {
  const { dialog, list, main } = await openTheScripts(page)
  const first = 'SET #count 1\n'
  const second = 'SET #count 2\n'

  // the two states are two separate steps: the second edit waits more than the quiet window of the typing
  await setSourceOf(main, first)
  await page.waitForTimeout(600)
  await setSourceOf(main, second)

  test.setTimeout(180_000)

  const undo = dialog.locator('[data-panel="main"] .history-undo')
  const redo = dialog.locator('[data-panel="main"] .history-redo')

  await expect(undo).toBeEnabled()
  await expect(redo).toBeDisabled()

  // the keys of the script undo and redo its own states
  await main.focus()
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe(first)
  await expect(redo).toBeEnabled()

  await page.keyboard.press('Control+y')

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe(second)

  // the buttons of the footer do the same two steps
  await undo.click()

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe(first)

  await redo.click()

  await expect
    .poll(async () => {
      return await textOf(main)
    })
    .toBe(second)

  // the close of the dialog writes the history, and the next open shows the same text and the same steps
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  const reopened = await openTheScriptsOfList(page, list)

  await expect
    .poll(async () => {
      return await textOf(reopened.main)
    })
    .toBe(second)
  await expect(reopened.dialog.locator('[data-panel="main"] .history-undo')).toBeEnabled()

  // a reload of the page reads the history of the browser storage back
  await page.keyboard.press('Escape')
  await expect(reopened.dialog).toHaveCount(0)

  const reloaded = await openTheScriptsAfterReload(page)

  await expect
    .poll(async () => {
      return await textOf(reloaded.main)
    })
    .toBe(second)

  await reloaded.dialog.locator('[data-panel="main"] .history-undo').click()

  await expect
    .poll(async () => {
      return await textOf(reloaded.main)
    })
    .toBe(first)
})

test('a line selection of the script covers the line starts and leaves no piece on the next line', async ({ page }) => {
  const { main } = await openTheScripts(page)
  const text = await textOf(main)
  const firstBreak = text.indexOf('\n')
  const secondBreak = text.indexOf('\n', firstBreak + 1)

  expect(firstBreak).toBeGreaterThan(0)
  expect(secondBreak).toBeGreaterThan(firstBreak)

  // two lines and the break after them: the same range a line selection covers
  await putCaretOf(main, 0, secondBreak + 1)

  await expect
    .poll(async () => {
      const rects = await main.evaluate((element) => {
        const content = element.getBoundingClientRect()
        const root = element.closest('.CodeMirrorEditor')

        return [...(root?.querySelectorAll('.cm-selectionBackground') ?? [])]
          .map((node) => {
            const box = node.getBoundingClientRect()

            return { left: box.left - content.left, width: box.width }
          })
          .filter((box) => {
            return box.width > 0.5
          })
      })

      return (
        rects.length > 0 &&
        rects.every((rect) => {
          return rect.left <= 0.5 && rect.width >= 10
        })
      )
    })
    .toBe(true)
})
