import { expect, test, type Locator, type Page } from '@playwright/test'
import { FLAT_ROOMS_SOURCE } from '../../src/editor/modules/level/blankLevel.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import { editorUrl, renameKinds, seedLayout, statOf, waitForLevel } from './support/editor.ts'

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
  return page.locator('[data-widget-kind="rooms-editor"] textarea')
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
  await expect(sourceField(page)).toBeEnabled({ timeout: 90_000 })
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
  await expect(sourceField(page)).toBeEnabled({ timeout: 90_000 })

  // a blank level is the editor's own source: the field shows the definition the place came from, not an empty page
  await expect(sourceField(page)).toHaveValue(FLAT_ROOMS_SOURCE)
  await expect(page.locator('[data-widget-kind="rooms-editor"] footer')).toHaveText(
    `${FLAT_ROOMS_SOURCE.split('\n').length} lines, ${FLAT_ROOMS_SOURCE.length} characters`,
  )
})

test('the field shows the whitespace, and Tab indents the selected lines', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await expect(field).toBeEnabled({ timeout: 90_000 })

  const marks = page.locator('[data-widget-kind="rooms-editor"] .marks')

  // the marks stand under the source: a dot for every space, an arrow for a tab, the words left blank
  await expect
    .poll(async () => {
      return await marks.evaluate((element) => {
        return element.textContent ?? ''
      })
    })
    .toContain('··')

  await expect
    .poll(async () => {
      return await marks.evaluate((element) => {
        return element.textContent ?? ''
      })
    })
    .toContain('·   ')

  // the toggle of the footer takes the marks off, and puts them back
  await page.getByRole('button', { name: 'Show whitespace' }).click()

  await expect
    .poll(async () => {
      return await marks.evaluate((element) => {
        return element.textContent ?? ''
      })
    })
    .toBe('')

  await page.getByRole('button', { name: 'Show whitespace' }).click()

  await expect
    .poll(async () => {
      return await marks.evaluate((element) => {
        return element.textContent ?? ''
      })
    })
    .toContain('··')

  // a selection of two lines: a Tab indents them, a Shift+Tab takes the indentation back
  await field.fill('room add 100 100 100 plane\nwith light\n')
  await field.focus()
  await field.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement

    textarea.setSelectionRange(0, textarea.value.length)
  })

  await page.keyboard.press('Tab')

  await expect
    .poll(async () => {
      return await field.inputValue()
    })
    .toBe('  room add 100 100 100 plane\n  with light\n')

  await page.keyboard.press('Shift+Tab')

  await expect
    .poll(async () => {
      return await field.inputValue()
    })
    .toBe('room add 100 100 100 plane\nwith light\n')
})

test('the field numbers its lines, and the numbers scroll with the text', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await expect(field).toBeEnabled({ timeout: 90_000 })

  const numbers = page.locator('[data-widget-kind="rooms-editor"] .gutter .numbers')

  // the flat source has nine lines, and the gutter numbers every one of them
  await expect(numbers).toHaveAttribute('style', /translateY\(0px\)/u)
  await expect
    .poll(async () => {
      return await numbers.evaluate((element) => {
        return element.textContent
      })
    })
    .toBe('1\n2\n3\n4\n5\n6\n7\n8\n9')

  // a long draft: the field scrolls, and the numbers move with its rows
  await field.fill(
    Array.from({ length: 60 }, (_value, index) => {
      return `# line ${String(index + 1)}`
    }).join('\n'),
  )

  await expect
    .poll(async () => {
      return await numbers.evaluate((element) => {
        return (element.textContent ?? '').split('\n').length
      })
    })
    .toBe(60)

  await field.evaluate((element) => {
    element.scrollTop = 200
  })

  // the numbers stand on the row of their line: the two scroll together, whatever the browser does with the scroll of
  // the field after the fill (the caret of the end is kept in view)
  await expect
    .poll(async () => {
      const scrollTopValue = await field.evaluate((element) => {
        return element.scrollTop
      })
      const style = await numbers.evaluate((element) => {
        return element.getAttribute('style') ?? ''
      })

      return scrollTopValue > 0 && style.includes(`translateY(-${String(scrollTopValue)}px)`)
    })
    .toBe(true)
})

test('the field colours the source under its text', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await expect(field).toBeEnabled({ timeout: 90_000 })

  const highlight = page.locator('[data-widget-kind="rooms-editor"] .highlight')

  // the colours are a layer under the field: the text of the field itself is transparent, and the layer carries the
  // source piece by piece
  await expect
    .poll(async () => {
      return await highlight.evaluate((element) => {
        return element.textContent
      })
    })
    .toBe(FLAT_ROOMS_SOURCE)

  await expect(field).toHaveCSS('color', 'rgba(0, 0, 0, 0)')
  await expect(highlight.locator('.segment-keyword').first()).toHaveText('define')

  // the numbers, the colours and the field stand on one row: the margin of a pre and the padding of a textarea moved
  // the colours off the caret by half a line (2026-12-06, the owner)
  const numbers = page.locator('[data-widget-kind="rooms-editor"] .gutter .numbers')
  const tops = await Promise.all([numbers.boundingBox(), highlight.boundingBox(), field.boundingBox()])

  for (const box of tops) {
    expect(box).not.toBeNull()
  }

  expect(Math.abs((tops[0]?.y ?? 0) - (tops[1]?.y ?? 0))).toBeLessThanOrEqual(1)
  expect(Math.abs((tops[1]?.y ?? 0) - (tops[2]?.y ?? 0))).toBeLessThanOrEqual(1)
  await expect(highlight.locator('.segment-source').first()).toHaveText('off')
  await expect(highlight.locator('.segment-texture').first()).toHaveText('jorge-[stone].jpg')

  // a long draft: every line is a comment, and the colours follow the scroll of the field, the way the numbers do
  await field.fill(
    Array.from({ length: 60 }, (_value, index) => {
      return `# line ${String(index + 1)}`
    }).join('\n'),
  )

  await expect
    .poll(async () => {
      return await highlight.locator('.segment-comment').count()
    })
    .toBe(60)

  await field.evaluate((element) => {
    element.scrollTop = 200
  })

  await expect
    .poll(async () => {
      const scrollTopValue = await field.evaluate((element) => {
        return element.scrollTop
      })
      const style = await highlight.evaluate((element) => {
        return (element.firstElementChild as HTMLElement | null)?.getAttribute('style') ?? ''
      })

      // the x of the transform is `0px` (the browser turns the `-0px` of the style into it)
      return scrollTopValue > 0 && style.includes(`-${String(scrollTopValue)}px)`)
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

  await expect(field).toBeEnabled({ timeout: 90_000 })

  // the plane of the source replaces the geometry of the level after the quiet window of the typing
  await field.fill(SMALL_SOURCE)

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

  await field.fill(`${SMALL_SOURCE}with light\n`)

  await expect
    .poll(async () => {
      return await statOf(page, 'Lights')
    })
    .toBe(1)

  // the pragma of the source sets the tile size: the same plane with its light is ten by ten squares of fifty
  await field.fill(`pragma tile-size 50\n${SMALL_SOURCE}with light\n`)

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 10_000 },
    )
    .toBe(100)

  // a source with a problem builds its valid parts: this one has none, so the level is empty
  await field.fill('room add oops\n')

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

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill(`pragma tile-size 50

room add 500 400 700 default
with light 70%

cursor move -50 0 0

room add 300 300 500 default x++
with light
`)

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

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill(`pragma tile-size 50

define column {
  wall custom jorge-[stone].jpg
}

room add 700 300 700 default
with light
cursor move 100 0 0
room remove 100 300 100 column y-
with light
`)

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

  await expect(field).toBeEnabled({ timeout: 90_000 })
  // a narrow room between two wider ones, and a cut placed against the narrow one: the box goes through all three, so
  // the plug it leaves is a hundred units long, and not the thirty of the narrow room (2026-12-08, the owner)
  await field.fill(`room add 1000 400 700 default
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
`)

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

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill(manyRoomsSourceOf(120))

  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(1000)

  // the caret at the end of the first room, where a typed modifier goes
  await field.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement
    const at = textarea.value.indexOf('room add 500 300 500 room')
    const end = textarea.value.indexOf('\n', at)

    textarea.focus()
    textarea.setSelectionRange(end, end)
  })

  // the first keystroke starts the wait of the rebuild, and the rest of the line is typed while it runs
  await page.keyboard.type(' ', { delay: 50 })
  await page.waitForTimeout(600)
  await page.keyboard.type('x--', { delay: 120 })
  await page.waitForTimeout(4000)

  // the rebuild of the source of the moment before does not write itself back into the field: the typed modifier is
  // there, and the caret is after it
  await expect
    .poll(async () => {
      return await field.evaluate((element) => {
        return (element as HTMLTextAreaElement).value.includes('room add 500 300 500 room x++ x--')
      })
    })
    .toBe(true)

  const caret = await field.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement
    const at = textarea.value.indexOf('room add 500 300 500 room x++ x--')

    return { caret: textarea.selectionStart, expected: at + 'room add 500 300 500 room x++ x--'.length }
  })

  expect(caret.caret).toBe(caret.expected)
})

test('moves the lines of the caret, and toggles the comment of the lines', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill('room add 100 100 100 default\nroom add 200 100 100 default\n')
  await field.click()
  await page.keyboard.press('Control+Home')

  // `Alt` and the arrow down takes the first line under the second one, and the caret goes with it
  await page.keyboard.press('Alt+ArrowDown')
  await expect(field).toHaveValue('room add 200 100 100 default\nroom add 100 100 100 default\n')

  // `Ctrl` and the slash of the layout comments the line of the caret, and the same chord takes it off
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+/')
  await expect(field).toHaveValue('# room add 200 100 100 default\nroom add 100 100 100 default\n')

  await page.keyboard.press('Control+/')
  await expect(field).toHaveValue('room add 200 100 100 default\nroom add 100 100 100 default\n')
})

test('marks the level element of the line of the caret, with the switch of the eye', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })

  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')

  await waitForLevel(page)

  const field = sourceField(page)
  const widget = page.locator('[data-widget-kind="rooms-editor"] .RoomsEditorWidget')
  const toggle = page.locator('[data-widget-kind="rooms-editor"] button[aria-label="Visualize script at cursor"]')

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill('room add 100 100 100 default\nroom add 200 100 100 default\n')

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

  await expect(field).toBeEnabled({ timeout: 90_000 })

  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  // the level has no source step yet
  await expect(undo).toBeDisabled()

  const sourceB =
    'define plane {\n  ceiling off\n  wall off\n  floor custom jorge-[stone].jpg\n}\n\nroom add 300 300 300 plane\n'

  await field.fill(SMALL_SOURCE)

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

  await field.fill(sourceB)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(9)

  // the undo of the source puts the source and the level of it back
  await undo.click()
  await expect(field).toHaveValue(SMALL_SOURCE)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  await undo.click()
  await expect(field).toHaveValue(FLAT_ROOMS_SOURCE)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(121)

  await redo.click()
  await expect(field).toHaveValue(SMALL_SOURCE)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  await redo.click()
  await expect(field).toHaveValue(sourceB)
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

  await expect(field).toBeEnabled({ timeout: 90_000 })

  // two rooms of the source: the rebuild puts them into room 1 and room 2, not into one room
  await field.fill(TWO_ROOM_SOURCE)

  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')

  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('room 1')
  await expect(rows.nth(0)).toContainText('9 faces')
  await expect(rows.nth(1)).toContainText('room 2')
  await expect(rows.nth(1)).toContainText('9 faces')

  // the picked room reveals the line of its source: the faint line of the caret goes to the second room add (the
  // eighth line), the field keeps its own selection, and the keyboard stays out of the editor (a locked pointer of
  // the 3D view keeps the keys of the scene)
  await rows.nth(1).click()

  const revealed = await page.evaluate(() => {
    const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
    const line = widget?.querySelector('.caret-line')
    const numbers = widget?.querySelector('.numbers')
    const fieldElement = widget?.querySelector('textarea')

    if (
      line === null ||
      line === undefined ||
      numbers === null ||
      numbers === undefined ||
      fieldElement === null ||
      fieldElement === undefined
    ) {
      return undefined
    }

    const lineHeight = Number.parseFloat(globalThis.getComputedStyle(fieldElement).lineHeight)
    const seventhLine = 7 * lineHeight

    return {
      top: line.getBoundingClientRect().top,
      expectedTop: numbers.getBoundingClientRect().top + seventhLine,
    }
  })

  expect(revealed).toBeDefined()
  expect(Math.abs((revealed?.top ?? 0) - (revealed?.expectedTop ?? 10_000))).toBeLessThanOrEqual(1)
  expect(
    await page.evaluate(() => {
      const textarea = globalThis.document.querySelector<HTMLTextAreaElement>(
        '[data-widget-kind="rooms-editor"] textarea',
      )

      return textarea !== null && globalThis.document.activeElement === textarea
    }),
  ).toBe(false)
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

  await expect(field).toBeEnabled({ timeout: 90_000 })

  // two rooms of a box: the shared wall goes, and the rooms open into each other
  await field.fill(`pragma tile-size 50

define box {
  floor custom jorge-[stone].jpg
  wall custom jorge-[stone].jpg
  ceiling custom jorge-[stone].jpg
}

room add 300 400 300 box
room add 300 400 300 box x++
`)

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

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill(TWO_ROOM_SOURCE)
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

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill(SMALL_SOURCE)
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

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill(source)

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

  await expect(field).toHaveValue(`${source}\n`)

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

  await expect(field).toBeEnabled({ timeout: 90_000 })

  await field.fill(TWO_ROOM_SOURCE)

  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')

  await expect(rows).toHaveCount(2)

  // the reload keeps the draft (the field is its own storage), and the level is rebuilt from it: the two rooms of the
  // source are on the screen, and not the one room of the files
  await page.reload()

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('room 1')
  await expect(rows.nth(1)).toContainText('room 2')
})

test('the source of the .rooms editor keeps the text through a layout switch and a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto(editorUrl())

  await page.keyboard.press('F7')
  await waitForLevelInStore(page)

  await sourceField(page).fill(SOURCE)
  await expect(sourceField(page)).toHaveValue(SOURCE)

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
  await expect(sourceField(page)).toHaveValue(SOURCE)

  // the draft is in the storage, keyed by the level: a reload brings the same layout and the same text
  await page.reload()
  await expect(sourceField(page)).toBeVisible()
  await waitForLevelInStore(page)
  await expect(sourceField(page)).toHaveValue(SOURCE)
})

test('the editor underlines the word of a diagnostic, and the gutter marks its line', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await expect(field).toBeEnabled({ timeout: 90_000 })

  // a command the parser does not know yet (the cursor of the basketball course, TODO 400): the word goes under the
  // wave of the diagnosis, the footer says the message, and the gutter marks the line
  await field.fill('curse save bbcourse\n')

  const dialog = page.locator('[data-widget-kind="rooms-editor"]')

  await expect(dialog.locator('footer')).toContainText('1 error')

  const error = dialog.locator('.segment-error')

  await expect(error).toHaveText('curse')
  await expect(dialog.locator('.gutter .diagnostic-dot')).toHaveCount(1)
  await expect(dialog.locator('.gutter .diagnostic-dot')).toHaveCSS('background-color', 'rgb(255, 0, 0)')

  // the wave under the word is the exact red of the dots (2026-12-07, the owner)
  await expect
    .poll(async () => {
      return await error.evaluate((element) => {
        return globalThis.getComputedStyle(element).textDecorationColor
      })
    })
    .toBe('rgb(255, 0, 0)')

  // the dot stands on the middle of the text of its line, and in the padding of the gutter, not over the numbers
  // (2026-12-06, the owner: the dots were on the numbers and a pixel above the middle)
  const geometry = await page.evaluate(() => {
    const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
    const word = widget?.querySelector('.segment-error')
    const dot = widget?.querySelector('.diagnostic-dot')
    const numbers = widget?.querySelector('.numbers')
    const field = widget?.querySelector('textarea')

    if (
      word === null ||
      word === undefined ||
      dot === null ||
      dot === undefined ||
      numbers === null ||
      numbers === undefined ||
      field === null ||
      field === undefined
    ) {
      return undefined
    }

    const wordBox = word.getBoundingClientRect()
    const dotBox = dot.getBoundingClientRect()
    const numbersBox = numbers.getBoundingClientRect()
    const style = globalThis.getComputedStyle(field)
    const canvas = globalThis.document.createElement('canvas').getContext('2d')

    if (canvas === null) {
      return undefined
    }

    canvas.font = `${style.fontSize} ${style.fontFamily}`

    const capitals = canvas.measureText('M')
    const lowercase = canvas.measureText('x')
    const lineHeight = Number.parseFloat(style.lineHeight)
    const halfLine = lineHeight / 2
    const fontAscent = capitals.fontBoundingBoxAscent ?? halfLine
    const fontDescent = capitals.fontBoundingBoxDescent ?? halfLine
    const xHeight = lowercase.actualBoundingBoxAscent ?? fontAscent

    const halfLeading = (lineHeight - (fontAscent + fontDescent)) / 2
    const wordOffset = wordBox.top - numbersBox.top
    const line = Math.round(wordOffset / lineHeight)
    const lineOffset = line * lineHeight
    const baseline = numbersBox.top + lineOffset + halfLeading + fontAscent
    const halfX = xHeight / 2
    const dotHalf = dotBox.height / 2

    return {
      dot: dotBox.top + dotHalf,
      text: baseline - halfX,
      dotLeft: dotBox.left,
      dotRight: dotBox.right,
      numbersLeft: numbersBox.left,
    }
  })

  expect(geometry).toBeDefined()
  expect(Math.abs((geometry?.text ?? 0) - (geometry?.dot ?? 10_000))).toBeLessThanOrEqual(1.5)
  expect((geometry?.numbersLeft ?? 0) - (geometry?.dotRight ?? 0)).toBeGreaterThanOrEqual(4)

  // a source without a problem puts the marks away
  await field.fill(FLAT_ROOMS_SOURCE)

  await expect(error).toHaveCount(0)
  await expect(dialog.locator('.gutter .diagnostic-dot')).toHaveCount(0)
})

test('the footer opens the list of the problems of the source', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await expect(field).toBeEnabled({ timeout: 90_000 })

  await field.fill('curse save bbcourse\n')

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

  await expect(field).toBeEnabled({ timeout: 90_000 })

  const source = 'define room {\n  wall arx ALICIAROOM_MUR01 fit-xy\n  wall arx ALICIAROOM_MUR01 barmi\n}\n'

  await field.fill(source)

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

  const caret = await field.evaluate((element) => {
    return (element as HTMLTextAreaElement).selectionStart
  })

  expect(caret).toBe(expected)
})

test('a misspelled modifier is underlined at the word of it', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await expect(field).toBeEnabled({ timeout: 90_000 })

  await field.fill('define room {\n  wall arx ALICIAROOM_MUR01 fit-xy\n}\n')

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

  await expect(field).toBeEnabled({ timeout: 90_000 })

  const source =
    'define door\n  floor arx jorge-[stone].jpg\n  wall arx jorge-[stone].jpg\n  ceiling arx jorge-[stone].jpg\n}\n\nroom add 500 300 500 door\n'

  await field.fill(source)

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

  await expect(field).toBeEnabled({ timeout: 90_000 })

  const source = 'define room {\n  wall arx ALICIAROOM_MUR01 fit-xy\n  wall arx ALICIAROOM_MUR01 barmi\n}\n'

  await field.fill(source)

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

  await expect(field).toBeEnabled({ timeout: 90_000 })

  // the caret on the second line: its number is stronger, the first one is not
  await field.evaluate((node) => {
    const textarea = node as HTMLTextAreaElement
    const lines = textarea.value.split('\n')
    const start = (lines[0]?.length ?? 0) + 1

    textarea.focus()
    textarea.setSelectionRange(start, start)
    textarea.dispatchEvent(new Event('select'))
  })

  async function activeNumbers(): Promise<string[]> {
    return await page.evaluate(() => {
      return [...globalThis.document.querySelectorAll('[data-widget-kind="rooms-editor"] .number.is-active')].map(
        (element) => {
          return (element.textContent ?? '').trim()
        },
      )
    })
  }

  expect(await activeNumbers()).toEqual(['2'])

  // the faint lines of the row: its top and bottom, as tall as the line, from the end of its text
  const caret = await page.evaluate(() => {
    const widget = globalThis.document.querySelector('[data-widget-kind="rooms-editor"]')
    const line = widget?.querySelector('.caret-line')
    const numbers = widget?.querySelector('.numbers')
    const fieldElement = widget?.querySelector('textarea')

    if (
      line === null ||
      line === undefined ||
      numbers === null ||
      numbers === undefined ||
      fieldElement === null ||
      fieldElement === undefined
    ) {
      return undefined
    }

    const lineBox = line.getBoundingClientRect()
    const numbersBox = numbers.getBoundingClientRect()
    const lineHeight = Number.parseFloat(globalThis.getComputedStyle(fieldElement).lineHeight)

    return {
      top: lineBox.top,
      height: lineBox.height,
      left: lineBox.left,
      expectedTop: numbersBox.top + lineHeight,
      lineHeight,
    }
  })

  expect(caret).toBeDefined()
  expect(Math.abs((caret?.top ?? 0) - (caret?.expectedTop ?? 10_000))).toBeLessThanOrEqual(1)
  expect(Math.abs((caret?.height ?? 0) - (caret?.lineHeight ?? 0))).toBeLessThanOrEqual(1)

  // a selection of the second and the third line: both numbers are stronger
  await field.evaluate((node) => {
    const textarea = node as HTMLTextAreaElement
    const lines = textarea.value.split('\n')
    const starts = [0]

    for (const line of lines.slice(0, -1)) {
      starts.push((starts.at(-1) ?? 0) + line.length + 1)
    }

    const from = starts[1] ?? 0
    const to = (starts[2] ?? 0) + (lines[2]?.length ?? 0)

    textarea.focus()
    textarea.setSelectionRange(from, to)
    textarea.dispatchEvent(new Event('select'))
  })

  expect(await activeNumbers()).toEqual(['2', '3'])
})

test('hovering an underlined word opens a fixed popup of its message', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await page.keyboard.press('F7')

  const field = sourceField(page)

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill('curse save bbcourse\n')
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

  await expect(field).toBeEnabled({ timeout: 90_000 })
  await field.fill(`$height = 100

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
`)

  // the source is a level: no underlined word, no mark of a line, and the footer counts the text
  await expect(dialog.locator('footer')).toContainText('lines,')
  await expect(dialog.locator('.segment-error')).toHaveCount(0)
  await expect(dialog.locator('.diagnostic-dot')).toHaveCount(0)
})
