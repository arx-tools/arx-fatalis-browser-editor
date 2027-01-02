import { expect, test } from '@playwright/test'
import {
  layoutWithSelectionInspector,
  lockPointer,
  readPose,
  seedLayout,
  waitForLevel,
  writePose,
} from './support/editor.ts'

/**
 * The smoke test of the shell: the editor opens in a real browser, the dock is built and the browser
 * reports no error while it happens.
 *
 * @remarks
 * It is the first test of the suite, the frame the others hang on: the level is not waited for, so the
 * test does not depend on the download of the level files. Every further scenario (the layout editor,
 * the picker, the camera form, the widgets) comes after it, one file per area of the editor.
 *
 * The page is the plain start (no map, no data dir): the shell is what it tests, and a fixture data dir would make the
 * editor probe the folder for the textures of the level, whose 404s are console errors (2026-11-23, the e2e fixture).
 */
test('the shell opens with the default layout', async ({ page }) => {
  const consoleErrors: string[] = []

  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text())
    }
  })
  page.on('pageerror', (error) => {
    consoleErrors.push(String(error))
  })

  await page.goto('/')

  // the header is the sign that the shell mounted at all
  await expect(page.getByText('Arx Fatalis Editor')).toBeVisible()

  // the default layout is the viewer: the walkable view, the plan and the numbers of the renderer beside it, the
  // minimap under them and the keys on the left
  await expect(page.locator('.lm-DockPanel-widget')).toHaveCount(6)

  for (const kind of ['3d-view', 'fixed-view', 'render-performance', 'minimap', 'keyboard-shortcuts', 'clipboard']) {
    await expect(page.locator(`.lm-DockPanel-widget[data-widget-kind="${kind}"]`)).toBeVisible()
  }

  expect(consoleErrors).toEqual([])
})

/**
 * The brand of the header gives its room to the middle of the bar on a narrow window.
 *
 * @remarks
 * The version, the mark of the source and the tip jar sit in the brand, and the middle of the bar (the level, the folder,
 * the export) needs the room first: below 1510 the brand keeps the title, the language selector and the version, and the
 * dots between the gone parts go with them, so no separator is left hanging (2026-11-14, the owner). The divider between
 * the tools of the widgets and the presets is on at every width.
 */
test('the header keeps the title and the version on a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 1450, height: 850 })
  await page.goto('/')

  const brand = page.locator('header .brand')

  await expect(brand.locator('.version')).toBeVisible()
  await expect(brand.locator('.version')).toContainText('v')
  await expect(brand.locator('.build')).toHaveCount(0)
  await expect(brand.locator('.source')).toBeHidden()
  await expect(brand.locator('.support')).toBeHidden()
  // the two dots of the brand: after the version and after the mark of the source
  await expect(brand.locator('.dot')).toHaveCount(2)
  await expect(brand.locator('.dot').first()).toBeHidden()

  // the middle of the bar is what the brand gave the room to, and the divider of the right side is there
  await expect(page.locator('header .levels')).toBeVisible()
  await expect(page.locator('header .WidgetManager .dot')).toBeVisible()

  await page.setViewportSize({ width: 1631, height: 850 })

  await expect(brand.locator('.source')).toBeVisible()
  await expect(brand.locator('.support')).toBeVisible()
  await expect(brand.locator('.dot').first()).toBeVisible()
})

/**
 * The pointer lock walks the camera with the keys, and the movement stops when they are released.
 *
 * @remarks
 * The walk is a chain of animation frames of its own (`frameLoop.ts`): a request for a frame that replaces a pending
 * one would cancel that chain, and the camera would stand still under the lock (2026-11-19, the owner: the keys worked
 * up to the release of the fix of the frozen views). The test is the one the unit tests of the camera controls can not
 * be: they call `update` by hand, and the broken part was the loop that calls it.
 */
test('the pointer lock walks the camera with the keys', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, layoutWithSelectionInspector())
  await page.goto('/')

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  const spawn = await readPose(page)

  await lockPointer(page, view)
  await writePose(page, spawn)

  const before = await readPose(page)

  // the walk forward: the keys, and the frames the locked loop draws
  await page.keyboard.down('w')
  await page.waitForTimeout(600)
  await page.keyboard.up('w')
  await page.waitForTimeout(200)

  const walked = await readPose(page)

  expect([walked.x, walked.z]).not.toEqual([before.x, before.z])

  // the keys are up: the camera stands still again
  await page.waitForTimeout(300)

  const rested = await readPose(page)

  expect([rested.x, rested.z]).toEqual([walked.x, walked.z])
})

/**
 * The lock lets the pointer go before the change event, and the last mouse move of the freed cursor can still turn the
 * camera.
 *
 * @remarks
 * The video of TODO 505 shows the jump at the frame the help modal opens: F1 releases the lock, and Firefox sends
 * one more mousemove while three's `PointerLockControls` still says it is locked. The movement here is the one the jump
 * of the video adds up to.
 */
test('the camera ignores the last mouse move of the pointer lock', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, layoutWithSelectionInspector())
  await page.goto('/?map=blank-flat')

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  const spawn = await readPose(page)

  await lockPointer(page, view)
  await writePose(page, spawn)
  await page.waitForTimeout(200)

  const before = await readPose(page)

  await view.evaluate(() => {
    const movement = new MouseEvent('mousemove', { bubbles: true, cancelable: true })

    Object.defineProperties(movement, {
      movementX: { value: 50 },
      movementY: { value: 0 },
    })
    globalThis.document.dispatchEvent(movement)
  })
  await page.waitForTimeout(100)

  const turned = await readPose(page)

  expect(turned.yaw).not.toBe(before.yaw)

  // the browser delivers the Escape keydown before the lock goes: the mouse look is already off when the warp arrives
  await view.evaluate(() => {
    globalThis.document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }),
    )

    const movement = new MouseEvent('mousemove', { bubbles: true, cancelable: true })

    Object.defineProperties(movement, {
      movementX: { value: -11 },
      movementY: { value: 219 },
    })
    globalThis.document.dispatchEvent(movement)
  })
  await page.waitForTimeout(300)

  const escaped = await readPose(page)

  expect([escaped.pitch, escaped.yaw]).toEqual([turned.pitch, turned.yaw])

  await view.evaluate(() => {
    globalThis.document.exitPointerLock()

    const movement = new MouseEvent('mousemove', { bubbles: true, cancelable: true })

    Object.defineProperties(movement, {
      movementX: { value: -11 },
      movementY: { value: 219 },
    })
    globalThis.document.dispatchEvent(movement)
  })
  await page.waitForTimeout(300)

  const after = await readPose(page)

  expect([after.pitch, after.yaw]).toEqual([turned.pitch, turned.yaw])
})

/**
 * Firefox does not deliver Escape while the pointer is locked: its warp mousemove arrives before the
 * `pointerlockchange`, while the lock still names the canvas. The unlock has to roll that movement back.
 */
test('the camera rolls back the mouse move that arrives before the lock exit', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the pointer lock of the walkable view needs chromium here')
  test.setTimeout(120_000)

  await seedLayout(page, layoutWithSelectionInspector())
  await page.goto('/?map=blank-flat')

  const view = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await expect(view).toBeVisible()
  await waitForLevel(page)

  const spawn = await readPose(page)

  await lockPointer(page, view)
  await writePose(page, spawn)
  await page.waitForTimeout(200)

  const before = await readPose(page)

  await view.evaluate(() => {
    const movement = new MouseEvent('mousemove', { bubbles: true, cancelable: true })

    Object.defineProperties(movement, {
      movementX: { value: -11 },
      movementY: { value: 219 },
    })
    globalThis.document.dispatchEvent(movement)

    // the recentering of the browser before the unlock event: a zero move that must not replace the snapshot of the
    // movement above
    const recenter = new MouseEvent('mousemove', { bubbles: true, cancelable: true })

    globalThis.document.dispatchEvent(recenter)
    globalThis.document.exitPointerLock()
  })
  await page.waitForTimeout(300)

  const after = await readPose(page)

  expect([after.pitch, after.yaw]).toEqual([before.pitch, before.yaw])
})
