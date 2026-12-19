import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { FLAT_ROOMS_SOURCE } from '../../src/editor/modules/level/blankLevel.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  caretOf,
  editorUrl,
  editorUrlForLevel,
  renameKinds,
  seedLayout,
  setCaretOf,
  setSourceOf,
  sourceFieldOf,
  sourceOf,
  statOf,
  waitForLayoutSettled,
  waitForRoomsEditor,
  waitForLevel,
} from './support/editor.ts'

/**
 * The source of a smaller plane: a square of five by five squares of the editor.
 */
const SMALL_SOURCE = `define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 500 500 500 plane
`

/**
 * The source of two rooms, one next to the other.
 */
const TWO_ROOM_SOURCE = `define plane {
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
const SOURCE = `define room {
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
async function visibleNumbersOf(panel: Locator): Promise<string[]> {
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
function manyRoomsSourceOf(count: number): string {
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
function sourceField(page: Page): Locator {
  return sourceFieldOf(page)
}

/**
 * Reads the name of the preset the header shows.
 *
 * @param page The page to read.
 *
 * @returns The label of the preset button.
 */
async function presetName(page: Page): Promise<string> {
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
async function waitForLevelInStore(page: Page): Promise<void> {
  await waitForRoomsEditor(page)
}

test.setTimeout(120_000)

test('F7 puts the .rooms editor on the dock with the walkable view and the history', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto(editorUrl())

  await page.keyboard.press('F7')

  await expect
    .poll(async () => {
      return await presetName(page)
    })
    .toBe('.rooms Editor')

  // the three widgets of the layout: the source, the walkable view and the two steps of the history
  await expect(sourceField(page)).toBeVisible()
  await expect(page.locator('[data-widget-kind="3d-view"]')).toBeVisible()
  await expect(page.locator('[data-widget-kind="undo-redo"]')).toBeVisible()
  await expect(page.locator('.lm-DockPanel-widget')).toHaveCount(3)

  // the field fills the widget: a content-box field with a width of a hundred percent stood out of it by its two
  // paddings, and the widget scrolled sideways (2026-12-05, the owner)
  const boxes = await page.locator('[data-widget-kind="rooms-editor"] .VueWidget-content').evaluate((node) => {
    return {
      clientWidth: node.clientWidth,
      scrollWidth: node.scrollWidth,
      clientHeight: node.clientHeight,
      scrollHeight: node.scrollHeight,
    }
  })

  expect(boxes.scrollWidth).toBe(boxes.clientWidth)
  expect(boxes.scrollHeight).toBe(boxes.clientHeight)

  await waitForLevelInStore(page)
})

test('the flat plane opens with the source the editor built it from', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')
  await waitForRoomsEditor(page)

  // a blank level is the editor's own source: the field shows the definition the place came from, not an empty page
  await expect
    .poll(async () => {
      return await sourceOf(sourceField(page))
    })
    .toBe(FLAT_ROOMS_SOURCE)
  await expect(page.locator('[data-widget-kind="rooms-editor"] footer')).toHaveText(
    `${FLAT_ROOMS_SOURCE.split('\n').length} lines, ${FLAT_ROOMS_SOURCE.length} characters`,
  )
})

test('the field shows the whitespace, and Tab indents the selected lines', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const marks = page.locator('[data-widget-kind="rooms-editor"] .cm-highlightSpace')

  // the marks stand under the source: a dot for every space, and the words left blank (the code mirror marks the runs
  // of the whitespace, and the dots come from the CSS of the field)
  await expect
    .poll(async () => {
      return await marks.count()
    })
    .toBeGreaterThan(0)

  // the toggle of the footer takes the marks off, and puts them back
  await page.getByRole('button', { name: 'Show whitespace' }).click()

  await expect(marks).toHaveCount(0)

  await page.getByRole('button', { name: 'Show whitespace' }).click()

  await expect
    .poll(async () => {
      return await marks.count()
    })
    .toBeGreaterThan(0)

  // a selection of two lines: a Tab indents them, a Shift+Tab takes the indentation back
  await setSourceOf(field, 'room add 100 100 100 plane\nwith light\n')
  await field.focus()
  await page.keyboard.press('Control+A')

  await page.keyboard.press('Tab')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('  room add 100 100 100 plane\n  with light\n')

  await page.keyboard.press('Shift+Tab')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('room add 100 100 100 plane\nwith light\n')
})

test('the field numbers its lines, and the numbers scroll with the text', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  // the numbers of the lines the field shows: the spacer of the code mirror is hidden, and the numbers are the rows
  async function rowsOf(): Promise<{ numbers: string[]; numberTops: number[]; lineTops: number[]; scrollTop: number }> {
    return await page.evaluate(() => {
      const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
      const scroller = widget?.querySelector<HTMLElement>('.cm-scroller')

      const numbers = [...(widget?.querySelectorAll(':scope .cm-lineNumbers .cm-gutterElement') ?? [])].filter(
        (element) => {
          return globalThis.getComputedStyle(element).visibility !== 'hidden'
        },
      )
      const lines = [...(widget?.querySelectorAll(':scope .cm-content .cm-line') ?? [])]

      return {
        numbers: numbers.map((element) => {
          return (element.textContent ?? '').trim()
        }),
        numberTops: numbers.map((element) => {
          return element.getBoundingClientRect().top
        }),
        lineTops: lines.map((element) => {
          return element.getBoundingClientRect().top
        }),
        scrollTop: scroller?.scrollTop ?? 0,
      }
    })
  }

  // the flat source has nine lines, and the gutter numbers every one of them
  const flatRows = await rowsOf()

  expect(flatRows.scrollTop).toBe(0)
  expect(flatRows.numbers).toStrictEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9'])

  // a long draft: the field scrolls, and the numbers move with its rows
  await setSourceOf(
    field,
    Array.from({ length: 60 }, (_value, index) => {
      return `# line ${String(index + 1)}`
    }).join('\n'),
  )

  await expect
    .poll(async () => {
      const rows = await rowsOf()

      return rows.numbers.length
    })
    .toBeGreaterThan(0)

  const beforeScroll = await rowsOf()

  expect(beforeScroll.scrollTop).toBe(0)

  const scroller = page.locator('[data-widget-kind="rooms-editor"] .cm-scroller')

  await scroller.evaluate((element) => {
    element.scrollTop = 200
  })

  // the numbers stand on the row of their line, and the scroll moves the two together: the top of the first number
  // goes up by the scroll, and the numbers stay on the rows of their lines
  await expect
    .poll(async () => {
      const rows = await rowsOf()

      if (rows.scrollTop === 0 || rows.numbers.length !== rows.lineTops.length) {
        return false
      }

      return rows.numberTops.every((top, index) => {
        return Math.abs(top - (rows.lineTops[index] ?? Number.NaN)) <= 1
      })
    })
    .toBe(true)

  const afterScroll = await rowsOf()
  const moved = (beforeScroll.numberTops[0] ?? 0) - (afterScroll.numberTops[0] ?? 0)

  expect(Math.abs(moved - afterScroll.scrollTop)).toBeLessThanOrEqual(1)
})

test('the field colours the source under its text', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  // the colours are the marks of the pieces of the source: the text of the rows is the source itself, piece by piece
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(FLAT_ROOMS_SOURCE)

  const rendered = await page.evaluate(() => {
    const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')

    return [...(widget?.querySelectorAll(':scope .cm-content .cm-line') ?? [])]
      .map((line) => {
        return line.textContent
      })
      .join('\n')
  })

  expect(rendered).toBe(FLAT_ROOMS_SOURCE)

  await expect(field.locator('.segment-keyword').first()).toHaveText('define')
  await expect(field.locator('.segment-source').first()).toHaveText('off')
  await expect(field.locator('.segment-texture').first()).toHaveText('jorge-[stone].jpg')

  // the numbers and the rows of the text stand on one line: the padding of the field is the same on both (2026-12-06,
  // the owner: the colours moved off the caret by half a line)
  const tops = await page.evaluate(() => {
    const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
    const numbers = [...(widget?.querySelectorAll(':scope .cm-lineNumbers .cm-gutterElement') ?? [])]
    const number = numbers.find((element) => {
      return globalThis.getComputedStyle(element).visibility !== 'hidden'
    })
    const line = widget?.querySelector(':scope .cm-content .cm-line')

    return {
      number: number?.getBoundingClientRect().top ?? Number.NaN,
      line: line?.getBoundingClientRect().top ?? Number.NaN,
    }
  })

  expect(Math.abs(tops.number - tops.line)).toBeLessThanOrEqual(1)

  // a long draft: every line is a comment, and the colours follow the scroll of the field, the way the numbers do
  await setSourceOf(
    field,
    Array.from({ length: 60 }, (_value, index) => {
      return `# line ${String(index + 1)}`
    }).join('\n'),
  )

  async function colouredRowsOf(): Promise<{ coloured: number; lines: number; scrollTop: number }> {
    return await page.evaluate(() => {
      const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
      const scroller = widget?.querySelector<HTMLElement>('.cm-scroller')
      const lines = [...(widget?.querySelectorAll(':scope .cm-content .cm-line') ?? [])]

      return {
        coloured: lines.filter((line) => {
          return line.querySelector('.segment-comment') !== null
        }).length,
        lines: lines.length,
        scrollTop: scroller?.scrollTop ?? 0,
      }
    })
  }

  // every row of the draft carries its colour: a comment is a piece of the line, and the word of it is a comment too
  await expect
    .poll(async () => {
      const rows = await colouredRowsOf()

      return rows.lines > 0 && rows.coloured === rows.lines
    })
    .toBe(true)

  const scroller = page.locator('[data-widget-kind="rooms-editor"] .cm-scroller')

  await scroller.evaluate((element) => {
    element.scrollTop = 200
  })

  await expect
    .poll(async () => {
      const rows = await colouredRowsOf()

      return rows.scrollTop > 0 && rows.lines > 0 && rows.coloured === rows.lines
    })
    .toBe(true)
})

test('the level follows the text of the .rooms editor, without a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  // the numbers of the level and the source on one dock: the statistics take the place of the polygon inspector
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  const faces = await waitForLevel(page)

  expect(faces).toBe(121)

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  // the plane of the source replaces the geometry of the level after the quiet window of the typing
  await setSourceOf(field, SMALL_SOURCE)

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 10_000 },
    )
    .toBe(25)

  // the lights of the source come with the geometry: the smaller plane has no light, and the same source with one has it
  await expect
    .poll(async () => {
      return await statOf(page, 'Lights')
    })
    .toBe(0)

  await setSourceOf(field, `${SMALL_SOURCE}with light\n`)

  await expect
    .poll(async () => {
      return await statOf(page, 'Lights')
    })
    .toBe(1)

  // the pragma of the source sets the tile size: the same plane with its light is ten by ten squares of fifty
  await setSourceOf(field, `pragma tile-size 50\n${SMALL_SOURCE}with light\n`)

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 10_000 },
    )
    .toBe(100)

  // a source with a problem builds its valid parts: this one has none, so the level is empty
  await setSourceOf(field, 'room add oops\n')

  await expect(page.locator('[data-widget-kind="rooms-editor"] footer')).toContainText('1 error')
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(0)
  expect(await statOf(page, 'Lights')).toBe(0)
})

test('bakes the palette of the union of two overlapping rooms without a hole', async ({ page }) => {
  const errors: string[] = []

  page.on('pageerror', (error) => {
    errors.push(error.message)
  })

  await page.setViewportSize({ width: 1631, height: 900 })
  // the realistic profile reads the palette the rebuild bakes: a corner without a color used to leave an undefined
  // entry, and the paint of the level crashed on it (2026-12-07)
  await page.addInitScript(() => {
    localStorage.setItem('lightingProfile', '"Realistic"')
  })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await waitForRoomsEditor(page)
  await setSourceOf(
    field,
    `pragma tile-size 50

room add 500 400 700 default
with light 70%

cursor move -50 0 0

room add 300 300 500 default x++
with light
`,
  )

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 10_000 },
    )
    .toBe(824)

  // the bake of the palette is a promise after the rebuild: give it a moment, and then the page has to be clean
  await page.waitForTimeout(1500)

  expect(errors).toStrictEqual([])
})

test('builds a room remove from the text, with the cut in the level', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await waitForRoomsEditor(page)
  await setSourceOf(
    field,
    `pragma tile-size 50

define column {
  wall custom jorge-[stone].jpg
}

room add 700 300 700 default
with light
cursor move 100 0 0
room remove 100 300 100 column y-
with light
`,
  )

  // the cut is a CSG subtraction: the faces of the room, the four walls of the cut and the two lights
  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 10_000 },
    )
    .toBe(768)

  await expect
    .poll(async () => {
      return await statOf(page, 'Lights')
    })
    .toBe(2)

  await expect(page.locator('[data-widget-kind="rooms-editor"] footer')).not.toContainText('error')
})

test('cuts the box of a room remove through every room it passes', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await waitForRoomsEditor(page)
  // a narrow room between two wider ones, and a cut placed against the narrow one: the box goes through all three, so
  // the plug it leaves is a hundred units long, and not the thirty of the narrow room (2026-12-08, the owner)
  await setSourceOf(
    field,
    `room add 1000 400 700 default
with light 70%

cursor move 0 -10 0
room add 30 280 470 default x++
cursor save k

cursor move 0 10 0
room add 290 300 500 default x++
with light

cursor restore k
cursor move 0 -100 0
room remove 100 100 100 default
`,
  )

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 10_000 },
    )
    .toBe(496)

  await expect
    .poll(async () => {
      return await statOf(page, 'Lights')
    })
    .toBe(2)

  await expect(page.locator('[data-widget-kind="rooms-editor"] footer')).not.toContainText('error')
})

test('keeps the text and the caret of a line the author types while the rebuild runs', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await waitForRoomsEditor(page)
  await setSourceOf(field, manyRoomsSourceOf(120))

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(1000)

  // the caret at the end of the first room, where a typed modifier goes
  const source = await sourceOf(field)
  const firstRoom = source.indexOf('room add 500 300 500 room')
  const endOfRoom = source.indexOf('\n', firstRoom)

  await setCaretOf(field, endOfRoom)

  // the first keystroke starts the wait of the rebuild, and the rest of the line is typed while it runs
  await page.keyboard.type(' ', { delay: 50 })
  await page.waitForTimeout(600)
  await page.keyboard.type('x--', { delay: 120 })
  await page.waitForTimeout(4000)

  // the rebuild of the source of the moment before does not write itself back into the field: the typed modifier is
  // there, and the caret is after it
  await expect
    .poll(async () => {
      const typedSource = await sourceOf(field)

      return typedSource.includes('room add 500 300 500 room x++ x--')
    })
    .toBe(true)

  const typed = await sourceOf(field)
  const at = typed.indexOf('room add 500 300 500 room x++ x--')

  expect(await caretOf(field)).toBe(at + 'room add 500 300 500 room x++ x--'.length)
})

test('moves the lines of the caret, and toggles the comment of the lines', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await waitForRoomsEditor(page)
  await setSourceOf(field, 'room add 100 100 100 default\nroom add 200 100 100 default\n')
  await field.click()
  await page.keyboard.press('Control+Home')

  // `Alt` and the arrow down takes the first line under the second one, and the caret goes with it
  await page.keyboard.press('Alt+ArrowDown')
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('room add 200 100 100 default\nroom add 100 100 100 default\n')

  // `Ctrl` and the slash of the layout comments the line of the caret, and the same chord takes it off
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+/')
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('# room add 200 100 100 default\nroom add 100 100 100 default\n')

  await page.keyboard.press('Control+/')
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('room add 200 100 100 default\nroom add 100 100 100 default\n')
})

test('marks the level element of the line of the caret, with the switch of the eye', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)
  const widget = page.locator('[data-widget-kind="rooms-editor"] .RoomsEditorWidget')
  const toggle = page.locator('[data-widget-kind="rooms-editor"] button[aria-label="Visualize script at cursor"]')

  await waitForRoomsEditor(page)
  await setSourceOf(field, 'room add 100 100 100 default\nroom add 200 100 100 default\n')

  // the switch of the mark is off by default, and nothing is marked while it is
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await field.click()
  await page.keyboard.press('Control+Home')
  await expect(widget).toHaveAttribute('data-preview-faces', '0')

  // the eye marks the six sides of the box of the first line
  await toggle.click()
  await expect(widget).toHaveAttribute('data-preview-faces', '6')

  // the second line is a wider box: four faces of two squares and two of one
  await field.click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('ArrowDown')
  await expect(widget).toHaveAttribute('data-preview-faces', '10')

  // and the switch takes the mark off
  await toggle.click()
  await expect(widget).toHaveAttribute('data-preview-faces', '0')
})

test('the .rooms source is a step of the global history, and the level follows the undo', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  const faces = await waitForLevel(page)

  expect(faces).toBe(121)

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  // the level has no source step yet
  await expect(undo).toBeDisabled()

  const sourceB =
    'define plane {\n  ceiling off\n  wall off\n  floor custom jorge-[stone].jpg\n}\n\nroom add 300 300 300 plane\n'

  await setSourceOf(field, SMALL_SOURCE)

  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  await setSourceOf(field, sourceB)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(9)

  // the undo of the source puts the source and the level of it back
  await undo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(SMALL_SOURCE)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  await undo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(FLAT_ROOMS_SOURCE)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(121)

  await redo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(SMALL_SOURCE)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  await redo.click()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(sourceB)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(9)
})

test('every room of the source is a room of its own in the room inspector', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  // the room inspector and the source on one dock: the rooms take the place of the group inspector
  await seedLayout(
    page,
    renameKinds(testLayout, {
      [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor,
      [WIDGET_KINDS.groupInspector]: WIDGET_KINDS.roomInspector,
    }),
  )
  await page.goto('/?map=blank-flat')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  // two rooms of the source: the rebuild puts them into room 1 and room 2, not into one room
  await setSourceOf(field, TWO_ROOM_SOURCE)

  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')

  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('room 1')
  await expect(rows.nth(0)).toContainText('9 faces')
  await expect(rows.nth(1)).toContainText('room 2')
  await expect(rows.nth(1)).toContainText('9 faces')

  // the picked room reveals the line of its source: the caret goes to the second room add (the eighth line), the field
  // keeps its own selection to the line, and the keyboard stays out of the editor (a locked pointer of the 3D view
  // keeps the keys of the scene)
  await rows.nth(1).click()

  const revealed = await page.evaluate(() => {
    const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
    const content = widget?.querySelector<
      HTMLElement & {
        __arxEditorView?: {
          state: {
            doc: { lineAt: (pos: number) => { number: number } }
            selection: { main: { head: number } }
          }
        }
      }
    >('.cm-content')
    const editor = content?.__arxEditorView
    const line = widget?.querySelector(':scope .cm-content .cm-activeLine')

    if (editor === undefined) {
      return undefined
    }

    return {
      line: editor.state.doc.lineAt(editor.state.selection.main.head).number,
      text: (line?.textContent ?? '').trim(),
      activeElement: globalThis.document.activeElement === content,
    }
  })

  expect(revealed).toBeDefined()
  expect(revealed?.line).toBe(8)
  expect(revealed?.text).toBe('room add 300 400 300 plane x++')
  expect(revealed?.activeElement).toBe(false)
})

test('the shared wall of two rooms is taken out of the level', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(
    page,
    renameKinds(testLayout, {
      [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor,
      [WIDGET_KINDS.groupInspector]: WIDGET_KINDS.roomInspector,
    }),
  )
  await page.goto('/?map=blank-flat')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  // two rooms of a box: the shared wall goes, and the rooms open into each other
  await setSourceOf(
    field,
    `pragma tile-size 50

define box {
  floor custom jorge-[stone].jpg
  wall custom jorge-[stone].jpg
  ceiling custom jorge-[stone].jpg
}

room add 300 400 300 box
room add 300 400 300 box x++
`,
  )

  // the two rooms have 264 faces each, and the two sides of the shared wall are out: 528 - 96
  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 10_000 },
    )
    .toBe(432)

  // the shared face is the opening of the two rooms: one portal joins them
  await expect
    .poll(async () => {
      return await statOf(page, 'Portals')
    })
    .toBe(1)

  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')

  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('216 faces')
  await expect(rows.nth(1)).toContainText('216 faces')
})

test('opens the editor with the mark of the line of the caret already on', async ({ page }) => {
  const errors: string[] = []

  page.on('pageerror', (error) => {
    errors.push(error.message)
  })

  await page.setViewportSize({ width: 1631, height: 900 })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  // the switch of the mark is a preference of the browser: an author who left it on opens the editor with it on, and
  // the level of the view is attached with the switch already on (2026-12-08: the empty geometry of the mark threw)
  await page.addInitScript(() => {
    localStorage.setItem('roomsScriptPreview', 'true')
  })
  await page.goto('/?map=blank-flat')

  const faces = await waitForLevel(page)

  expect(faces).toBe(121)

  const field = sourceField(page)

  await waitForRoomsEditor(page)
  await setSourceOf(field, TWO_ROOM_SOURCE)
  await field.click()
  await page.keyboard.press('Control+Home')
  await page.waitForTimeout(1500)

  // the mark of the line of the caret is on, and the editor of the level did not break on it
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(18)
  expect(errors).toStrictEqual([])
})

test('builds the level of the .rooms draft in a layout without the rooms editor', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await waitForRoomsEditor(page)
  await setSourceOf(field, SMALL_SOURCE)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)
  // the draft of the level is written after the quiet window of the writer
  await page.waitForTimeout(1500)

  // the rooms layout has the statistics and no rooms editor: the level of the draft comes back without the widget
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: /^Rooms/ }).click()
  await page.waitForTimeout(500)
  await page.reload()
  await waitForLevel(page)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)
})

test('a newline at the end of the source is not a rebuild of the level', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(
    page,
    renameKinds(testLayout, {
      [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor,
      [WIDGET_KINDS.groupInspector]: WIDGET_KINDS.roomInspector,
    }),
  )
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)
  const source = `pragma tile-size 50

define box {
  floor custom jorge-[stone].jpg
  wall custom jorge-[stone].jpg
  ceiling custom jorge-[stone].jpg
}

room add 300 400 300 box
room add 300 400 300 box x++
`

  await waitForRoomsEditor(page)
  await setSourceOf(field, source)

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 10_000 },
    )
    .toBeGreaterThan(100)

  // the rebuild of the fill is over (the statistics say the faces before the bake of the palette does), so the pick made
  // now stays until the next rebuild
  await page.waitForTimeout(2000)

  // a room of the inspector is picked: the selection of its faces is what a rebuild of the level drops
  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')

  await rows.nth(0).click()
  await expect(rows.nth(0)).toHaveClass(/is-selected/u)

  // a press of Enter at the end of the source: another line of the text, and the same level. The focus goes to the field
  // without a click, because a click of the page drops the selection (2026-12-08)
  await field.focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(`${source}\n`)

  // the wait of the rebuild passes: a rebuild would clear the selection and the pick of the room
  await page.waitForTimeout(2000)
  await expect(rows.nth(0)).toHaveClass(/is-selected/u)
})

test('the draft of the level is applied after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(
    page,
    renameKinds(testLayout, {
      [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor,
      [WIDGET_KINDS.groupInspector]: WIDGET_KINDS.roomInspector,
    }),
  )
  await page.goto('/?map=blank-flat')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(field, TWO_ROOM_SOURCE)

  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')

  await expect(rows).toHaveCount(2)

  // the reload keeps the draft (the field is its own storage), and the level is rebuilt from it: the two rooms of the
  // source are on the screen, and not the one room of the files
  await page.reload()

  await waitForRoomsEditor(page)
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('room 1')
  await expect(rows.nth(1)).toContainText('room 2')
})

test('the source of the .rooms editor keeps the text through a layout switch and a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  // the blank level has a source of its own: its source is the text of the editor, and the draft of it travels with the
  // layout and the reload (a level of the files has no source yet, and its field does not take a text: the guard of the
  // 454)
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')
  await waitForLevelInStore(page)

  await setSourceOf(sourceField(page), SOURCE)
  await expect
    .poll(async () => {
      return await sourceOf(sourceField(page))
    })
    .toBe(SOURCE)

  // the numbers under the field follow the text: the five line ends make six lines
  await expect(page.locator('[data-widget-kind="rooms-editor"] footer')).toHaveText(
    `${SOURCE.split('\n').length} lines, ${SOURCE.length} characters`,
  )

  // a text field keeps the function keys of the browser (2026-12-08, the owner: the `F3` find in the editor), so the
  // layout switches after the field lets the focus go: the text follows it (the flush of the widget writes the text
  // before it goes)
  await sourceField(page).evaluate((element) => {
    ;(element as HTMLTextAreaElement).blur()
  })
  await page.keyboard.press('F2')
  await expect
    .poll(async () => {
      return await presetName(page)
    })
    .toBe('Editor')
  await expect(page.locator('[data-widget-kind="rooms-editor"]')).toHaveCount(0)

  await page.keyboard.press('F7')
  await expect
    .poll(async () => {
      return await sourceOf(sourceField(page))
    })
    .toBe(SOURCE)

  // the draft is in the storage, keyed by the level: a reload brings the same layout and the same text
  await page.reload()
  await expect(sourceField(page)).toBeVisible()
  await waitForLevelInStore(page)
  await expect
    .poll(async () => {
      return await sourceOf(sourceField(page))
    })
    .toBe(SOURCE)
})

test('the editor underlines the word of a diagnostic, and the gutter marks its line', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  // a command the parser does not know yet (the cursor of the basketball course, TODO 400): the word goes under the
  // wave of the diagnosis, the footer says the message, and the gutter marks the line
  await setSourceOf(field, 'curse save bbcourse\n')

  const dialog = page.locator('[data-widget-kind="rooms-editor"]')

  await expect(dialog.locator('footer')).toContainText('1 error')

  const error = dialog.locator('.segment-error')

  await expect(error).toHaveText('curse')

  // the lane of the gutter marks the line of the problem: the number of the line gets the class, and its dot is drawn in
  // the lane the numbers keep at their left
  const marked = dialog.locator('.cm-lineNumbers .cm-gutterElement.diagnostic-line')

  await expect(marked).toHaveCount(1)
  await expect
    .poll(async () => {
      return await marked.evaluate((element) => {
        return globalThis.getComputedStyle(element, '::before').backgroundColor
      })
    })
    .toBe('rgb(255, 0, 0)')

  // the wave under the word is the exact red of the dots (2026-12-07, the owner)
  await expect
    .poll(async () => {
      return await error.evaluate((element) => {
        return globalThis.getComputedStyle(element).textDecorationColor
      })
    })
    .toBe('rgb(255, 0, 0)')

  // the dot stands on the middle of the row of its line, and in the lane before the numbers, not over them
  // (2026-12-06, the owner: the dots were on the numbers and a pixel above the middle)
  const geometry = await page.evaluate(() => {
    const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
    const word = widget?.querySelector('.segment-error')
    const element = widget?.querySelector(':scope .cm-lineNumbers .cm-gutterElement.diagnostic-line')

    if (word === null || word === undefined || element === null || element === undefined) {
      return undefined
    }

    const lineBox = word.closest('.cm-line')?.getBoundingClientRect()
    const elementBox = element.getBoundingClientRect()
    const dot = globalThis.getComputedStyle(element, '::before')
    const halfRow = (lineBox?.height ?? 0) / 2
    const halfDot = elementBox.height / 2

    return {
      rowMiddle: (lineBox?.top ?? Number.NaN) + halfRow,
      dotMiddle: elementBox.top + halfDot,
      laneLeft: Number.parseFloat(dot.left),
      laneWidth: Number.parseFloat(dot.width),
      paddingLeft: Number.parseFloat(globalThis.getComputedStyle(element).paddingLeft),
    }
  })

  expect(geometry).toBeDefined()
  expect(Math.abs((geometry?.rowMiddle ?? 0) - (geometry?.dotMiddle ?? 10_000))).toBeLessThanOrEqual(1.5)
  expect(geometry?.laneLeft).toBe(10)
  expect(geometry?.laneWidth).toBe(4)
  expect(geometry?.paddingLeft).toBe(22)

  // a source without a problem puts the marks away
  await setSourceOf(field, FLAT_ROOMS_SOURCE)

  await expect(error).toHaveCount(0)
  await expect(marked).toHaveCount(0)
})

test('the footer opens the list of the problems of the source', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(field, 'curse save bbcourse\n')

  const footer = page.locator('[data-widget-kind="rooms-editor"] .CodeEditorFooter')

  await expect(footer).toContainText('1 error')

  const toggle = footer.locator('.toggle')

  await expect(toggle).toHaveAttribute('aria-expanded', 'false')

  await toggle.click()

  await expect(toggle).toHaveAttribute('aria-expanded', 'true')

  const problem = footer.locator('.problem-list li')

  await expect(problem).toHaveCount(1)
  await expect(problem.first()).toContainText('1:1')
  await expect(problem.first()).toContainText('not known')

  // the footer lists the place and the message of every problem, and the copy stands beside the count
  await expect(footer.locator('.copy')).toBeVisible()
})

test('a problem of the footer puts the caret on its place, and the list is a zebra', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const source = 'define room {\n  wall arx ALICIAROOM_MUR01 fit-xy\n  wall arx ALICIAROOM_MUR01 barmi\n}\n'

  await setSourceOf(field, source)

  const footer = page.locator('[data-widget-kind="rooms-editor"] .CodeEditorFooter')

  await expect(footer).toContainText('2 errors')

  await footer.locator('.toggle').click()

  const rows = footer.locator('.problem-list li')

  await expect(rows).toHaveCount(2)

  // the message of a row is one line: the whole text is in the popup of the row (2026-12-07, the owner)
  const message = rows.first().locator('.message')

  await expect(message).toHaveCSS('white-space', 'nowrap')
  await expect(message).toHaveCSS('text-overflow', 'ellipsis')

  // the rows alternate: the eye follows a message across the two columns of the list
  const backgrounds = await rows.evaluateAll((elements) => {
    return elements.map((element) => {
      return globalThis.getComputedStyle(element).backgroundColor
    })
  })

  expect(backgrounds[0]).not.toBe(backgrounds[1])

  // the second problem is on line 3, column 29: the click focuses the field and puts the caret on the word
  await rows.nth(1).click()

  await expect(field).toBeFocused()

  const lines = source.split('\n')
  const expected =
    lines.slice(0, 2).reduce((total, line) => {
      return total + line.length + 1
    }, 0) + 28

  expect(await caretOf(field)).toBe(expected)
})

test('a misspelled modifier is underlined at the word of it', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(field, 'define room {\n  wall arx ALICIAROOM_MUR01 fit-xy\n}\n')

  const widget = page.locator('[data-widget-kind="rooms-editor"]')

  // the typo is the word of the problem, not the `arx` of the face (2026-12-07, the owner: the error of the
  // screenshot pointed at the source word)
  await expect(widget.locator('.segment-error')).toHaveText('fit-xy')

  const footer = widget.locator('.CodeEditorFooter')

  await expect(footer).toContainText('1 error')

  await footer.locator('.toggle').click()

  await expect(footer.locator('.problem-list li').first()).toContainText('2:29')
  await expect(footer.locator('.problem-list li').first()).toContainText('word "fit-xy" is not a modifier')
})

test('a block whose opening brace is missing is built from its valid parts', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  // the numbers of the level and the source on one dock: the statistics read the built level
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  const faces = await waitForLevel(page)

  expect(faces).toBe(121)

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const source =
    'define door\n  floor arx jorge-[stone].jpg\n  wall arx jorge-[stone].jpg\n  ceiling arx jorge-[stone].jpg\n}\n\nroom add 500 300 500 door\n'

  await setSourceOf(field, source)

  const widget = page.locator('[data-widget-kind="rooms-editor"]')

  const footer = widget.locator('.CodeEditorFooter')

  await expect(footer).toContainText('1 error')
  await expect(footer.locator('.partial')).toHaveText('partial')

  // the missing brace is the one problem, and the block is built from the faces that follow it
  await expect(widget.locator('.segment-error')).toHaveText('door')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(110)
})

test('the popup of a problem keeps the text selectable, and its action jumps to the problem', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const source = 'define room {\n  wall arx ALICIAROOM_MUR01 fit-xy\n  wall arx ALICIAROOM_MUR01 barmi\n}\n'

  await setSourceOf(field, source)

  const footer = page.locator('[data-widget-kind="rooms-editor"] .CodeEditorFooter')

  await expect(footer).toContainText('2 errors')

  await footer.locator('.toggle').click()

  const rows = footer.locator('.problem-list li')

  await rows.first().hover()

  const popup = page.locator('.problem-popup')

  await expect(popup).toBeVisible()
  await expect(popup).toContainText('2:29')
  await expect(popup).toContainText('not a modifier')

  // the pointer walks into the popup: the two hover areas add up, and the popup does not close
  await popup.hover()
  await page.waitForTimeout(300)
  await expect(popup).toBeVisible()

  // the message is a text: the author selects it inside the popup
  const message = popup.locator('.problem-popup-message')
  const text = (await message.textContent()) ?? ''

  await message.evaluate((element) => {
    const range = globalThis.document.createRange()

    range.selectNodeContents(element)

    const selection = globalThis.getSelection()

    selection?.removeAllRanges()
    selection?.addRange(range)
  })

  const selected = await page.evaluate(() => {
    return globalThis.getSelection()?.toString() ?? ''
  })

  expect(selected).toBe(text)

  // the action of the popup jumps to the problem, and the popup goes away
  await popup.locator('.problem-popup-go').click()

  await expect(field).toBeFocused()
  await expect(popup).toHaveCount(0)
})

test('the line of the cursor is stronger in the numbers, and marked by the faint lines of its row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  // the caret on the second line: its number is stronger, the first one is not
  const sourceText = await sourceOf(field)
  const firstLine = sourceText.split('\n', 1)[0] ?? ''
  const secondLine = firstLine.length + 1

  await setCaretOf(field, secondLine)

  async function activeNumbers(): Promise<string[]> {
    return await page.evaluate(() => {
      return [
        ...globalThis.document.querySelectorAll(
          '[data-widget-kind="rooms-editor"] .cm-lineNumbers .cm-gutterElement.cm-activeLineGutter',
        ),
      ]
        .filter((element) => {
          return globalThis.getComputedStyle(element).visibility !== 'hidden'
        })
        .map((element) => {
          return (element.textContent ?? '').trim()
        })
    })
  }

  expect(await activeNumbers()).toEqual(['2'])

  // the faint lines of the row: its top and bottom, as tall as the line
  // the two lines run from the end of the text of the row, not from the left of the text: the field measures the end of
  // the row on the frame after the caret moves
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        const line = globalThis.document.querySelector('[data-widget-kind="rooms-editor"] .cm-content .cm-activeLine')

        if (line === null) {
          return 0
        }

        const value = globalThis.getComputedStyle(line).getPropertyValue('--active-line-from')
        let text = value

        if (text === '') {
          text = '0'
        }

        return Number.parseFloat(text)
      })
    })
    .toBeGreaterThan(0)

  const caret = await page.evaluate(() => {
    const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
    const line = widget?.querySelector(':scope .cm-content .cm-activeLine')
    const lines = [...(widget?.querySelectorAll(':scope .cm-content .cm-line') ?? [])]

    if (line === null || line === undefined) {
      return undefined
    }

    const lineBox = line.getBoundingClientRect()
    const secondBox = lines[1]?.getBoundingClientRect()
    const style = globalThis.getComputedStyle(line)
    const before = globalThis.getComputedStyle(line, '::before')
    const after = globalThis.getComputedStyle(line, '::after')

    return {
      top: lineBox.top,
      height: lineBox.height,
      secondTop: secondBox?.top ?? Number.NaN,
      secondHeight: secondBox?.height ?? Number.NaN,
      lineHeight: Number.parseFloat(style.lineHeight),
      beforeContent: before.content,
      beforeHeight: before.height,
      beforeLeft: before.left,
      afterContent: after.content,
      afterHeight: after.height,
    }
  })

  expect(caret).toBeDefined()
  expect(Math.abs((caret?.top ?? 0) - (caret?.secondTop ?? 10_000))).toBeLessThanOrEqual(1)
  expect(Math.abs((caret?.height ?? 0) - (caret?.secondHeight ?? 0))).toBeLessThanOrEqual(1)
  expect(Math.abs((caret?.height ?? 0) - (caret?.lineHeight ?? 0))).toBeLessThanOrEqual(1)

  // the faint lines are the pseudo elements of the row, and not its background: the background of the row carries the
  // guides of the indentation, and the two sets of layers were in each other's place (2026-12-13, the owner)
  expect(caret?.beforeContent).toBe('""')
  expect(caret?.beforeHeight).toBe('1px')
  expect(caret?.afterContent).toBe('""')
  expect(caret?.afterHeight).toBe('1px')
  expect(Number.parseFloat(caret?.beforeLeft ?? '0')).toBeGreaterThan(0)

  // a selection of the second and the third line: both numbers are stronger
  await field.evaluate((node) => {
    const editor = (
      node as HTMLElement & {
        __arxEditorView?: {
          state: { doc: { toString: () => string } }
          dispatch: (spec: unknown) => void
          focus: () => void
        }
      }
    ).__arxEditorView

    if (editor === undefined) {
      return
    }

    const lines = editor.state.doc.toString().split('\n')
    const starts = [0]

    for (const line of lines.slice(0, -1)) {
      starts.push((starts.at(-1) ?? 0) + line.length + 1)
    }

    const from = starts[1] ?? 0
    const to = (starts[2] ?? 0) + (lines[2]?.length ?? 0)

    editor.dispatch({ selection: { anchor: from, head: to } })
    editor.focus()
  })

  expect(await activeNumbers()).toEqual(['2', '3'])
})

test('hovering an underlined word opens a fixed popup of its message', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)
  await setSourceOf(field, 'curse save bbcourse\n')
  await expect(page.locator('[data-widget-kind="rooms-editor"] footer')).toContainText('1 error')

  const error = page.locator('[data-widget-kind="rooms-editor"] .segment-error')

  await expect(error).toHaveText('curse')

  const box = await error.boundingBox()

  if (box === null) {
    throw new Error('The word of the diagnostic has no box.')
  }

  const halfWidth = box.width / 2
  const halfHeight = box.height / 2

  await page.mouse.move(box.x + halfWidth, box.y + halfHeight)

  const popup = page.locator('.diagnostic-popup')

  await expect(popup).toBeVisible()
  await expect(popup).toContainText('not known')

  // the popup stands over the word (or under it, when there is no room over it), not beside the pointer
  const popupBox = await popup.boundingBox()

  if (popupBox === null) {
    throw new Error('The popup has no box.')
  }

  expect(Math.abs(popupBox.x - box.x)).toBeLessThanOrEqual(2)

  const above = popupBox.y + popupBox.height <= box.y + 1
  const below = popupBox.y >= box.y + box.height - 1

  expect(above || below).toBe(true)

  // the bottom of the row is over the word too: the piece reaches the whole line box, not only the box of its glyphs
  await page.mouse.move(box.x + halfWidth, box.y + box.height - 1)
  await expect(popup).toBeVisible()

  // the pointer walks into the popup: the two hover areas add up, and the popup does not close
  await popup.hover()
  await page.waitForTimeout(300)
  await expect(popup).toBeVisible()

  // the message is a text: the author selects it inside the popup
  const message = popup.locator('.diagnostic-popup-message')
  const text = (await message.textContent()) ?? ''

  await message.evaluate((element) => {
    const range = globalThis.document.createRange()

    range.selectNodeContents(element)

    const selection = globalThis.getSelection()

    selection?.removeAllRanges()
    selection?.addRange(range)
  })

  const selected = await page.evaluate(() => {
    return globalThis.getSelection()?.toString() ?? ''
  })

  expect(selected).toBe(text)

  // away from the word and the popup the popup goes
  await page.mouse.move(5, 5)
  await page.waitForTimeout(300)
  await expect(popup).toHaveCount(0)
})

test('reads the cursor, the default definition and the variables of a source', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)
  const dialog = page.locator('[data-widget-kind="rooms-editor"]')

  await waitForRoomsEditor(page)
  await setSourceOf(
    field,
    `$height = 100

define room {
  floor custom jorge-[stone].jpg
}

room add 300 $height 300 room
cursor save start
room add 300 $height 300 room y- z++
cursor move 0 0 50
room add 300 $height 300 room y- z++
cursor restore start
room add 0 0 300 default x+ y+ z+
`,
  )

  // the source is a level: no underlined word, no mark of a line, and the footer counts the text
  await expect(dialog.locator('footer')).toContainText('lines,')
  await expect(dialog.locator('.segment-error')).toHaveCount(0)
  await expect(dialog.locator('.diagnostic-dot')).toHaveCount(0)
})

test('the field folds the block of a source, and the numbering jumps', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(
    field,
    `pragma tile-size 100

define room {
  floor arx aliciaroom_mur02.jpg
  wall off
}

room add 500 500 500 room
`,
  )

  const panel = page.locator('[data-widget-kind="rooms-editor"]')
  const open = panel.locator('.fold-control-open')

  expect(await visibleNumbersOf(panel)).toStrictEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9'])

  // the caret of the fold is hidden until the pointer is over the gutter of the source
  await expect(open).toHaveCount(1)
  await expect(open).toHaveCSS('opacity', '0')

  await panel.locator('.cm-foldGutter').hover()

  await expect(open).toHaveCSS('opacity', '1')

  // the click closes the block: the lines between the braces go, the closing line stays, and the numbering jumps
  await open.click()

  const placeholder = panel.locator('.cm-foldPlaceholder')

  await expect(placeholder).toHaveText('...')
  await expect
    .poll(async () => {
      return await visibleNumbersOf(panel)
    })
    .toStrictEqual(['1', '2', '3', '6', '7', '8', '9'])

  // the placeholder stands at the end of the line that opens the block
  const openingLine = panel.locator('.cm-content .cm-line').nth(2)

  await expect(openingLine).toContainText('define room {')
  await expect(openingLine).toContainText('...')

  // the closed caret is there without the pointer, and a click opens the block again
  await page.mouse.move(0, 0)

  const closed = panel.locator('.cm-foldGutter .fold-control-closed:visible')

  await expect(closed).toHaveCount(1)
  await expect(closed).toHaveAttribute('title', 'Click to expand the range.')

  await closed.click()

  await expect(placeholder).toHaveCount(0)
  await expect
    .poll(async () => {
      return await visibleNumbersOf(panel)
    })
    .toStrictEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9'])
})

test('the folds of a source go with the steps of its text', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(
    field,
    `define room {
  floor arx aliciaroom_mur02.jpg
  wall off
}

room add 500 500 500 room
`,
  )

  const panel = page.locator('[data-widget-kind="rooms-editor"]')
  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const original = await sourceOf(field)

  // the text of the test is a step of its own, and the history of the field joins the changes of half a second into
  // one: the typing below is a step after it, with the folds it starts from
  await expect
    .poll(async () => {
      return await undo.isEnabled()
    })
    .toBe(true)

  // the fold is not a step of the history: the click on the caret of the block leaves the text alone
  await field.focus()
  await panel.locator('.cm-foldGutter').hover()
  await panel.locator('.fold-control-open').click()

  await expect(panel.locator('.cm-foldPlaceholder')).toHaveText('...')

  // a typed character is a step of the text, and the fold it starts from is part of the step
  await setCaretOf(field, original.length)
  await page.keyboard.type('X')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(`${original}X`)

  // opening the block after the edit is navigation: the step keeps the folds it was made with, not this later state
  await field.focus()
  await panel.locator('.cm-foldGutter').hover()
  await panel.locator('.cm-foldGutter .fold-control-closed:visible').click()

  await expect(panel.locator('.cm-foldPlaceholder')).toHaveCount(0)

  await field.focus()
  await page.keyboard.press('Control+z')

  // the undo takes the typed character back, and puts the fold of the step before it back
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(original)
  await expect(panel.locator('.cm-foldPlaceholder')).toHaveText('...')

  // the redo puts the text and the folds of the step after it back as well
  await field.focus()
  await page.keyboard.press('Control+y')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(`${original}X`)
  await expect(panel.locator('.cm-foldPlaceholder')).toHaveText('...')
})

test('the folds of a source come back after a reload and a layout switch', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(
    field,
    `define room {
  floor arx aliciaroom_mur02.jpg
  wall off
}

room add 500 500 500 room
`,
  )

  // the draft of the source waits a quiet window before it is written
  await page.waitForTimeout(800)

  const panel = page.locator('[data-widget-kind="rooms-editor"]')

  await panel.locator('.cm-foldGutter').hover()
  await panel.locator('.fold-control-open').click()

  await expect(panel.locator('.cm-foldPlaceholder')).toHaveText('...')

  // a reload: the draft and the folds come back with the level
  await page.reload()
  await waitForRoomsEditor(page)

  await expect(page.locator('[data-widget-kind="rooms-editor"] .cm-foldPlaceholder')).toHaveText('...')

  // a layout switch: the widget goes with the preset and comes back with the source, and the folds stay
  await page.keyboard.press('F1')

  await expect(page.locator('[data-widget-kind="rooms-editor"]')).toHaveCount(0)

  await page.keyboard.press('F7')
  await waitForRoomsEditor(page)

  await expect(page.locator('[data-widget-kind="rooms-editor"] .cm-foldPlaceholder')).toHaveText('...')
})

test('the field offers the commands of the line, the variables and the definitions', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(
    field,
    `$height = 400

define room {
  floor custom jorge-[stone].jpg
  wall off
}

cursor save start
room add 500 $height 500 room
`,
  )

  const list = page.locator('.cm-tooltip-autocomplete')

  // the caret at the end: the line start offers the commands of the top level, and not the words of a command until its
  // word is typed (2026-12-11, the owner)
  const text = await sourceOf(field)

  await setCaretOf(field, text.length)
  await page.keyboard.type('\n')
  await page.keyboard.press('Control+Space')

  await expect(list).toBeVisible()

  const startLabels = await list.locator('.cm-completionLabel').allTextContents()

  expect(startLabels).toContain('room')
  expect(startLabels).toContain('define')
  expect(startLabels).not.toContain('add')
  expect(startLabels).not.toContain('remove')
  expect(startLabels).not.toContain('light')

  await page.keyboard.press('Escape')

  // typing a command opens the list with it, and Enter takes the choice
  await page.keyboard.type('pragm')

  await expect(list).toBeVisible()
  await expect(list.locator('.cm-completionLabel', { hasText: /^pragma$/ })).toBeVisible()

  // the list of a source is pending for a moment after the typing (the debounce of the code mirror): the Enter takes
  // the choice only when it is active
  await page.waitForTimeout(300)

  await page.keyboard.press('Enter')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toContain('pragma')
  await expect(list).toHaveCount(0)

  // a variable of the source, in the place of a size
  await page.keyboard.type('\nroom add 100 $he')

  await expect(list.locator('li', { hasText: '$height' })).toContainText('variable')

  await page.keyboard.press('Escape')

  // a definition of the source, in the place of a definition name
  await page.keyboard.type('\nroom add 100 100 100 ro')

  await expect(list.locator('li', { hasText: 'definition' })).toContainText('room')

  await page.keyboard.press('Escape')

  // the name a cursor saves, after its own command
  await page.keyboard.type('\ncursor restore st')

  await expect(list.locator('li', { hasText: 'cursor' })).toContainText('start')
})

test('a warning of the source is underlined in orange, and the footer says it', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  // two definitions with the same name: the second one is a warning, the level is built from the first
  await setSourceOf(
    field,
    `define room {
  floor off
}

define room {
  floor off
}

room add 500 500 500 room
`,
  )

  const panel = page.locator('[data-widget-kind="rooms-editor"]')
  const footer = panel.locator('.CodeEditorFooter')

  await expect(footer).toContainText('1 warning')
  await expect(footer).not.toContainText('error')

  // the word of the warning is underlined in the orange of a warning, not in the red of an error
  const warning = panel.locator('.segment-warning')

  await expect(warning.first()).toHaveText('room')
  await expect
    .poll(async () => {
      return await warning.first().evaluate((element) => {
        return globalThis.getComputedStyle(element).textDecorationColor
      })
    })
    .toBe('rgb(244, 164, 52)')

  // the dot of the line is the orange of the warning
  const dot = panel.locator('.cm-lineNumbers .cm-gutterElement.diagnostic-line-warning')

  await expect(dot).toHaveCount(1)
  await expect
    .poll(async () => {
      return await dot.evaluate((element) => {
        return globalThis.getComputedStyle(element, '::before').backgroundColor
      })
    })
    .toBe('rgb(244, 164, 52)')

  // the list of the problems shows the warning, and the line of the source brings the level
  await footer.locator('.toggle').click()

  await expect(panel.locator('.problem-list li')).toHaveCount(1)
  await expect(panel.locator('.problem-list li')).toHaveClass(/is-warning/)
})

test('the completion of a definition offers only the faces it does not write yet', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(
    field,
    `define outside-west {
  ceiling off
  wall custom jorge-[stone].jpg fit-y
  wall-east custom jorge-[stone].jpg
  floor arx l2_troll.jpg

}

room add 500 500 500 outside-west
`,
  )

  const list = page.locator('.cm-tooltip-autocomplete')
  const text = await sourceOf(field)

  // the caret on the blank line of the definition: the completion offers the faces the definition does not write yet
  // (the `wall`, the east side, the floor and the ceiling are written)
  const wordStart = text.indexOf('\n\n') + 1

  await setCaretOf(field, wordStart)
  await page.keyboard.press('Control+Space')

  await expect(list).toBeVisible()
  await expect
    .poll(async () => {
      return await list.locator('.cm-completionLabel').allTextContents()
    })
    .toStrictEqual(['wall-north', 'wall-south', 'wall-west'])

  // the description of the highlighted choice stands beside the list, and follows the highlight of the arrow keys
  const info = page.locator('.cm-completionInfo')

  await expect(info).toContainText('north wall')

  // the list of a source is pending for a moment after the typing: the arrow keys move its selection only when it is
  // active
  await page.waitForTimeout(300)
  await page.keyboard.press('ArrowDown')

  await expect(info).toContainText('south wall')

  await page.keyboard.press('ArrowDown')

  await expect(info).toContainText('west wall')

  await page.keyboard.press('Escape')

  // the source of a face, then the textures of that source
  const sourceStart = text.indexOf('ceiling ') + 'ceiling '.length

  await setCaretOf(field, sourceStart)
  await page.keyboard.press('Control+Space')

  await expect
    .poll(async () => {
      return await list.locator('.cm-completionLabel').allTextContents()
    })
    .toStrictEqual(['arx', 'custom', 'off'])

  await page.keyboard.press('Escape')

  const customStart = text.indexOf('wall custom ') + 'wall custom '.length

  await setCaretOf(field, customStart)
  await page.keyboard.press('Control+Space')

  await expect
    .poll(async () => {
      return await list.locator('.cm-completionLabel').allTextContents()
    })
    .toContain('jorge-[stone].jpg')
})

test('the textures of a face show their picture, and the picker replaces the name', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(
    field,
    `define outside-west {
  floor custom missing-texture.jpg
  ceiling off
}

room add 500 500 500 outside-west
`,
  )

  const panel = page.locator('[data-widget-kind="rooms-editor"]')
  const thumbs = panel.locator('.cm-content .rooms-texture-thumb')

  // a thumbnail beside the name of every texture of a face; the off of a face has none (there is no picture of it)
  await expect(thumbs).toHaveCount(1)
  await expect(thumbs.first()).toHaveAttribute('aria-label', 'Pick the texture of missing-texture.jpg')

  // the picker of the missing texture opens on the press of its thumbnail, with the search and the list of the catalog
  await thumbs.first().click()

  const picker = page.locator('.rooms-texture-picker')

  await expect(picker).toBeVisible()
  await expect(picker).toContainText('Pick a texture')

  await picker.locator('.SearchField input').fill('jorge')

  const tile = picker.locator('.tile', { hasText: 'jorge-[stone].jpg' }).first()

  await expect(tile).toBeVisible()
  await tile.click()

  // the picker stays open for the next try, and its first tile is the texture the line writes now
  await expect(picker).toBeVisible()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toContain('floor custom jorge-[stone].jpg')
  await expect(picker.locator('.grid .tile.is-current').first()).toContainText('jorge-[stone].jpg')

  // the list of the completion shows the picture of the texture before its name
  const text = await sourceOf(field)

  await setCaretOf(field, text.indexOf('floor custom ') + 'floor custom '.length)
  await page.keyboard.press('Control+Space')

  const list = page.locator('.cm-tooltip-autocomplete')

  await expect(list).toBeVisible()
  await expect(list.locator('.rooms-completion-thumb')).not.toHaveCount(0)
})

test('the picture of a texture arrives after the source, when the texture does', async ({ page }) => {
  // the line is on the screen before the catalog has the texture: the drop of the file brings the picture to it
  await seedLayout(page, {
    type: 'split',
    orientation: 'horizontal',
    sizes: [
      { kind: 'fixed', px: 700 },
      { kind: 'auto', ratio: 1 },
    ],
    children: [
      { type: 'widget', kind: WIDGET_KINDS.roomsEditor },
      { type: 'widget', kind: WIDGET_KINDS.textures },
    ],
  })
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  const field = sourceFieldOf(page)

  await waitForRoomsEditor(page)

  await setSourceOf(field, 'define later {\n  floor custom late-arrival.jpg\n}\n\nroom add 500 500 500 later\n')

  const thumb = page.locator('[data-widget-kind="rooms-editor"] .rooms-texture-thumb').first()

  await expect(thumb).toHaveAttribute('aria-label', 'Pick the texture of late-arrival.jpg')

  async function paintedOf(): Promise<boolean> {
    return await thumb.locator('canvas').evaluate((element) => {
      const canvas = element as HTMLCanvasElement
      const context = canvas.getContext('2d')
      const pixel = context?.getImageData(0, 0, 1, 1).data

      return pixel !== undefined && (pixel[3] ?? 0) > 0
    })
  }

  // the texture is not in the editor yet: the thumbnail asks for it, and the catalog fills later
  await expect(thumb).toHaveClass(/is-missing/)
  await expect(thumb.locator('canvas')).toHaveCount(0)

  // a texture of the repository: the file the line waits for, dropped on the catalog after the source is on the screen
  const bytes = [...(await readFile(new URL('../../src/generator/assets/jorge-[stone].jpg', import.meta.url)))]

  const transfer = await page.evaluateHandle((data: number[]) => {
    const drop = new DataTransfer()

    drop.items.add(new File([new Uint8Array(data)], 'late-arrival.jpg', { type: 'image/jpeg' }))

    return drop
  }, bytes)

  await page
    .locator('[data-widget-kind="textures"] .TextureMapperWidget')
    .dispatchEvent('drop', { dataTransfer: transfer })

  await expect(thumb).not.toHaveClass(/is-missing/)
  await expect.poll(paintedOf).toBe(true)

  // the picker marks the current texture where it stands in the list, and the list keeps its order
  await thumb.click()

  const picker = page.locator('.rooms-texture-picker')

  await expect(picker).toBeVisible()
  await expect
    .poll(async () => {
      return await picker.locator('.grid .tile .name').allTextContents()
    })
    .toStrictEqual(['jorge-[stone].jpg', 'late-arrival.jpg'])

  const current = picker.locator('.grid .tile.is-current')

  await expect(current).toHaveCount(1)
  await expect(current).toContainText('late-arrival.jpg')

  // a pick keeps the picker open, and the mark moves to the texture the line writes now
  await picker.locator('.grid .tile', { hasText: 'jorge-[stone].jpg' }).first().click()

  await expect(picker).toBeVisible()
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toContain('floor custom jorge-[stone].jpg')
  await expect(picker.locator('.grid .tile.is-current')).toContainText('jorge-[stone].jpg')

  // the picker has the keyboard: the arrows walk the tiles and write the texture at once
  const focusedInPicker = await page.evaluate(() => {
    return globalThis.document.activeElement?.closest('.rooms-texture-picker') !== null
  })

  expect(focusedInPicker).toBe(true)

  await page.keyboard.press('ArrowRight')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toContain('floor custom late-arrival.jpg')

  await page.keyboard.press('ArrowLeft')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toContain('floor custom jorge-[stone].jpg')

  // Ctrl+F puts the caret into the search field of the picker
  await page.keyboard.press('Control+f')

  await expect(picker.locator('.SearchField input')).toBeFocused()
})

test('the picker marks the current texture where it stands, and the filter leaves the list', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(field, 'define later {\n  floor custom jorge-[stone].jpg\n}\n\nroom add 500 500 500 later\n')

  const thumb = page.locator('[data-widget-kind="rooms-editor"] .rooms-texture-thumb').first()

  await thumb.click()

  const picker = page.locator('.rooms-texture-picker')
  const current = picker.locator('.grid .tile.is-current')

  await expect(picker).toBeVisible()
  await expect(current).toContainText('jorge-[stone].jpg')

  // the material filter names the words of a material once, each with a capital letter, joined by a slash
  const materials = await picker.locator('select[aria-label="Filter by material"] option').allTextContents()

  expect(materials).toContain('Stone / Marble / Rock')
  expect(materials).toContain('Metal / Iron / Glass / Rust')
  expect(materials).toContain('Wood')

  // a filter that leaves nothing shows the empty message, and the current is back with the list when the filter goes
  await picker.locator('.SearchField input').fill('zzz-no-texture')

  await expect(picker.locator('.grid .tile')).toHaveCount(0)
  await expect(picker).toContainText('No texture matches the search.')

  await picker.locator('.SearchField input').fill('')

  await expect(current).toContainText('jorge-[stone].jpg')

  // the pick of the current keeps the picker open for the next try
  await current.click()

  await expect(picker).toBeVisible()
})

test('the picture of a texture opens in a preview beside the thumbnail on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(field, 'define later {\n  floor custom jorge-[stone].jpg\n}\n\nroom add 500 500 500 later\n')

  const thumb = page.locator('[data-widget-kind="rooms-editor"] .rooms-texture-thumb').first()

  await thumb.hover()

  const preview = page.locator('.rooms-texture-preview')

  await expect(preview).toBeVisible()
  await expect(preview).toContainText('jorge-[stone].jpg')

  // the preview is the texture at its own size, and 512 pixels at most
  const size = await preview.locator('canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement
    return { width: canvas.width, height: canvas.height }
  })

  expect(size.width).toBeGreaterThan(0)
  expect(size.width).toBeLessThanOrEqual(512)
  expect(size.height).toBeLessThanOrEqual(512)

  // the pointer away takes the preview off the screen
  await page.mouse.move(20, 20)

  await expect(preview).toHaveCount(0)
})

test('the picker stays on the screen when the thumbnail is near the bottom', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const comments = Array.from({ length: 14 }, (_, index) => {
    return `  # line ${index + 1}`
  }).join('\n')

  await setSourceOf(
    field,
    `define later {\n${comments}\n  floor custom jorge-[stone].jpg\n}\n\nroom add 500 500 500 later\n`,
  )

  // the caret at the end takes the field to the bottom, so the thumbnail of the face stands low on the screen
  await field.click()
  await page.keyboard.press('Control+End')

  const thumb = page.locator('[data-widget-kind="rooms-editor"] .rooms-texture-thumb').first()

  await expect(thumb).toBeInViewport()
  await thumb.click()

  const picker = page.locator('.rooms-texture-picker')

  await expect(picker).toBeVisible()

  const box = await picker.boundingBox()

  expect(box).not.toBeNull()

  if (box === null) {
    return
  }

  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(760)
})

test('the missing texture is a question mark, and its preview names the problem', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  await setSourceOf(field, 'define later {\n  floor custom missing-texture.jpg\n}\n\nroom add 500 500 500 later\n')

  const thumb = page.locator('[data-widget-kind="rooms-editor"] .rooms-texture-thumb').first()

  await expect(thumb).toHaveClass(/is-missing/)

  const mark = await thumb.evaluate((element) => {
    return globalThis.getComputedStyle(element, '::before').content
  })

  expect(mark).toBe('"?"')

  // the custom tooltip says the word, so the native one of the button would only repeat it
  expect(await thumb.getAttribute('title')).toBeNull()

  await thumb.hover()

  const preview = page.locator('.rooms-texture-preview')

  await expect(preview).toBeVisible()
  await expect(preview).toContainText('Texture not loaded in the editor')

  // the picture of the fallback texture is drawn, so the box is not empty
  const painted = await preview.locator('canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement
    const context = canvas.getContext('2d')
    const pixel = context?.getImageData(0, 0, 1, 1).data

    return pixel !== undefined && (pixel[3] ?? 0) > 0
  })

  expect(painted).toBe(true)
})

test('the thumbnail of a texture goes with the folded block, and comes back with it', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)
  const panel = page.locator('[data-widget-kind="rooms-editor"]')

  await waitForRoomsEditor(page)

  await setSourceOf(field, 'define later {\n  floor custom jorge-[stone].jpg\n}\n\nroom add 500 500 500 later\n')

  const thumbs = panel.locator('.cm-content .rooms-texture-thumb')

  await expect(thumbs).toHaveCount(1)

  // the closed block hides the text of its faces, and the thumbnail goes with the text
  await panel.locator('.cm-foldGutter').hover()
  await panel.locator('.fold-control-open').first().click()

  await expect(panel.locator('.cm-foldPlaceholder')).toHaveCount(1)
  await expect(thumbs).toHaveCount(0)

  // the open block brings the line, and its thumbnail, back
  await panel.locator('.cm-foldGutter').hover()
  await panel.locator('.cm-foldGutter .fold-control-closed:visible').first().click()

  await expect(thumbs).toHaveCount(1)
})

test('the picker opens on the page of the current texture, and a page has five by five tiles', async ({ page }) => {
  await seedLayout(page, {
    type: 'split',
    orientation: 'horizontal',
    sizes: [
      { kind: 'fixed', px: 700 },
      { kind: 'auto', ratio: 1 },
    ],
    children: [
      { type: 'widget', kind: WIDGET_KINDS.roomsEditor },
      { type: 'widget', kind: WIDGET_KINDS.textures },
    ],
  })
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  const field = sourceFieldOf(page)

  await waitForRoomsEditor(page)

  // the catalog fills through the drop zone: two hundred and fifty files, so the page opens away from the first
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

  await page.locator('[data-widget-kind="textures"] .TextureMapperWidget').evaluate((element, base64) => {
    const view = element.ownerDocument.defaultView

    if (view === null) {
      return
    }

    const transfer = new view.DataTransfer()

    for (let index = 0; index < 250; index = index + 1) {
      const bytes = view.Uint8Array.from(view.atob(base64), (character) => {
        return character.codePointAt(0) ?? 0
      })

      transfer.items.add(new view.File([bytes], `a${String(index)}.png`, { type: 'image/png' }))
    }

    element.dispatchEvent(new view.DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }))
  }, png)

  // the drop reads the files one by one: the catalog has them all when the total says so, and only then does the
  // picker know the page of the texture
  await expect(page.locator('[data-widget-kind="textures"] .total')).toHaveText('Total: 251')

  // the face writes a texture late in the list: the picker opens on its page, so the current tile is on the screen
  await setSourceOf(field, 'define later {\n  floor custom a150.png\n}\n\nroom add 500 500 500 later\n')

  const thumb = page.locator('[data-widget-kind="rooms-editor"] .rooms-texture-thumb').first()

  await thumb.click()

  const picker = page.locator('.rooms-texture-picker')
  const current = picker.locator('.grid .tile.is-current')

  await expect(picker).toBeVisible()
  await expect(current).toHaveCount(1)
  await expect(current).toContainText('a150.png')
  await expect(current).toBeVisible()

  // the page of the current is not the first one, and the row of the pages shows the number of the page
  const currentPage = Number(await picker.locator('.Pager [aria-current="page"]').innerText())

  expect(currentPage).toBeGreaterThan(1)
  await expect(picker.locator('.Pager .gap')).toHaveCount(1)

  // the row of the pages is a control: its words are not selected by a drag
  const userSelect = await picker
    .locator('.Pager button')
    .first()
    .evaluate((element) => {
      return globalThis.getComputedStyle(element).userSelect
    })

  expect(userSelect).toBe('none')

  // the numbers jump as far as the steps do
  await picker.getByRole('button', { name: 'Page 2' }).click()

  await expect(picker.locator('.Pager [aria-current="page"]')).toHaveText('2')
  await expect(picker.locator('.grid .tile')).toHaveCount(25)
  await picker.getByRole('button', { name: `Page ${currentPage}` }).click()

  await expect(picker.locator('.Pager [aria-current="page"]')).toHaveText(String(currentPage))

  // the down arrow at the bottom of the page steps to the next page, on the same column
  for (let step = 0; step < 5; step = step + 1) {
    await page.keyboard.press('ArrowDown')
  }

  await expect(picker.locator('.Pager [aria-current="page"]')).toHaveText(String(currentPage + 1))
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .not.toContain('a150.png')

  // the page is the grid of five by five, and it has no scroll of its own
  await expect(picker.locator('.grid .tile')).toHaveCount(25)

  const sizes = await picker.locator('.grid').evaluate((element) => {
    return { client: element.clientHeight, scroll: element.scrollHeight }
  })

  expect(sizes.scroll).toBe(sizes.client)
})

test('the history of the source survives a layout switch', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  const before = await sourceOf(field)

  // a change of the source is a step of the history of the editor
  await setSourceOf(field, `${before}\n# a note of the step\n`)

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toContain('# a note of the step')

  const undo = page.getByRole('button', { name: 'Undo (Ctrl+Z)' })

  await expect(undo).toBeEnabled()

  // the F5 puts another layout on the dock (the preset keys are the editor's: the field gives the keyboard back), and
  // the F7 brings the .rooms editor back
  await page.evaluate(() => {
    const active = globalThis.document.activeElement as HTMLElement | null

    active?.blur()
  })
  await page.keyboard.press('F5')

  await expect
    .poll(async () => {
      return await presetName(page)
    })
    .toBe('Lighter')

  await page.keyboard.press('F7')

  await expect
    .poll(async () => {
      return await presetName(page)
    })
    .toBe('.rooms Editor')
  await waitForRoomsEditor(page)

  // the step of before the switch is in the history: the undo takes it back, and the field follows it
  await expect(undo).toBeEnabled()
  await undo.click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .not.toContain('# a note of the step')
})

test('the hint of an empty source draws over the field, and the row keeps the height of one line', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  // a level of the game has no `.rooms` source: the field opens with the hint of the language
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto(editorUrlForLevel(8))

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)

  expect(await sourceOf(field)).toBe('')

  await expect(page.locator('[data-widget-kind="rooms-editor"] .cm-placeholder')).toBeVisible()

  const styles = await page.evaluate(() => {
    const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
    const placeholder = widget?.querySelector('.cm-placeholder')
    const line = widget?.querySelector('.cm-line')

    if (placeholder === null || placeholder === undefined || line === null || line === undefined) {
      return undefined
    }

    return {
      position: globalThis.getComputedStyle(placeholder).position,
      height: line.getBoundingClientRect().height,
      lineHeight: Number.parseFloat(globalThis.getComputedStyle(line).lineHeight),
    }
  })

  expect(styles).toBeDefined()
  // the sample of the hint is more than one row: it takes no place in the line, or the row of the caret would be as
  // tall as the sample and its two markers would stand apart (2026-12-13, the owner)
  expect(styles?.position).toBe('absolute')
  expect(styles?.height ?? 0).toBeLessThanOrEqual((styles?.lineHeight ?? 0) * 1.5)
})

test('a level of the files takes the source on it, and keeps the geometry of its files', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto(editorUrlForLevel(8))

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)
  const facesBefore = await statOf(page, 'Total faces')
  const roomsBefore = await statOf(page, 'Rooms')

  // the level of the files has no source: the field is empty, and it takes a text (the source adds to the level)
  expect(await sourceOf(field)).toBe('')

  await setSourceOf(field, SMALL_SOURCE)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBeGreaterThan(facesBefore ?? 0)

  // the rooms of the source are the rooms after the ones of the level: the level gained one room
  expect(await statOf(page, 'Rooms')).toBe((roomsBefore ?? 0) + 1)

  // the undo takes the source back to the empty one, and the geometry of the files is the level again
  await page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]').click()

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(facesBefore)

  expect(await statOf(page, 'Rooms')).toBe(roomsBefore)
})

test('the source of a level of the files survives a map switch and the reset of the other map', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto(editorUrlForLevel(8))

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)
  const maps = page.getByRole('combobox', { name: /The maps the editor can open/u })
  const facesBefore = await statOf(page, 'Total faces')
  const source = 'room add 100 300 100 default\n'

  await setSourceOf(field, source)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBeGreaterThan(facesBefore ?? 0)

  const facesWithSource = await statOf(page, 'Total faces')

  // the level of the files is left for the flat blank map, and the source of that map is reset before coming back
  await maps.selectOption('blank:flat')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(121)

  await page.locator('[data-widget-kind="rooms-editor"] .reset-source').click()

  const dialog = page.locator('.Modal .dialog')

  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Reset the source' }).click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toContain('define plane')

  // the level of the files is back: its own geometry stays, and the source adds to it once
  await maps.selectOption('arx:8')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(facesWithSource)

  expect(await sourceOf(field)).toBe(source)
})

test('the source of a level of the files survives a map switch without the rooms editor', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto(editorUrlForLevel(8))

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const maps = page.getByRole('combobox', { name: /The maps the editor can open/u })
  const facesBefore = await statOf(page, 'Total faces')

  await setSourceOf(sourceFieldOf(page), 'room add 100 300 100 default\n')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBeGreaterThan(facesBefore ?? 0)

  const facesWithSource = await statOf(page, 'Total faces')

  // the source widget goes, and the statistics of the Rooms preset take its place: the draft stays in the browser
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: /^Rooms/ }).click()
  await waitForLayoutSettled(page)

  await expect(page.locator(`[data-widget-kind="${WIDGET_KINDS.roomsEditor}"]`)).toHaveCount(0)
  await expect(page.locator('[data-widget-kind="map-statistics"]')).toBeVisible()
  expect(await statOf(page, 'Total faces')).toBe(facesWithSource)

  // the map switch builds the draft of the level of the files once, and its own geometry stays
  await maps.selectOption('blank:flat')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(121)

  await maps.selectOption('arx:8')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(facesWithSource)
})

test('a source with a problem of a level of the files keeps the level', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto(editorUrlForLevel(8))

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)
  const facesBefore = await statOf(page, 'Total faces')

  // a word that is not a command is a problem the footer shows, and the valid part of the source is empty: the level of
  // the files keeps its faces (the first keystroke of the owner emptied the level of a zip, 2026-12-13)
  await setCaretOf(field, 0)
  await page.keyboard.type('x')

  await expect(page.locator('[data-widget-kind="rooms-editor"] .CodeEditorFooter .toggle')).toContainText('error')

  expect(await statOf(page, 'Total faces')).toBe(facesBefore)
})

test('the reset of the history takes the source of a level of the files back with the level', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto(editorUrlForLevel(8))

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)
  const facesBefore = await statOf(page, 'Total faces')

  /**
   * The number of the steps of the source the storage of the map holds.
   *
   * @returns The number of the `roomsSource` records.
   */
  async function sourceSteps(): Promise<number> {
    return await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (key === 'mapHistory:index' || !key.startsWith('mapHistory:')) {
          continue
        }

        const value = JSON.parse(localStorage.getItem(key) ?? 'null') as {
          records?: Array<{ kind?: string }>
        } | null

        if (value?.records === undefined) {
          continue
        }

        const steps = value.records.filter((record) => {
          return record.kind === 'roomsSource'
        })

        if (steps.length > 0) {
          return steps.length
        }
      }

      return 0
    })
  }

  // three rooms of growing size: every source is a step of the history, and the faces of the level follow the steps.
  // The storage of the map is the signal of a step that is on the history: it is written after the rebuild, and the
  // reset below has to find all three of them
  let steps = 0

  for (const size of [300, 500, 700]) {
    await setSourceOf(field, `room add ${String(size)} 200 ${String(size)} default\n`)
    steps = steps + 1

    await expect
      .poll(
        async () => {
          return await sourceSteps()
        },
        { timeout: 30_000 },
      )
      .toBe(steps)

    await expect
      .poll(async () => {
        return await statOf(page, 'Total faces')
      })
      .toBeGreaterThan(facesBefore ?? 0)
  }

  // the reset of the widget takes every step back in one loop: the steps of the source are applied one after the other,
  // and the text is the empty source of the level of the files, not the one of a step in the middle (2026-12-14, the
  // owner: the reset left the source of the level at its second step)
  await page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Take every step back"]').click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(facesBefore)

  await expect(page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')).toBeDisabled()
})

test('the reset of a level of the files takes the source away, and the level is its files again', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto(editorUrlForLevel(8))

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)
  const facesBefore = await statOf(page, 'Total faces')
  const reset = page.locator('[data-widget-kind="rooms-editor"] .reset-source')

  // a level of the files has no source of its own, and the reset takes the text away: the level is the one of its files
  await expect(reset).toHaveCount(1)

  await setSourceOf(field, SMALL_SOURCE)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBeGreaterThan(facesBefore ?? 0)

  await reset.click()

  const dialog = page.locator('.Modal .dialog')

  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('the level of its files')

  await dialog.getByRole('button', { name: 'Reset the source' }).click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(facesBefore)
})

test('the Tab of the completion list takes the choice, and the Tab of the field indents the line', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)
  const list = page.locator('.cm-tooltip-autocomplete')

  await waitForRoomsEditor(page)
  await setSourceOf(field, '')
  await setCaretOf(field, 0)

  await page.keyboard.type('pragm')

  await expect(list).toBeVisible()

  // the list of a source is pending for a moment after the typing (the debounce of the code mirror), and a Tab takes
  // the choice only when it is active, the way Enter does
  await page.waitForTimeout(300)

  // a press of Tab takes the choice of the list, the way Enter does (2026-12-14, the owner)
  await page.keyboard.press('Tab')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('pragma')

  await expect(list).toHaveCount(0)

  // a Tab without a list is the indent of the line
  await setCaretOf(field, 0)
  await page.keyboard.press('Tab')

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('  pragma')
})

test('the reset of a source with a problem takes the text and its problems away', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto(editorUrlForLevel(8))

  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)
  const footer = page.locator('[data-widget-kind="rooms-editor"] .CodeEditorFooter')

  // a source that is not a level: the valid part of it is empty, and the footer says what is wrong with it
  await setSourceOf(field, 'room add 200')

  await expect(footer.locator('.toggle')).toContainText('error', { timeout: 30_000 })

  await page.locator('[data-widget-kind="rooms-editor"] .reset-source').click()

  const dialog = page.locator('.Modal .dialog')

  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Reset the source' }).click()

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('')

  // the problems of the text before are not the problems of the empty source: the field says the count of the empty page,
  // and its decorations stand (a problem of a text of before on the new text broke the field, 2026-12-14, the owner)
  await expect(footer).toContainText('0 lines, 0 characters')
  await expect(footer.locator('.toggle')).toHaveCount(0)
  await expect(page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')).toBeDisabled()
})
