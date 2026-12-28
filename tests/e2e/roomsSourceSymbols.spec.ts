import { expect, test, type Locator, type Page } from '@playwright/test'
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
 * The names of a `.rooms` source in the editor: the jump to the `define` of a name (445), the value of a `$variable`
 * (446) and the rename of a name (447).
 *
 * @remarks
 * The level comes over the network, and the source is on the dock of the `.rooms` editor: the layout is the one of the
 * editor preset, with the source in the place of the polygon inspector.
 */

/**
 * A source with a definition, a room that names it and a variable of the size of the room.
 */
const SOURCE = `$size = 400
define corridor {
  floor custom jorge-[stone].jpg
  ceiling off
}
room add 200 $size 200 corridor
cursor save start
cursor restore start
`

/**
 * What the e2e reads of the view of the field: the two properties the code mirror keeps on the element of the content.
 */
type FieldView = {
  readonly __arxEditorView: {
    readonly state: {
      readonly doc: {
        readonly lines: number
        line(number: number): { readonly text: string; readonly from: number }
        lineAt(offset: number): { readonly number: number; readonly text: string; readonly from: number }
        readonly length: number
        toString(): string
      }
      readonly selection: { readonly main: { readonly head: number } }
    }
    coordsAtPos(offset: number): { readonly left: number; readonly top: number; readonly bottom: number }
    dispatch(spec: unknown): void
    focus(): void
  }
}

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

/**
 * Opens the editor on the blank level with a `.rooms` source on the dock.
 *
 * @param page The page to open.
 */
async function openTheSource(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  await setSourceOf(sourceField(page), SOURCE)
  await expect
    .poll(async () => {
      return await page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]').isEnabled()
    })
    .toBe(true)
}

/**
 * Reads the place of a word on the screen.
 *
 * @param field The field of the source.
 * @param offset The offset of the first character of the word in the source.
 *
 * @returns The middle of the first character of the word.
 */
async function boxOfWordOf(field: Locator, offset: number): Promise<{ readonly x: number; readonly y: number }> {
  return await field.evaluate((element, at: number) => {
    const view = (element as unknown as FieldView).__arxEditorView
    const box = view.coordsAtPos(at)

    return { x: box.left + 4, y: (box.top + box.bottom) / 2 }
  }, offset)
}

/**
 * Reads the text of the line of the caret.
 *
 * @param field The field of the source.
 *
 * @returns The line the caret stands on.
 */
async function caretLineOf(field: Locator): Promise<string> {
  return await field.evaluate((element) => {
    const view = (element as unknown as FieldView).__arxEditorView

    return view.state.doc.lineAt(view.state.selection.main.head).text
  })
}

/**
 * Puts the pointer over a word.
 *
 * @param page The page to move the pointer on.
 * @param field The field of the source.
 * @param offset The offset of the first character of the word in the source.
 */
async function moveOverWordOf(page: Page, field: Locator, offset: number): Promise<void> {
  const box = await boxOfWordOf(field, offset)

  await page.mouse.move(box.x, box.y)
}

/**
 * Clicks a word with the control key of the jump.
 *
 * @param page The page to click on.
 * @param field The field of the source.
 * @param offset The offset of the first character of the word in the source.
 */
async function controlClickWordOf(page: Page, field: Locator, offset: number): Promise<void> {
  const box = await boxOfWordOf(field, offset)

  // the control key is held around the click: the `modifiers` of a `mouse.click` are not the modifier of the page
  await page.keyboard.down('Control')
  await page.mouse.click(box.x, box.y)
  await page.keyboard.up('Control')
}

/**
 * The offset of the name of a definition in the source of the test.
 *
 * @returns The offset of the first character of `corridor` on the `define` line.
 */
function declarationOfCorridor(): number {
  return SOURCE.indexOf('define corridor') + 'define '.length
}

/**
 * The offset of the name of a definition in the room line of the source of the test.
 *
 * @returns The offset of the first character of the name in the `room add` line.
 */
function referenceOfCorridor(): number {
  return SOURCE.indexOf('room add 200 $size 200 corridor') + 'room add 200 $size 200 '.length
}

test('a Ctrl+click on a definition name jumps to its define line (445)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)

  await setCaretOf(field, referenceOfCorridor())
  await controlClickWordOf(page, field, referenceOfCorridor())

  expect(await caretOf(field)).toBe(declarationOfCorridor())
  expect(await caretLineOf(field)).toBe('define corridor {')

  // a word that is not the name of a definition does not jump: the click leaves the caret on the word of the line
  await setCaretOf(field, referenceOfCorridor())
  await controlClickWordOf(page, field, SOURCE.indexOf('room add'))

  expect(await caretOf(field)).not.toBe(declarationOfCorridor())
  expect(await caretLineOf(field)).toBe('room add 200 $size 200 corridor')
})

test('a hover on a variable shows its value, and a Ctrl+click goes to its line (446)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)
  const use = SOURCE.indexOf('room add 200 $size 200 corridor') + 'room add 200 '.length

  await moveOverWordOf(page, field, use)

  const tooltip = page.locator('.rooms-variable-popup')

  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText('$size = 400')

  await controlClickWordOf(page, field, use)

  // the caret stands on the name of the variable, after the `$` of its declaration
  expect(await caretOf(field)).toBe(SOURCE.indexOf('$size = 400') + 1)
  expect(await caretLineOf(field)).toBe('$size = 400')
})

test('a hover on a word that is not a variable shows no value (446)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)

  await moveOverWordOf(page, field, referenceOfCorridor())

  await expect(page.locator('.rooms-variable-popup')).toHaveCount(0)
})

/**
 * The input of the rename the editor opens on `F2`.
 *
 * @param page The page to read.
 *
 * @returns The input of the new name.
 */
function renameInput(page: Page): Locator {
  return page.locator('#rooms-rename-input')
}

/**
 * Starts the rename of the name the caret stands on, and reads the input of it.
 *
 * @param page The page to rename on.
 * @param field The field of the source.
 * @param offset The offset of the name the caret stands on.
 *
 * @returns The input of the new name.
 */
async function openRenameOf(page: Page, field: Locator, offset: number): Promise<Locator> {
  await setCaretOf(field, offset)
  await page.keyboard.press('F2')

  const input = renameInput(page)

  await expect(input).toBeVisible()

  return input
}

test('F2 renames every place of a variable (447)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)
  const use = SOURCE.indexOf('room add 200 $size 200 corridor') + 'room add 200 '.length

  const input = await openRenameOf(page, field, use)

  await expect(page.locator('.rename-label')).toContainText('Rename $size in 2 places')
  await expect(page.locator('.rename-hint')).toHaveText('Enter to rename, Esc to cancel')
  await expect(page.locator('.rename-popup').getByRole('button', { name: 'Rename', exact: true })).toBeVisible()
  await expect(page.locator('.rename-popup').getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()

  await input.fill('width')
  await page.locator('.rename-popup').getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(renameInput(page)).toHaveCount(0)
  expect(await sourceOf(field)).toBe(SOURCE)

  const reopened = await openRenameOf(page, field, use)

  await reopened.fill('width')
  await page.locator('.rename-popup').getByRole('button', { name: 'Rename', exact: true }).click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(SOURCE.replaceAll('$size', '$width'))

  await expect(renameInput(page)).toHaveCount(0)
})

test('F2 renames the define block and the rooms that name it (447)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)

  const input = await openRenameOf(page, field, referenceOfCorridor())

  await input.fill('hall')
  await input.press('Enter')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(SOURCE.replaceAll('corridor', 'hall'))
})

test('F2 renames both lines of a saved cursor (447)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)
  const save = SOURCE.indexOf('cursor save start') + 'cursor save '.length

  const input = await openRenameOf(page, field, save)

  await input.fill('begin')
  await input.press('Enter')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(SOURCE.replaceAll('start', 'begin'))
})

test('the escape leaves the source alone, and a word that is not a name opens nothing (447)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)
  const input = await openRenameOf(page, field, referenceOfCorridor())

  await input.fill('hall')
  await input.press('Escape')

  await expect(renameInput(page)).toHaveCount(0)
  expect(await sourceOf(field)).toBe(SOURCE)

  // the keyword of the room line is not a name the rename knows
  await setCaretOf(field, SOURCE.indexOf('room add'))
  await page.keyboard.press('F2')

  await expect(renameInput(page)).toHaveCount(0)
})

/**
 * Reads how far the cube of the preview has turned.
 *
 * @param page The page whose preview is read.
 *
 * @returns The angle of the cube, in radians, or `undefined` when no preview is open.
 */
async function turnOfPreview(page: Page): Promise<number | undefined> {
  return await page.locator('.rooms-define-preview').evaluate((element) => {
    return (element as HTMLElement & { __arxPreviewTurn?: () => number }).__arxPreviewTurn?.()
  })
}

test('the icon of a define opens the turning room of the definition (444)', async ({ page }) => {
  await openTheSource(page)

  const icon = page.locator('.rooms-define-preview-icon')

  await expect(icon).toHaveCount(1)

  // the icon stands in the line, after the name of the definition and before the brace, and it is not part of the source
  const box = await icon.boundingBox()

  expect(box).not.toBeNull()

  expect(await sourceOf(sourceField(page))).toBe(SOURCE)

  const halfWidth = (box?.width ?? 0) / 2
  const halfHeight = (box?.height ?? 0) / 2
  const point = { x: (box?.x ?? 0) + halfWidth, y: (box?.y ?? 0) + halfHeight }

  await page.mouse.move(point.x, point.y)

  const panel = page.locator('.rooms-define-preview')

  await expect(panel).toBeVisible()

  // the room has all six sides in the source, and the ceiling is `off`: the cube draws the other five
  await expect(panel).toHaveAttribute('data-faces', '5')
  // the white outline of the edges goes along the corners of the room
  await expect(panel).toHaveAttribute('data-edges', '12')
  await expect(panel).toHaveAttribute('data-textures', /ceiling=off/u)
  await expect(panel).toHaveAttribute('data-textures', /floor=jorge-\[stone\]\.jpg/u)

  // the room turns, so the author reads every side of it
  const turn = await turnOfPreview(page)

  await expect
    .poll(async () => {
      return await turnOfPreview(page)
    })
    .not.toBe(turn)

  // the pointer away closes the preview
  await page.mouse.move(10, 10)

  await expect(panel).toHaveCount(0)
})

test('the control key underlines the name it would jump from (445)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)
  const box = await boxOfWordOf(field, referenceOfCorridor())

  await setCaretOf(field, referenceOfCorridor())
  await page.mouse.move(box.x, box.y)

  const underlined = page.locator('.rooms-jump-target')

  // without the key the word is plain text
  await expect(underlined).toHaveCount(0)

  await page.keyboard.down('Control')
  await expect(underlined).toHaveCount(1)
  expect(
    await underlined.first().evaluate((element) => {
      return element.textContent
    }),
  ).toBe('corridor')
  expect(
    await underlined.first().evaluate((element) => {
      return getComputedStyle(element).textDecorationLine
    }),
  ).toContain('underline')

  // the word under the pointer only: the other room line keeps its plain text
  await expect(page.locator('.rooms-jump-target')).toHaveCount(1)

  await page.keyboard.up('Control')
  await expect(underlined).toHaveCount(0)
})

test('the name of the caret highlights every place of it (447)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)
  const occurrences = page.locator('.rooms-occurrence')

  // the variable of the source stands twice: its declaration and the room that uses it
  await setCaretOf(field, SOURCE.indexOf('$size = 400') + 1)

  await expect(occurrences).toHaveCount(2)
  await expect(page.locator('.rooms-occurrence-current')).toHaveCount(1)
  await expect(occurrences.first()).toHaveText('$size')

  // the definition stands twice too: the `define` line and the room that names it
  await setCaretOf(field, referenceOfCorridor())

  await expect(occurrences).toHaveCount(2)

  // the saved cursor stands on both of its lines
  await setCaretOf(field, SOURCE.indexOf('cursor save start') + 'cursor save '.length)

  await expect(occurrences).toHaveCount(2)

  // a word that is not a name has no place to show
  await setCaretOf(field, SOURCE.indexOf('room add'))

  await expect(occurrences).toHaveCount(0)
})

test('a name that stands once is marked from the caret (447)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)
  const occurrences = page.locator('.rooms-occurrence')
  const singleSource = `$once = 1
define single_room {
  floor custom jorge-[stone].jpg
}
cursor save once
`

  await setSourceOf(field, singleSource)

  await setCaretOf(field, singleSource.indexOf('$once') + 2)
  await expect(occurrences).toHaveCount(1)
  await expect(page.locator('.rooms-occurrence-current')).toHaveCount(1)

  await setCaretOf(field, singleSource.indexOf('single_room') + 3)
  await expect(occurrences).toHaveCount(1)

  await setCaretOf(field, singleSource.indexOf('cursor save once') + 'cursor save '.length + 1)
  await expect(occurrences).toHaveCount(1)
})

test('the input of the rename stands inside its panel (447)', async ({ page }) => {
  await openTheSource(page)

  const field = sourceField(page)

  await openRenameOf(page, field, referenceOfCorridor())

  const input = await renameInput(page).boundingBox()
  const panel = await page.locator('.rename-popup').boundingBox()

  expect(input).not.toBeNull()
  expect(panel).not.toBeNull()

  const inputRight = (input?.x ?? 0) + (input?.width ?? 0)
  const panelRight = (panel?.x ?? 0) + (panel?.width ?? 0)

  expect(input?.x ?? 0).toBeGreaterThanOrEqual((panel?.x ?? 0) - 0.5)
  expect(inputRight).toBeLessThanOrEqual(panelRight + 0.5)
})
