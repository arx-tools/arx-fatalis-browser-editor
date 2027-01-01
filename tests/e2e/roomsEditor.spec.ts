import { expect, test } from '@playwright/test'
import { FLAT_ROOMS_SOURCE } from '../../src/editor/modules/level/blankLevel.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  caretOf,
  choosePreset,
  editorUrl,
  renameKinds,
  seedLayout,
  setCaretOf,
  setSourceOf,
  sourceOf,
  statOf,
  waitForRoomsEditor,
  waitForLevel,
} from './support/editor.ts'
import {
  SMALL_SOURCE,
  TWO_ROOM_SOURCE,
  SOURCE,
  manyRoomsSourceOf,
  sourceField,
  presetName,
  waitForLevelInStore,
} from './support/roomsEditor.ts'

test.setTimeout(120_000)

test('the .rooms Editor preset puts the .rooms editor on the dock with the walkable view and the history', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto(editorUrl())

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')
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

  await choosePreset(page, '.rooms Editor')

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

test('Tab writes the indentation at the caret, and Shift+Tab outdents the line of the caret', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await choosePreset(page, '.rooms Editor')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  // a source with an empty line after the last line break: the caret is at the end of the text, on that empty line
  await setSourceOf(field, '  room add 100\n')

  await page.keyboard.press('Tab')
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('  room add 100\n  ')

  await page.keyboard.press('Shift+Tab')
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('  room add 100\n')

  // a caret inside a line writes the spaces where it stands, not at the start of the line
  await setSourceOf(field, '  room add 100\n')
  await setCaretOf(field, 6)

  await page.keyboard.press('Tab')
  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe('  room   add 100\n')
})

test('the field numbers its lines, and the numbers scroll with the text', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await choosePreset(page, '.rooms Editor')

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

  // the flat source has eight lines, and the gutter numbers every one of them
  const flatRows = await rowsOf()

  expect(flatRows.scrollTop).toBe(0)
  expect(flatRows.numbers).toStrictEqual(['1', '2', '3', '4', '5', '6', '7', '8'])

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

  await choosePreset(page, '.rooms Editor')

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

  // the plane leaves the floor implicit: a source that names it colours the texture line
  await setSourceOf(field, SMALL_SOURCE)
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

test('a selection of lines covers their starts and leaves no piece on the next line', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await choosePreset(page, '.rooms Editor')

  const field = sourceField(page)

  await waitForRoomsEditor(page)

  /**
   * The visible pieces of the selection background, relative to the content of the field.
   *
   * @returns The rectangles of the painted selection.
   */
  async function selectionRectsOf(): Promise<Array<{ readonly left: number; readonly width: number }>> {
    return await field.evaluate((element) => {
      const content = element.getBoundingClientRect()
      const widget = element.closest('[data-widget-kind="rooms-editor"]')

      return [...(widget?.querySelectorAll('.cm-selectionBackground') ?? [])]
        .map((node) => {
          const box = node.getBoundingClientRect()

          return { left: box.left - content.left, width: box.width }
        })
        .filter((box) => {
          return box.width > 0.5
        })
    })
  }

  for (const [fromLine, toLine] of [
    [1, 8],
    [6, 7],
  ] as const) {
    // the second range is the line selection of a triple click: the line and its break
    await field.evaluate(
      (element, range) => {
        const editor = (
          element as HTMLElement & {
            __arxEditorView?: {
              state: { doc: { line: (number: number) => { from: number } } }
              dispatch: (spec: unknown) => void
              focus: () => void
            }
          }
        ).__arxEditorView

        if (editor === undefined) {
          return
        }

        editor.dispatch({
          selection: {
            anchor: editor.state.doc.line(range.fromLine).from,
            head: editor.state.doc.line(range.toLine).from,
          },
        })
        editor.focus()
      },
      { fromLine, toLine },
    )

    // the selection starts at the left edge of the content, and the break does not paint a separate piece on the next line
    await expect
      .poll(async () => {
        const rects = await selectionRectsOf()

        return (
          rects.length > 0 &&
          rects.every((rect) => {
            return rect.left <= 0.5 && rect.width >= 10
          })
        )
      })
      .toBe(true)
  }
})

test('the level follows the text of the .rooms editor, without a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  // the numbers of the level and the source on one dock: the statistics take the place of the polygon inspector
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  const faces = await waitForLevel(page)

  expect(faces).toBe(1)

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
    .toBe(1)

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
    .toBe(1)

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
    .toBe(13)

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
    .toBe(12)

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
    .toBe(24)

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
    .toBe(482)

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
  await expect(toggle.locator('svg')).toHaveClass(/lucide-eye-off/u)
  await toggle.hover()
  await expect(page.locator('.v-popper--theme-tooltip .v-popper__inner:visible')).toContainText(
    'Show the script preview',
  )
  await page.mouse.move(2, 2)
  await field.click()
  await page.keyboard.press('Control+Home')
  await expect(widget).toHaveAttribute('data-preview-faces', '0')

  // the eye marks the six sides of the box of the first line
  await toggle.click()
  await expect(toggle.locator('svg')).toHaveClass(/lucide-eye/u)
  await expect(widget).toHaveAttribute('data-preview-faces', '6')

  // the second line is a wider box: four faces of two squares and two of one
  await field.click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('ArrowDown')
  await expect(widget).toHaveAttribute('data-preview-faces', '10')

  // and the switch takes the mark off
  await toggle.click()
  await expect(toggle.locator('svg')).toHaveClass(/lucide-eye-off/u)
  await expect(widget).toHaveAttribute('data-preview-faces', '0')
})

test('the .rooms source is a step of the global history, and the level follows the undo', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  const faces = await waitForLevel(page)

  expect(faces).toBe(1)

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
    .toBe(1)

  await setSourceOf(field, sourceB)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(1)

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
    .toBe(1)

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
    .toBe(1)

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
    .toBe(1)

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
    .toBe(1)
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
  await expect(rows.nth(0)).toContainText('1 face')
  await expect(rows.nth(1)).toContainText('room 2')
  await expect(rows.nth(1)).toContainText('1 face')

  // the picked room reveals the line of its source: the caret goes to the second room add (the eighth line), the field
  // keeps its own selection to the line, and the keyboard stays out of the editor (a locked pointer of the 3D view
  // keeps the keys of the scene)
  await rows.nth(1).click()
  await expect(rows.nth(1)).toHaveClass(/is-selected/u)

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
    .toBe(10)

  // the shared face is the opening of the two rooms: one portal joins them
  await expect
    .poll(async () => {
      return await statOf(page, 'Portals')
    })
    .toBe(1)

  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')

  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('5 faces')
  await expect(rows.nth(1)).toContainText('5 faces')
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

  expect(faces).toBe(1)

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
    .toBe(2)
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
    .toBe(1)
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
    .toBe(1)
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
    .toBe(10)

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

  await choosePreset(page, '.rooms Editor')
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

  // a layout switch lets the field lose the focus: the text follows it (the flush of the widget writes the text before
  // it goes)
  await sourceField(page).evaluate((element) => {
    ;(element as HTMLTextAreaElement).blur()
  })
  await choosePreset(page, 'Editor')
  await expect
    .poll(async () => {
      return await presetName(page)
    })
    .toBe('Editor')
  await expect(page.locator('[data-widget-kind="rooms-editor"]')).toHaveCount(0)

  await choosePreset(page, '.rooms Editor')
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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  expect(faces).toBe(1)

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
    .toBe(6)
})

test('the popup of a problem keeps the text selectable, and its action jumps to the problem', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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
