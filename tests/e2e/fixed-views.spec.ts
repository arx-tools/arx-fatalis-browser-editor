import { expect, test, type Locator, type Page } from '@playwright/test'
import { flexSizes, type LayoutNode } from '../../src/editor/modules/layout/layoutNode.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { editorUrl, seedLayout, waitForLevel } from './support/editor.ts'

/**
 * The six directions of the fixed views.
 */
const VIEWS = ['top', 'bottom', 'front', 'back', 'left', 'right'] as const

/**
 * The layout the test starts with: the walkable view (the fixed view moves its camera), the statistics (the level is on
 * when it shows the numbers), the entity list (its player row jumps the camera to the spawn) and one fixed view.
 *
 * @remarks
 * The fixed view takes the right half of the window, so a click lands in it, and the assertions about where the marker
 * sits mean the same thing in every direction the dropdown shows.
 */
const fixedViewsLayout: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: flexSizes(0.55, 0.45),
  children: [
    {
      type: 'split',
      orientation: 'vertical',
      sizes: flexSizes(0.55, 0.15, 0.3),
      children: [
        { type: 'widget', kind: WIDGET_KINDS.view3d },
        { type: 'widget', kind: WIDGET_KINDS.mapStatistics },
        { type: 'widget', kind: WIDGET_KINDS.entityList },
      ],
    },
    { type: 'widget', kind: WIDGET_KINDS.fixedView },
  ],
}

/**
 * A layout with two instances of the same fixed view kind.
 */
const twoFixedViewsLayout: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: flexSizes(0.5, 0.5),
  children: [
    { type: 'widget', kind: WIDGET_KINDS.fixedView },
    { type: 'widget', kind: WIDGET_KINDS.fixedView, instance: 'fixed-view#2' },
  ],
}

/**
 * A point of the page.
 */
type Point = {
  /**
   * The distance from the left edge.
   */
  readonly x: number
  /**
   * The distance from the top edge.
   */
  readonly y: number
}

/**
 * The widget of the fixed view.
 *
 * @param page The page to read.
 *
 * @returns The node of the widget in the dock.
 */
function viewOf(page: Page): Locator {
  return page.locator(`.lm-DockPanel-widget[data-widget-kind="${WIDGET_KINDS.fixedView}"]`)
}

/**
 * The canvas of the fixed view.
 *
 * @param page The page to read.
 *
 * @returns The element the pointer goes to.
 */
function canvasOf(page: Page): Locator {
  return viewOf(page).locator('canvas.stage')
}

/**
 * The zoom the view writes into its corner.
 *
 * @param page The page to read.
 *
 * @returns The zoom as a number, read from the label (`2.1×` gives `2.1`).
 */
async function zoomOf(page: Page): Promise<number> {
  const text = await viewOf(page).locator('.zoom').textContent()

  return Number((text ?? '0').replace('×', ''))
}

/**
 * The center of the camera marker of the fixed view.
 *
 * @param page The page to read.
 *
 * @returns The center in the pixels of the page, or `undefined` while the marker is not shown.
 */
async function markerCenterOf(page: Page): Promise<Point | undefined> {
  const mark = viewOf(page).locator('.camera-mark')

  // the marker is an `svg` that is not in the document when there is nothing to mark (a pose, a level)
  if ((await mark.count()) === 0) {
    return undefined
  }

  const box = await mark.boundingBox()

  if (box === null) {
    return undefined
  }

  const halfWidth = box.width / 2
  const halfHeight = box.height / 2

  return { x: box.x + halfWidth, y: box.y + halfHeight }
}

/**
 * Reads the position the camera has.
 *
 * @remarks
 * The numbers are the readout of the walkable view: the pose the camera store holds, which is the one the drag writes
 * and the camera form reads. The url carries the same pose behind a 150 ms throttle, and a read of it right after a
 * gesture could carry the position of the gesture before it (2026-11-26: the linear mapping of a drag failed on a
 * loaded machine this way).
 *
 * @param page The page to read.
 *
 * @returns The three numbers of the position, or an empty list while the readout has none.
 */
async function positionOf(page: Page): Promise<number[]> {
  const text = (await page.locator('[data-widget-kind="3d-view"] .hud').textContent()) ?? ''
  const match = /position\s+(?<x>-?\d+(?:\.\d+)?)\s+(?<y>-?\d+(?:\.\d+)?)\s+(?<z>-?\d+(?:\.\d+)?)/u.exec(text)

  if (match?.groups === undefined) {
    return []
  }

  return [Number(match.groups.x), Number(match.groups.y), Number(match.groups.z)]
}

/**
 * Waits until the camera has another position than the one in the argument.
 *
 * @param page The page to watch.
 * @param before The position the camera had.
 */
async function expectPositionChange(page: Page, before: readonly number[]): Promise<void> {
  await expect
    .poll(
      async () => {
        return await positionOf(page)
      },
      { timeout: 5000 },
    )
    .not.toEqual(before)
}

/**
 * A point of the canvas, given as a share of its size.
 *
 * @param canvas The canvas to read.
 * @param alongX Where the point is, from the left edge (0..1).
 * @param alongY Where the point is, from the top edge (0..1).
 *
 * @returns The point in the pixels of the page.
 */
async function pointOf(canvas: Locator, alongX: number, alongY: number): Promise<Point> {
  const box = await canvas.boundingBox()

  if (box === null) {
    throw new Error('the canvas has no box')
  }

  const x = box.width * alongX
  const y = box.height * alongY

  return { x: box.x + x, y: box.y + y }
}

/**
 * The center of a canvas.
 *
 * @param canvas The canvas to read.
 *
 * @returns The center in the pixels of the page.
 */
async function centerOf(canvas: Locator): Promise<Point> {
  return await pointOf(canvas, 0.5, 0.5)
}

/**
 * Zooms the fixed view with the wheel of the pointer.
 *
 * @param page The page to turn the wheel on.
 * @param steps How many units the wheel turns: negative turns the zoom up, positive down.
 */
async function wheel(page: Page, steps: number): Promise<void> {
  const center = await centerOf(canvasOf(page))

  await page.mouse.move(center.x, center.y)
  await page.mouse.wheel(0, steps)
  await page.waitForTimeout(200)
}

/**
 * Chooses a direction of the fixed view in its dropdown.
 *
 * @param page The page to change.
 * @param mode The direction to show.
 */
async function chooseView(page: Page, mode: string): Promise<void> {
  const select = viewOf(page).locator('.direction select')

  await select.selectOption(mode)
  await expect(select).toHaveValue(mode)
  await page.waitForTimeout(250)
}

/**
 * Opens the page on the layout of the fixed view, with the level on.
 *
 * @param page The page to prepare.
 */
async function openTheViews(page: Page): Promise<void> {
  test.setTimeout(120_000)

  await seedLayout(page, fixedViewsLayout)
  await page.goto(editorUrl())
  await waitForLevel(page)

  await chooseView(page, 'top')

  // the fixed view needs the level and a pose: its marker is the sign of both
  await expect
    .poll(
      async () => {
        return await markerCenterOf(page)
      },
      { timeout: 10_000 },
    )
    .not.toBeUndefined()
}

/**
 * Puts the camera back on the spawn through the jump button of the player row.
 *
 * @param page The page to drive.
 */
async function jumpToPlayer(page: Page): Promise<void> {
  const list = page.locator('[data-widget-kind="entity-list"]')
  const playerRow = list.locator('.player-row')

  if ((await playerRow.count()) === 0) {
    await list.locator('.AccordionRow', { hasText: 'Player' }).locator('.head').first().click()
  }

  await playerRow.locator('.jump').click()
}

test('the dropdown switches the fixed view direction, and the choice survives a reload', async ({ page }) => {
  await openTheViews(page)

  const select = viewOf(page).locator('.direction select')

  await expect(select).toHaveValue('top')
  await expect(select.locator('option')).toHaveText(['Top', 'Bottom', 'Front', 'Back', 'Left', 'Right'])
  await chooseView(page, 'left')

  await page.reload()
  await waitForLevel(page)

  await expect(viewOf(page).locator('.direction select')).toHaveValue('left')
})

test('two fixed views of one kind keep their own direction and state', async ({ page }) => {
  test.setTimeout(120_000)

  await seedLayout(page, twoFixedViewsLayout)
  await page.goto(editorUrl())

  const first = page.locator('.lm-DockPanel-widget[data-widget-instance="fixed-view"]')
  const second = page.locator('.lm-DockPanel-widget[data-widget-instance="fixed-view#2"]')

  await expect(first).toHaveCount(1)
  await expect(second).toHaveCount(1)

  const firstSelect = first.locator('.direction select')
  const secondSelect = second.locator('.direction select')

  await expect(firstSelect).toHaveValue('top')
  await expect(secondSelect).toHaveValue('top')
  await firstSelect.selectOption('left')
  await secondSelect.selectOption('right')
  await expect(firstSelect).toHaveValue('left')
  await expect(secondSelect).toHaveValue('right')

  await page.reload()

  await expect(page.locator('.lm-DockPanel-widget[data-widget-instance="fixed-view"] .direction select')).toHaveValue(
    'left',
  )
  await expect(page.locator('.lm-DockPanel-widget[data-widget-instance="fixed-view#2"] .direction select')).toHaveValue(
    'right',
  )
})

test('the fixed view zooms with the wheel in every direction, and comes back to the framed view', async ({ page }) => {
  await openTheViews(page)

  for (const mode of VIEWS) {
    await chooseView(page, mode)
    expect(await zoomOf(page)).toBe(1)

    await wheel(page, -500)

    const zoomed = await zoomOf(page)

    expect(zoomed).toBeGreaterThan(1.5)
    expect(zoomed).toBeLessThanOrEqual(20)

    // the wheel back is the inverse of the wheel in, and the clamp holds the framed view at 1
    await wheel(page, 500)

    expect(await zoomOf(page)).toBe(1)

    await wheel(page, 5000)

    expect(await zoomOf(page)).toBe(1)
  }
})

test('a click at the framed view puts the marker under the pointer, and moves the camera', async ({ page }) => {
  await openTheViews(page)

  for (const mode of VIEWS) {
    await chooseView(page, mode)
    const before = await positionOf(page)
    const point = await pointOf(canvasOf(page), 0.4, 0.45)

    await page.mouse.click(point.x, point.y)
    await expectPositionChange(page, before)

    const marker = await markerCenterOf(page)

    // the pointer is read on the plane of the walkable camera, so the marker lands where the pointer is
    expect(Math.abs((marker?.x ?? 0) - point.x)).toBeLessThanOrEqual(2)
    expect(Math.abs((marker?.y ?? 0) - point.y)).toBeLessThanOrEqual(2)
  }
})

test('a click outside the level moves the camera too', async ({ page }) => {
  await openTheViews(page)

  for (const mode of ['top', 'left'] as const) {
    await chooseView(page, mode)
    const before = await positionOf(page)
    const point = await pointOf(canvasOf(page), 0.08, 0.08)

    await page.mouse.click(point.x, point.y)
    await expectPositionChange(page, before)

    const marker = await markerCenterOf(page)

    // the plane of the view has no end: the corner of the canvas is a place as well, and the marker is there
    expect(Math.abs((marker?.x ?? 0) - point.x)).toBeLessThanOrEqual(2)
    expect(Math.abs((marker?.y ?? 0) - point.y)).toBeLessThanOrEqual(2)
  }
})

test('a drag at the framed view follows the pointer, and the mapping is linear', async ({ page }) => {
  await openTheViews(page)

  const canvas = canvasOf(page)
  const start = await pointOf(canvas, 0.3, 0.4)
  const middle = await pointOf(canvas, 0.4, 0.4)
  const end = await pointOf(canvas, 0.5, 0.4)

  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.waitForTimeout(300)

  const pressed = await positionOf(page)

  await page.mouse.move(middle.x, middle.y, { steps: 5 })
  await page.waitForTimeout(300)

  const atMiddle = await positionOf(page)
  const atMiddleMarker = await markerCenterOf(page)

  await page.mouse.move(end.x, end.y, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(300)

  const atEnd = await positionOf(page)
  const atEndMarker = await markerCenterOf(page)

  // the pointer follows the drag: the marker is where the pointer is, without a raycast in the way
  expect(Math.abs((atMiddleMarker?.x ?? 0) - middle.x)).toBeLessThanOrEqual(2)
  expect(Math.abs((atEndMarker?.x ?? 0) - end.x)).toBeLessThanOrEqual(2)

  // the drag is the 2D offset on the plane, so the same pixel distance is the same world distance: the
  // position at the middle sits halfway between the press and the end (within a tenth of the whole move)
  for (const axis of [0, 1, 2]) {
    const from = pressed[axis] ?? 0
    const to = atEnd[axis] ?? 0
    const reached = atMiddle[axis] ?? 0
    const halfway = (from + to) / 2
    const whole = Math.abs(to - from)

    // a plan view keeps the height (the depth axis of the direction): that axis does not move, and there is
    // nothing to be halfway on
    if (whole === 0) {
      continue
    }

    expect(Math.abs(reached - halfway)).toBeLessThan(whole / 10)
  }
})

test('a click lands under the pointer in a landscape and in a portrait view', async ({ page }) => {
  await openTheViews(page)
  await chooseView(page, 'left')

  // the aspect ratio of a widget changes with the dock, and the framing of a direction depends on it: the
  // mapping from the pixel to the plane of the camera has to hold in both shapes
  for (const size of [
    { width: 1631, height: 850 },
    { width: 900, height: 1100 },
  ]) {
    await page.setViewportSize(size)
    await page.waitForTimeout(600)

    const before = await positionOf(page)
    const point = await pointOf(canvasOf(page), 0.35, 0.6)

    await page.mouse.click(point.x, point.y)
    await expectPositionChange(page, before)

    const marker = await markerCenterOf(page)

    expect(Math.abs((marker?.x ?? 0) - point.x)).toBeLessThanOrEqual(2)
    expect(Math.abs((marker?.y ?? 0) - point.y)).toBeLessThanOrEqual(2)
  }
})

test('the player jump moves the marker in the fixed view', async ({ page }) => {
  await openTheViews(page)

  // the player jump first puts the camera on the spawn, so the comparison has a known pose
  await jumpToPlayer(page)
  await page.waitForTimeout(700)

  const spawnMarker = await markerCenterOf(page)
  const point = await pointOf(canvasOf(page), 0.3, 0.6)

  await page.mouse.click(point.x, point.y)
  await page.waitForTimeout(500)

  const clickedMarker = await markerCenterOf(page)

  expect(clickedMarker).toBeDefined()
  expect(Math.abs((clickedMarker?.x ?? 0) - point.x)).toBeLessThanOrEqual(2)

  // the player jump puts the camera back on the spawn: the marker follows the pose into every view
  await jumpToPlayer(page)
  await page.waitForTimeout(700)

  const backMarker = await markerCenterOf(page)

  expect(backMarker).toBeDefined()
  expect(Math.abs((backMarker?.x ?? 0) - (spawnMarker?.x ?? 0))).toBeLessThanOrEqual(2)
  expect(Math.abs((backMarker?.y ?? 0) - (spawnMarker?.y ?? 0))).toBeLessThanOrEqual(2)
})

test('a zoomed view is a magnifier: the click moves the camera, and the marker stays in the middle', async ({
  page,
}) => {
  await openTheViews(page)

  await wheel(page, -1200)

  expect(await zoomOf(page)).toBeGreaterThan(3)

  const canvas = canvasOf(page)
  const center = await centerOf(canvas)
  const before = await positionOf(page)
  const point = await pointOf(canvas, 0.3, 0.35)

  await page.mouse.click(point.x, point.y)
  await expectPositionChange(page, before)

  // the zoomed view is framed again around the camera: the marker lands in the middle of the canvas
  const marker = await markerCenterOf(page)

  expect(Math.abs((marker?.x ?? 0) - center.x)).toBeLessThanOrEqual(2)
  expect(Math.abs((marker?.y ?? 0) - center.y)).toBeLessThanOrEqual(2)

  // the click still goes somewhere: the canvas keeps the crosshair, framed or zoomed
  const cursor = await canvas.evaluate((element) => {
    return getComputedStyle(element).cursor
  })

  expect(cursor).toBe('crosshair')
})

test('a drag pans a zoomed view, and a jump re-frames it', async ({ page }) => {
  await openTheViews(page)

  // the player jump sets the spawn, then a click of the fixed view moves the camera away, so the jump at the end has
  // a camera to move
  await jumpToPlayer(page)
  await page.waitForTimeout(500)

  const canvas = canvasOf(page)
  const away = await pointOf(canvas, 0.3, 0.35)
  const beforeAway = await positionOf(page)

  await page.mouse.click(away.x, away.y)
  await expectPositionChange(page, beforeAway)
  await page.waitForTimeout(500)

  await wheel(page, -1200)

  const start = await pointOf(canvas, 0.4, 0.4)
  const center = await centerOf(canvas)
  const before = await positionOf(page)

  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 60, start.y + 40, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(500)

  // the drag pans the zoomed picture, and the walkable camera stays where it stood
  expect(await positionOf(page)).toEqual(before)

  const marker = await markerCenterOf(page)

  expect(Math.abs((marker?.x ?? 0) - center.x)).toBeGreaterThan(20)
  expect(Math.abs((marker?.y ?? 0) - center.y)).toBeGreaterThan(20)

  // a jump moves the camera, and the zoomed view follows it: the picture of the level changes, and the marker
  // stays in the middle (this is what makes a zoomed view a magnifier of the camera, not of the level)
  const pictureBefore = await canvas.screenshot()

  await jumpToPlayer(page)
  await page.waitForTimeout(800)

  const pictureAfter = await canvas.screenshot()

  expect(pictureAfter.equals(pictureBefore)).toBe(false)

  const movedMarker = await markerCenterOf(page)

  expect(Math.abs((movedMarker?.x ?? 0) - center.x)).toBeLessThanOrEqual(2)
  expect(Math.abs((movedMarker?.y ?? 0) - center.y)).toBeLessThanOrEqual(2)
})
