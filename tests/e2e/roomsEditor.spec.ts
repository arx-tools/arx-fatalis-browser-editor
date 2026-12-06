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

  // a source with a problem leaves the level as it was, and the footer says what is wrong with it
  await field.fill('room add oops\n')

  await expect(page.locator('[data-widget-kind="rooms-editor"] footer')).toContainText('is not valid')
  expect(await statOf(page, 'Total faces')).toBe(25)
  expect(await statOf(page, 'Lights')).toBe(1)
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
  await field.fill(`define box {
  floor custom jorge-[stone].jpg
  wall custom jorge-[stone].jpg
  ceiling custom jorge-[stone].jpg
}

room add 300 400 300 box
room add 300 400 300 box x++
`)

  // the two rooms have 66 faces each, and the two sides of the shared wall are out: 132 - 24
  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 10_000 },
    )
    .toBe(108)

  const rows = page.locator('[data-widget-kind="room-inspector"] li.room')

  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('54 faces')
  await expect(rows.nth(1)).toContainText('54 faces')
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

  // the field keeps the focus and the preset still switches: the function key is not a character, so the layout is
  // not a hostage of the editor (the flush of the widget writes the text before it goes)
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
