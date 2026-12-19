import type { Locator, Page } from '@playwright/test'
import { sourceFieldOf, waitForRoomsEditor } from './editor.ts'

/**
 * The source of a smaller plane: a square of five by five squares of the editor.
 */
export const SMALL_SOURCE = `define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 500 500 500 plane
`

/**
 * The source of two rooms, one next to the other.
 */
export const TWO_ROOM_SOURCE = `define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 300 400 300 plane
room add 300 400 300 plane x++
`

/**
 * The `.rooms` source the test types.
 */
export const SOURCE = `define room {
  floor arx aliciaroom_mur02.jpg
}

room add 500 350 500 room
with light
`

/**
 * Reads the numbers of the lines the gutter of the `.rooms` editor shows.
 *
 * @param panel The widget of the source.
 *
 * @returns The numbers of the rows the field draws, in the order of the lines.
 */
export async function visibleNumbersOf(panel: Locator): Promise<string[]> {
  return await panel.evaluate((node) => {
    return [...node.querySelectorAll(':scope .cm-lineNumbers .cm-gutterElement')]
      .filter((element) => {
        return globalThis.getComputedStyle(element).visibility !== 'hidden'
      })
      .map((element) => {
        return (element.textContent ?? '').trim()
      })
  })
}

/**
 * The source of many rooms, one beside the other.
 *
 * @remarks
 * A rebuild of a source of this size runs long enough for the author to type while it runs: the field, the history and
 * the level are written while the rebuild of the level is still on its way (2026-12-08, the owner: the caret jumped to
 * the end of a large `.rooms` source).
 *
 * @param count How many rooms the source has.
 *
 * @returns The source, with a room for every count.
 */
export function manyRoomsSourceOf(count: number): string {
  const source = [
    'define room {\n  floor custom jorge-[stone].jpg\n  wall custom jorge-[stone].jpg\n  ceiling custom jorge-[stone].jpg\n}\n\n',
  ]

  for (let at = 0; at < count; at = at + 1) {
    source.push('room add 500 300 500 room x++\n')
  }

  return source.join('')
}

/**
 * The field of the source on the dock.
 *
 * @param page The page to read.
 *
 * @returns The locator of the text field.
 */
export function sourceField(page: Page): Locator {
  return sourceFieldOf(page)
}

/**
 * Reads the name of the preset the header shows.
 *
 * @param page The page to read.
 *
 * @returns The label of the preset button.
 */
export async function presetName(page: Page): Promise<string> {
  return (await page.locator('header button[aria-label="Presets"] .name').textContent()) ?? ''
}

/**
 * Waits until the level is in the store.
 *
 * @remarks
 * The field of the source switches on with the level: the draft of a level is keyed by its fingerprint, so an editor
 * that can take a text is one that has a level. The cover of the level is not waited for here: the widget is on the dock
 * from the first frame, and the tests of the source do not read the scene.
 *
 * @param page The page to wait in.
 */
export async function waitForLevelInStore(page: Page): Promise<void> {
  await waitForRoomsEditor(page)
}
