import { expect, test, type Locator, type Page } from '@playwright/test'
import { FLAT_ROOMS_SOURCE } from '../../src/editor/modules/level/blankLevel.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  caretOf,
  renameKinds,
  seedLayout,
  setCaretOf,
  setSourceOf,
  sourceFieldOf,
  sourceOf,
  waitForLevel,
  waitForRoomsEditor,
} from './support/editor.ts'

/**
 * The caret of the undo and the redo of a `.rooms` source.
 *
 * @remarks
 * The step of the source keeps the caret it was typed with, and the undo and the redo put it back on the place of the
 * change: in a source of hundreds of lines the author sees which line changed, and the scroll follows the step (TODO
 * 425). The level comes over the network, and the source is on the dock of the `.rooms` editor: the layout is the one of
 * the editor preset, with the source in the place of the polygon inspector.
 */

/**
 * The field of the `.rooms` source.
 *
 * @param page The page to read.
 *
 * @returns The element the source is written in.
 */
function sourceField(page: Page): Locator {
  return sourceFieldOf(page)
}

test('the undo and the redo of a source put the caret on the place of the change', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  // the source keeps the definition of the plane and takes a smaller room: the change starts at the size of it
  const editedSource = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '500 500 500')
  const editPoint = FLAT_ROOMS_SOURCE.indexOf('room add ') + 'room add '.length

  // the step is on the history when the rebuild of it is done, and the button of the undo is the sign of it
  await expect(undo).toBeDisabled()

  await setSourceOf(field, editedSource)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the caret of the step is the one the author typed the source with: the end of the text of the fill
  expect(await caretOf(field)).toBe(editedSource.length)

  // the author walks away from the change, and the undo puts the text of the level back and the caret on the first
  // character the two sources do not share
  await page.keyboard.press('Control+Home')

  await undo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(FLAT_ROOMS_SOURCE)
  expect(await caretOf(field)).toBe(editPoint)

  // the redo puts the source and the caret of the step again
  await redo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(editedSource)
  expect(await caretOf(field)).toBe(editedSource.length)
})

test('the undo and the redo of a source survive a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  const editedSource = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '500 500 500')

  await setSourceOf(field, editedSource)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the steps of the level are written down after a short wait: the reload waits for the write, not for a guess of its
  // length
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('mapHistory:blank:flat') !== null
      })
    })
    .toBe(true)

  // the level is loaded again: the text of the source comes back from the draft, and the step of it from the stored
  // history of the level (2026-12-12, the owner: the text stayed and the undo was lost)
  await page.reload()
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  expect(await sourceOf(sourceField(page))).toBe(editedSource)
  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the restored step is a real one: the undo puts the source of the level back, and the redo writes the edit again
  await undo.click()
  await expect
    .poll(async () => {
      return await sourceOf(sourceField(page))
    })
    .toBe(FLAT_ROOMS_SOURCE)

  await redo.click()
  await expect
    .poll(async () => {
      return await sourceOf(sourceField(page))
    })
    .toBe(editedSource)
})

test('the Ctrl+Z of the source is the undo of the level, and the buttons follow it', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  await expect(undo).toBeDisabled()

  // the owner's steps: a line break at the start of the source, and the rebuild that records the step
  await setCaretOf(field, 0)
  await page.keyboard.press('Enter')

  const broken = `\n${FLAT_ROOMS_SOURCE}`

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(broken)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the key inside the field is the undo of the level: the text goes back, and the buttons of the widget with it
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(FLAT_ROOMS_SOURCE)

  await expect(undo).toBeDisabled()
  await expect(redo).toBeEnabled()

  // the redo of the field is the redo of the level
  await page.keyboard.press('Control+y')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(broken)

  await expect(undo).toBeEnabled()
  await expect(redo).toBeDisabled()
})

test('the undo button takes the pending source into the history before the step', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')
  const editedSource = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '500 500 500')

  await setSourceOf(field, editedSource)

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(editedSource)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the pending text and the click of the button arrive before the rebuild of the text could record it as a step: the
  // button commits the text first, and then takes it back, while the step before it stays on the history
  const pendingSource = editedSource.replace('500 500 500', '700 500 700')

  await field.evaluate((element, value) => {
    const editor = (
      element as {
        __arxEditorView?: {
          state: { doc: { length: number } }
          dispatch: (spec: unknown) => void
          focus: () => void
        }
      }
    ).__arxEditorView

    if (editor === undefined) {
      throw new Error('the field has no editor view')
    }

    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: value },
      selection: { anchor: value.length },
    })
    editor.focus()

    const button = globalThis.document.querySelector('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')

    if (!(button instanceof HTMLButtonElement)) {
      throw new TypeError('the undo button is not on the page')
    }

    button.click()
  }, pendingSource)

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(editedSource)

  // the step of the pending text is on the redo side, and the text does not come back on its own when its rebuild
  // would have run
  await page.waitForTimeout(600)

  expect(await sourceOf(field)).toBe(editedSource)
  await expect(undo).toBeEnabled()
  await expect(redo).toBeEnabled()
})

test('the Ctrl+Z of the source takes the pending text back before the last step', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const editedSource = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '500 500 500')

  await setSourceOf(field, editedSource)

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(editedSource)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  await setSourceOf(field, editedSource.replace('500 500 500', '700 500 700'))

  // the key of the field runs the same action as the button: the pending text goes on the history first, and the undo
  // takes that step back
  await field.focus()
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(editedSource)

  await page.waitForTimeout(600)

  expect(await sourceOf(field)).toBe(editedSource)
  await expect(undo).toBeEnabled()
})

test('the reset of a source writes the step once, with its folds and caret, and keeps the redo', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const panel = page.locator('[data-widget-kind="rooms-editor"]')
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')
  const reset = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Take every step back"]')
  const original = await sourceOf(field)

  await expect(undo).toBeDisabled()

  // the block is folded before the first step, so the step of the text keeps the fold
  await panel.locator('.cm-foldGutter').hover()
  await panel.locator('.fold-control-open').click()

  await expect(panel.locator('.cm-foldPlaceholder')).toHaveText('...')

  await setCaretOf(field, original.length)
  await page.keyboard.type('X')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(`${original}X`)

  // the first step is on the history before the second one starts
  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  await setCaretOf(field, 0)
  await page.keyboard.type('Y')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(`Y${original}X`)

  // opening the block after the second step is navigation: the step keeps the folds it was typed with
  await field.focus()
  await panel.locator('.cm-foldGutter').hover()
  await panel.locator('.cm-foldGutter .fold-control-closed:visible').click()

  await expect(panel.locator('.cm-foldPlaceholder')).toHaveCount(0)

  await field.evaluate((element) => {
    type Probe = {
      cover: boolean
      locked: boolean
      changes: number
    }

    const editor = (
      element as {
        __arxEditorView?: {
          dispatch: (spec: unknown) => void
        }
      }
    ).__arxEditorView

    if (editor === undefined) {
      throw new Error('the field has no editor view')
    }

    const dispatch = editor.dispatch.bind(editor)
    const probe: Probe = { cover: false, locked: false, changes: 0 }
    const store = globalThis as typeof globalThis & {
      __historyResetProbe?: Probe
      __historyResetObserver?: MutationObserver
    }

    store.__historyResetProbe = probe

    editor.dispatch = (spec: unknown): void => {
      if (typeof spec === 'object' && spec !== null && 'changes' in spec) {
        probe.changes = probe.changes + 1
      }

      dispatch(spec)
    }

    function check(): void {
      if (globalThis.document.querySelector('.history-reset-cover') === null) {
        return
      }

      probe.cover = true

      const content = globalThis.document.querySelector('[data-widget-kind="rooms-editor"] .cm-content')

      if (content?.getAttribute('contenteditable') === 'false') {
        probe.locked = true
      }
    }

    const observer = new MutationObserver(check)

    observer.observe(globalThis.document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['contenteditable'],
    })

    store.__historyResetObserver = observer
  })

  await reset.click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(original)

  await expect
    .poll(async () => {
      return await page.locator('.history-reset-cover').count()
    })
    .toBe(0)

  const probe = await page.evaluate(() => {
    const store = globalThis as typeof globalThis & {
      __historyResetProbe?: {
        cover: boolean
        locked: boolean
        changes: number
      }
      __historyResetObserver?: MutationObserver
    }

    store.__historyResetObserver?.disconnect()

    return store.__historyResetProbe
  })

  expect(probe?.cover).toBe(true)
  expect(probe?.locked).toBe(true)
  expect(probe?.changes).toBe(1)
  await expect(panel.locator('.cm-foldPlaceholder')).toHaveText('...')
  expect(await caretOf(field)).toBe(original.length)
  await expect(undo).toBeDisabled()
  await expect(redo).toBeEnabled()

  // the redo walks the steps in the order they were taken back: the first step puts the first edit back, the second
  // one the edit after it
  await redo.click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(`${original}X`)

  await expect(panel.locator('.cm-foldPlaceholder')).toHaveText('...')
  expect(await caretOf(field)).toBe(original.length + 1)

  await redo.click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(`Y${original}X`)

  await expect(panel.locator('.cm-foldPlaceholder')).toHaveText('...')
})

test('the reset of a blank level puts the source of the level back, and drops the history', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceField(page)
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')
  const reset = page.locator('.reset-source')
  const dialog = page.locator('.Modal .dialog')

  // the reset of the source is an action of the blank level, and it is in the footer of the field
  await expect(reset).toHaveCount(1)
  await expect(reset).toBeDisabled()

  const editedSource = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '500 500 500')

  await setSourceOf(field, editedSource)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)
  await expect(reset).toBeEnabled()

  // the dialog asks first: the escape leaves the text and the history alone
  await reset.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await sourceOf(field)).toBe(editedSource)
  await expect(undo).toBeEnabled()

  // the reset puts the source of the level back, and the history goes with it: nothing to undo or to make again
  await reset.click()
  await dialog.getByRole('button', { name: 'Reset the source' }).click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(FLAT_ROOMS_SOURCE)

  await expect(undo).toBeDisabled()
  await expect(redo).toBeDisabled()
  await expect(reset).toBeDisabled()

  // the draft of the level and the stored history of the map go too
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return Object.keys(localStorage).filter((key) => {
          return key.startsWith('roomsDraft:')
        }).length
      })
    })
    .toBe(0)

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('mapHistory:blank:flat')
      })
    })
    .toBeNull()

  // and a reload opens the source of the level, without a history of the text
  await page.reload()
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  expect(await sourceOf(sourceField(page))).toBe(FLAT_ROOMS_SOURCE)
  await expect(page.locator('.reset-source')).toBeDisabled()
})
