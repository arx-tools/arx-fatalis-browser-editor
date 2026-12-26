import { expect, test } from '@playwright/test'
import {
  editorUrl,
  litPixels,
  nextFrames,
  screenshotDifference,
  seedLightingProfile,
  waitForLayoutSettled,
} from './support/editor.ts'

/**
 * The lighting controls: the `Lighter` preset carries them, and the profile of the bake is a fact of the browser.
 *
 * @remarks
 * The profile is written into the local storage by the store of the lighting, and a reload has to find it again: the
 * author picks one and the next map starts with the same light. The bake itself is the generator's (the widget is the
 * door), so the test reads the storage and the select, not the palette.
 */
test('the Lighter preset brings the lighting controls, and the profile stays in the browser', async ({ page }) => {
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')

  await expect(controls).toBeVisible()

  const select = controls.locator('select')

  await expect(select).toHaveValue('Arx')
  await expect(select.locator('option')).toHaveText(['Arx', 'Realistic', 'Flat', 'Texture Rainbow'])

  await select.selectOption('Realistic')

  // the store writes the profile into the storage: the value is the JSON of the string
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('lightingProfile')
      })
    })
    .toBe('"Realistic"')

  await page.reload()
  await waitForLayoutSettled(page)

  await expect(page.locator('[data-widget-kind="lighting-controls"]')).toBeVisible()
  await expect(page.locator('[data-widget-kind="lighting-controls"] select')).toHaveValue('Realistic')
})

/**
 * The lighting tree starts under the Lighting Profile.
 *
 * @remarks
 * The profile is the root, and every other lighting row after it is a child. The light markers moved to the Light
 * Inspector: the lighting controls no longer carry that eye.
 */
test('the lighting profile is the root of the lighting tree', async ({ page }) => {
  await seedLightingProfile(page, 'Flat')
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')
  const profile = await controls.locator('label[for="lighting-profile"] .caption-text').boundingBox()
  const luminosity = await controls.locator('label[for="flat-luminosity"] .caption-text').boundingBox()

  await expect(controls.locator('.lights-field')).toHaveCount(0)
  expect(profile).not.toBeNull()
  expect(luminosity).not.toBeNull()
  expect((luminosity?.x ?? 0) - (profile?.x ?? 0)).toBeGreaterThan(10)
})

/**
 * The particles stay indented under the dynamic lights when the flat shading switch is not there.
 *
 * @remarks
 * A profile that reads the lights shows the flat shading switch, while the Flat and Texture Rainbow profiles hide it.
 * The particle row keeps its second indent either way; the tree branch may not have the top-level stem to draw.
 */
test('the particles stay under the dynamic lights without the flat shading switch', async ({ page }) => {
  await seedLightingProfile(page, 'Flat')
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')

  await expect(controls.locator('#flat-normals')).toHaveCount(0)
  await expect(controls.locator('#particles')).toBeVisible()

  const dynamic = await controls.locator('label[for="dynamic-lights"] .caption-text').boundingBox()
  const particles = await controls.locator('label[for="particles"] .caption-text').boundingBox()

  expect(dynamic).not.toBeNull()
  expect(particles).not.toBeNull()
  expect((particles?.x ?? 0) - (dynamic?.x ?? 0)).toBeGreaterThan(10)
})

/**
 * The disabled particle row dims its label and its own branch, while the shared stem toward the flat normals stays lit.
 */
test('only the particle branch dims while the dynamic lights are off', async ({ page }) => {
  await seedLightingProfile(page, 'Realistic')
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')
  const particleRow = controls.locator('.field.is-disabled')

  await expect(particleRow).toHaveCount(1)
  await expect(controls.locator('#particles')).toBeDisabled()

  const ownBranch = await particleRow.locator('.particles-branch').evaluate((branch) => {
    return getComputedStyle(branch).opacity
  })
  const sharedStem = await particleRow.locator('.TreeBranch:not(.particles-branch)').evaluate((branch) => {
    const caption = branch.closest('.caption')
    let captionOpacity = '1'

    if (caption !== null) {
      captionOpacity = getComputedStyle(caption).opacity
    }

    return { opacity: getComputedStyle(branch).opacity, captionOpacity }
  })

  expect(ownBranch).toBe('0.45')
  expect(sharedStem).toEqual({ opacity: '1', captionOpacity: '1' })
})

/**
 * The settings widgets of the same column start their controls at the same x.
 *
 * @remarks
 * The label and the control split the row in half: the labels may be indented by the tree, the control
 * column is one line across the widgets. The Editor preset carries the snapping and anchor controls, the Lighter
 * preset the lighting and normals controls.
 */
test('the settings widgets start their controls at the same x', async ({ page }) => {
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: /^Editor/ }).click()
  await waitForLayoutSettled(page)

  const edit = page.locator('[data-widget-kind="edit-settings"]')
  const anchor = page.locator('[data-widget-kind="anchor-controls"]')
  const editControl = await edit.getByRole('button', { name: 'Translate snapping' }).boundingBox()
  const anchorControl = await anchor.getByRole('button', { name: 'Anchors' }).boundingBox()

  expect(editControl).not.toBeNull()
  expect(anchorControl).not.toBeNull()
  expect(editControl?.x).toBeCloseTo(anchorControl?.x ?? 0, 1)

  // the longest caption takes half of the row, and the label fits in it without clipping
  const snapField = edit.locator('.FieldLabel', { hasText: 'Translate snapping (hotkey: Shift)' })
  const snapCaption = snapField.locator('.caption')
  const fieldBox = await snapField.boundingBox()
  const captionBox = await snapCaption.boundingBox()

  expect(fieldBox).not.toBeNull()
  expect(captionBox).not.toBeNull()
  expect(captionBox?.width).toBeCloseTo(((fieldBox?.width ?? 0) - 8) / 2, 1)
  expect(
    await snapCaption.evaluate((node) => {
      return node.scrollWidth - node.clientWidth
    }),
  ).toBeLessThanOrEqual(0)

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const lighting = page.locator('[data-widget-kind="lighting-controls"]')
  const normals = page.locator('[data-widget-kind="normals-controls"]')
  const lightingControl = await lighting.locator('select').boundingBox()
  const normalsControl = await normals.getByRole('button', { name: 'Normals', exact: true }).boundingBox()

  expect(lightingControl).not.toBeNull()
  expect(normalsControl).not.toBeNull()
  expect(lightingControl?.x).toBeCloseTo(normalsControl?.x ?? 0, 1)
})

test('the flat shading switch stays with the browser', async ({ page }) => {
  await seedLightingProfile(page, 'Arx')
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')
  const toggle = controls.getByRole('button', { name: 'Flat shading' })

  await expect(controls.locator('label[for="flat-normals"]')).toHaveText('Flat shading')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('flatNormals')
      })
    })
    .toBe('true')

  await page.reload()
  await waitForLayoutSettled(page)

  await expect(
    page.locator('[data-widget-kind="lighting-controls"]').getByRole('button', { name: 'Flat shading' }),
  ).toHaveAttribute('aria-pressed', 'true')
})

/**
 * The flat shading power switch says that it affects the export.
 */
test('the flat shading switch names the export in its tooltip', async ({ page }) => {
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const flat = page.locator('[data-widget-kind="lighting-controls"]').getByRole('button', { name: 'Flat shading' })

  await flat.hover()
  await expect(page.locator('.v-popper--theme-tooltip .v-popper__inner:visible')).toContainText('Affects the export.')
})

/**
 * The picker lists the categories side by side.
 *
 * @remarks
 * The list of the kinds grew longer than a squeezed window is tall, so the three categories (rendering, controls, info)
 * are the three columns of the popup, each one a list of its own.
 */
test('the picker lists the widgets in three equal columns', async ({ page }) => {
  await page.goto(editorUrl())

  await page.locator('button[aria-label="Add a widget"]').click()

  const columns = await page.locator('.WidgetPicker .group').evaluateAll((groups) => {
    return groups.map((group) => {
      const box = group.getBoundingClientRect()

      return { x: Math.round(box.x), width: Math.round(box.width) }
    })
  })

  expect(columns.length).toBe(3)
  expect(columns[0]?.x).toBeLessThan(columns[1]?.x ?? 0)
  expect(columns[1]?.x).toBeLessThan(columns[2]?.x ?? 0)
  expect(
    new Set(
      columns.map((column) => {
        return column.width
      }),
    ).size,
  ).toBe(1)
})

/**
 * The flat profile: the slider under the dropdown, and the value it keeps.
 *
 * @remarks
 * The slider is only there for the flat light (0 is dark, 1 is the brightest, in steps of 0.1), and its value is a fact
 * of the browser like the profile: the next visit starts with the same gray.
 */
test('the flat profile brings a luminosity slider, and the value stays', async ({ page }) => {
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')

  await controls.locator('select').selectOption('Flat')

  const slider = controls.locator('input[type="range"]')

  await expect(slider).toBeVisible()
  await expect(slider).toHaveValue('0.7')

  await slider.evaluate((element) => {
    if (element instanceof HTMLInputElement) {
      element.value = '0.3'
      element.dispatchEvent(new Event('input', { bubbles: true }))
    }
  })

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('flatLuminosity')
      })
    })
    .toBe('0.3')

  await page.reload()
  await waitForLayoutSettled(page)

  await expect(page.locator('[data-widget-kind="lighting-controls"] select')).toHaveValue('Flat')
  await expect(page.locator('[data-widget-kind="lighting-controls"] input[type="range"]')).toHaveValue('0.3')
})

/**
 * The flat light reads out as a percentage, and the readout keeps the slider in place.
 *
 * @remarks
 * The range is 0..1 in steps of 0.1, so the readout is a whole percent: 0.7 is 70%. Its field has one width for every
 * value, because the readout shares the row with the slider: a field that grows with its number (0% is narrower than
 * 100%) would slide the slider under the hand of the author while the light is dragged.
 */
test('the flat light reads out as a percentage of a fixed width', async ({ page }) => {
  await seedLightingProfile(page, 'Flat')
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')
  const slider = controls.locator('input[type="range"]')
  const readout = controls.locator('.value')

  await expect(readout).toHaveText('70%')

  async function setSlider(value: string): Promise<void> {
    await slider.evaluate((element, next) => {
      if (element instanceof HTMLInputElement) {
        element.value = next
        element.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }, value)
  }

  await setSlider('0')

  await expect(readout).toHaveText('0%')

  const atDarkest = await slider.boundingBox()

  await setSlider('1')

  await expect(readout).toHaveText('100%')

  const atBrightest = await slider.boundingBox()

  expect(atDarkest?.x).toBe(atBrightest?.x)
})

/**
 * The fields of the lighting controls start at the same column, and the rows fit the height of the Lighter preset.
 *
 * @remarks
 * The caption sits beside the control (2026-11-18): the profile row and the luminosity row start at the same x, after
 * the captions, and the content of the widget fits the height the preset locks, so the caption of the profile is not cut
 * at the top (the 253). The switch of the static lights is only there for the profiles that read the lights (2026-11-22),
 * so the flat profile shows three rows in a box of 130.
 */
test('the fields start at the same column, and the rows fit the Lighter preset', async ({ page }) => {
  await seedLightingProfile(page, 'Flat')
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')

  await expect(controls).toBeVisible()

  const boxes = await controls.evaluate((widget) => {
    const profileRow = widget.querySelector<HTMLElement>(':scope .field:not(.flat-field) .row')
    const flatRow = widget.querySelector<HTMLElement>(':scope .flat-field .row')
    const caption = widget.querySelector<HTMLElement>('.caption')

    if (profileRow === null || flatRow === null || caption === null) {
      throw new Error('The lighting controls have no field to compare.')
    }

    const widgetBox = widget.getBoundingClientRect()
    const captionBox = caption.getBoundingClientRect()

    return {
      profileLeft: Math.round(profileRow.getBoundingClientRect().left),
      flatLeft: Math.round(flatRow.getBoundingClientRect().left),
      captionTop: Math.round(captionBox.top),
      captionBottom: Math.round(captionBox.bottom),
      widgetTop: Math.round(widgetBox.top),
      widgetBottom: Math.round(widgetBox.bottom),
      scrollHeight: widget.scrollHeight,
      clientHeight: widget.clientHeight,
    }
  })

  // the captions take a fixed column, so the controls start at the same x
  expect(boxes.profileLeft).toBe(boxes.flatLeft)

  // the caption is inside the widget: no part of it is cut at the top or the bottom
  expect(boxes.captionTop).toBeGreaterThanOrEqual(boxes.widgetTop)
  expect(boxes.captionBottom).toBeLessThanOrEqual(boxes.widgetBottom)

  // the content fits the locked height, so the widget does not need its scrollbar
  expect(boxes.scrollHeight).toBeLessThanOrEqual(boxes.clientHeight + 1)
})

/**
 * The throbber of the bake turns in place, beside the dropdown.
 *
 * @remarks
 * The mark is absolute, so its hidden copy does not move the dropdown off the middle of the widget: its place is held by
 * the translate of its transform. An animation that writes only a rotation into that same property drops the translate,
 * and the mark slides down while it should turn. The animation is paused and walked through, so the test sees the
 * corners of the turn, not whatever frame the machine happened to catch.
 */
test('the throbber of the bake turns in place', async ({ page }) => {
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')

  await expect(controls).toBeVisible()

  const offsets = await controls.evaluate((widget) => {
    const spin = widget.querySelector<HTMLElement>('.spin')
    const select = widget.querySelector<HTMLElement>('select')

    if (spin === null || select === null) {
      throw new Error('The lighting controls have no throbber.')
    }

    // the class the store puts on the mark while the bake runs: the style is what this test is about
    spin.classList.add('is-baking')

    const animation = spin.getAnimations()[0]

    if (animation === undefined) {
      throw new Error('The throbber has no animation.')
    }

    animation.pause()

    const offsetsInPixels: number[] = []

    for (const time of [0, 225, 450, 675]) {
      animation.currentTime = time

      const mark = spin.getBoundingClientRect()
      const field = select.getBoundingClientRect()
      const markCenter = (mark.top + mark.bottom) / 2
      const fieldCenter = (field.top + field.bottom) / 2

      offsetsInPixels.push(markCenter - fieldCenter)
    }

    animation.play()

    return offsetsInPixels
  })

  for (const offset of offsets) {
    expect(Math.abs(offset)).toBeLessThan(1)
  }

  // the mark stands in the label column, left of the select, so the select can keep the full control column
  const gapToSelect = await controls.evaluate((widget) => {
    const spin = widget.querySelector<HTMLElement>('.spin')
    const select = widget.querySelector<HTMLElement>('select')

    if (spin === null || select === null) {
      throw new Error('The lighting controls have no throbber.')
    }

    return spin.getBoundingClientRect().right - select.getBoundingClientRect().left
  })

  expect(gapToSelect).toBeLessThan(0)
})

/**
 * The `Texture Rainbow` profile draws the level with the color of its containers.
 *
 * @remarks
 * The profile multiplies its palette with the texture of the face, and the textures of the game are dark, so the color
 * came out muddy (2026-11-20, the owner). The material keeps a third of the texture under the color (2026-11-22),
 * which is a fragment shader of its own: a shader the renderer can not compile draws nothing, and the console says so,
 * so the test reads the picture and the console together.
 */
test('the Texture Rainbow draws the level with the color of its containers', async ({ page }) => {
  const errors: string[] = []

  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text())
    }
  })

  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')
  const select = controls.locator('select')

  await select.selectOption('TextureRainbow')
  await expect(select).toHaveValue('TextureRainbow')

  await nextFrames(page, 3)

  // the palette of the profile colors every face: the view is not the gray the flat profile leaves, and not black
  const stage = page.locator('[data-widget-kind="3d-view"] canvas.stage')
  const lit = await litPixels(stage)

  expect(lit).toBeGreaterThan(1000)
  expect(
    errors.filter((text) => {
      return /three|shader/iu.test(text)
    }),
  ).toEqual([])
})

/**
 * The switch of the static lights belongs to the profiles that read the lights.
 *
 * @remarks
 * The `Flat` and the `Texture Rainbow` profiles draw a light of their own, so the static switch would take away nothing
 * there: it is off the widget, and the slider is the light of the level (2026-11-22, the owner). The profiles that read
 * the lights keep the switch and have no slider.
 */
test('the switch of the static lights is only there for the profiles that read the lights', async ({ page }) => {
  await seedLightingProfile(page, 'Flat')
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')
  const select = controls.locator('select')

  await expect(select).toHaveValue('Flat')
  await expect(controls.locator('#static-lights')).toHaveCount(0)
  await expect(controls.locator('#flat-luminosity')).toBeVisible()

  await select.selectOption('TextureRainbow')

  // the rainbow has a light of its own, and the slider starts at the 70% of the default
  await expect(controls.locator('#static-lights')).toHaveCount(0)
  await expect(controls.locator('#rainbow-luminosity')).toBeVisible()
  await expect(controls.locator('.value')).toHaveText('70%')

  await select.selectOption('Arx')

  await expect(select).toHaveValue('Arx')
  await expect(controls.locator('#static-lights')).toHaveCount(1)
  await expect(controls.locator('input[type="range"]')).toHaveCount(0)
})

/**
 * The luminosity of the rainbow darkens the colors of the level.
 *
 * @remarks
 * The profile bakes a hue per texture container at the value of the slider: a step of the slider is a step of the light
 * of the whole level, without a role for the lights of the map (2026-11-22, the owner).
 */
test('the luminosity of the rainbow darkens the colors of the level', async ({ page }) => {
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')
  const select = controls.locator('select')

  await select.selectOption('TextureRainbow')

  const slider = controls.locator('#rainbow-luminosity')

  await expect(slider).toHaveValue('0.7')

  const stage = page.locator('[data-widget-kind="3d-view"] canvas.stage')

  await nextFrames(page, 3)

  const bright = await stage.screenshot()

  await slider.evaluate((element) => {
    if (element instanceof HTMLInputElement) {
      element.value = '0.3'
      element.dispatchEvent(new Event('input', { bubbles: true }))
    }
  })

  await expect(controls.locator('.value')).toHaveText('30%')
  await nextFrames(page, 5)

  const dark = await stage.screenshot()
  const lit = await screenshotDifference(page, bright, dark)

  // the level is darker, and not a few pixels of it: the whole palette of the profile
  expect(lit.differing).toBeGreaterThan(1000)
  expect(lit.secondSum).toBeLessThan(lit.firstSum)

  // the value is a fact of the author: the next visit comes back with it
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return localStorage.getItem('rainbowLuminosity')
      })
    })
    .toBe('0.3')
})

/**
 * A profile change does not move the controls of the widget.
 *
 * @remarks
 * The dropdown and the slider of the light take one width (2026-11-22, the owner): the profiles that read the lights
 * have no slider, and a dropdown of its own width would move the captions and the controls under the hand of the author.
 */
test('a profile change does not move the controls of the widget', async ({ page }) => {
  await seedLightingProfile(page, 'Flat')
  await page.goto(editorUrl())

  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Lighter' }).click()
  await waitForLayoutSettled(page)

  const controls = page.locator('[data-widget-kind="lighting-controls"]')
  const select = controls.locator('select')

  const flatSelect = await select.boundingBox()
  const sliderRow = await controls.locator('.flat-field .row').boundingBox()

  // the dropdown is as wide as the row of the slider and its readout
  expect(flatSelect?.width).toBe(sliderRow?.width)

  await select.selectOption('Arx')

  await expect(controls.locator('#static-lights')).toHaveCount(1)

  const arxSelect = await select.boundingBox()

  // the profile without the slider keeps the place of the dropdown, and the width of it
  expect(arxSelect?.x).toBeCloseTo(flatSelect?.x ?? 0, 1)
  expect(arxSelect?.width).toBeCloseTo(flatSelect?.width ?? 0, 1)
})
