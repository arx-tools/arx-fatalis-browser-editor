import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  choosePreset,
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
import { SMALL_SOURCE, sourceField, presetName, visibleNumbersOf } from './support/roomsEditor.ts'

test.setTimeout(120_000)

test('hovering an underlined word opens a fixed popup of its message', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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
  await choosePreset(page, 'Viewer')

  await expect(page.locator('[data-widget-kind="rooms-editor"]')).toHaveCount(0)

  await choosePreset(page, '.rooms Editor')
  await waitForRoomsEditor(page)

  await expect(page.locator('[data-widget-kind="rooms-editor"] .cm-foldPlaceholder')).toHaveText('...')
})

test('the field offers the commands of the line, the variables and the definitions', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  await choosePreset(page, '.rooms Editor')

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

  // the Lighter preset puts another layout on the dock, and the .rooms Editor preset brings the .rooms editor back
  await page.evaluate(() => {
    const active = globalThis.document.activeElement as HTMLElement | null

    active?.blur()
  })
  await choosePreset(page, 'Lighter')

  await expect
    .poll(async () => {
      return await presetName(page)
    })
    .toBe('Lighter')

  await choosePreset(page, '.rooms Editor')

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

test('the source of a level of the files survives a map switch', async ({ page }) => {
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

  // the level of the files is left for the flat blank map: the blank map is already at its own source, so the reset
  // has nothing to do there and the button is off
  await maps.selectOption('blank:flat')

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(121)
  await expect(page.locator('[data-widget-kind="rooms-editor"] .reset-source')).toBeDisabled()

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
  await expect(reset).toBeDisabled()

  await setSourceOf(field, SMALL_SOURCE)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBeGreaterThan(facesBefore ?? 0)
  await expect(reset).toBeEnabled()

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
  await expect(reset).toBeDisabled()
})

test('the Tab of the completion list takes the choice, and the Tab of the field indents the line', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await page.goto('/?map=blank-flat')

  await choosePreset(page, '.rooms Editor')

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
