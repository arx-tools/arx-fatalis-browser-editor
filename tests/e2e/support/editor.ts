import type { Buffer } from 'node:buffer'
import { expect, type Locator, type Page } from '@playwright/test'
import { factoryPresets } from '../../../src/editor/modules/layout/layoutPresets.ts'
import { factorySignatureOf } from '../../../src/editor/modules/layout/layoutHistory.ts'
import { layoutEquals, type LayoutNode } from '../../../src/editor/modules/layout/layoutNode.ts'
import { WIDGET_KINDS } from '../../../src/editor/modules/layout/widgetKinds.ts'
import { mapSlugOf } from '../../../src/editor/modules/level/source/maps/mapId.ts'
import { testLayout } from '../../support/layouts.ts'
import { LEVEL_FIXTURE_DIR } from './levelFixture.ts'

/**
 * Starts the page with the given layout on the dock.
 *
 * @remarks
 * The editor reads its layout back from the storage, so a test that wants a widget the default layout does not
 * have (the camera form of the `editor` preset, the inspector) writes the layout before the page runs. It has to
 * be an init script: the app writes its own layout back from a debounce, so a write after the load can lose the
 * race (measured, see the note about the layout in the context of the e2e).
 *
 * @param page The page to prepare.
 * @param layout The tree to put into the storage: the presets are exported by the editor, so a test can name
 * the one it wants instead of spelling it out.
 */
/**
 * The original level the e2e opens.
 *
 * @remarks
 * The editor starts with the level the owner of the project is looking at (it is a temporary constant), and that one
 * can be a big level: level 1 is 58 963 faces, level 8 is 1 277, and the whole run is about twice as fast on the
 * small one (measured: 1.8 minutes against 50 seconds). Nothing in a spec depends on which level it is — the numbers
 * are read from the page — so the tests ask for the small one.
 *
 * The level comes from the fixture data dir of the run ({@link LEVEL_FIXTURE_DIR}): a level of the game is a map of
 * the list, and a map opens only from the data dir (2026-11-23, the owner: the old level parameter of the url is gone).
 */
export const E2E_LEVEL = 8

/**
 * The url of the editor on a level of the game, from the fixture data dir of the run.
 *
 * @remarks
 * The fixture holds the levels of `./levelFixture.ts`: a spec that needs another level than {@link E2E_LEVEL} names it
 * here, and the setup of the run wrote its three files into the folder.
 *
 * @param level The number of the level.
 *
 * @returns The url of the editor, without the host.
 */
export function editorUrlForLevel(level: number): string {
  const map = mapSlugOf(`arx:${String(level)}`)

  return `/?map=${map}&dataDir=${encodeURIComponent(LEVEL_FIXTURE_DIR)}`
}

/**
 * The url the e2e opens: the editor, on the level of {@link E2E_LEVEL}, from the fixture data dir of the run.
 *
 * @returns The url of the editor, without the host.
 */
export function editorUrl(): string {
  return editorUrlForLevel(E2E_LEVEL)
}

/**
 * Puts a layout into the storage the editor reads at start: the active preset, and the history of that preset.
 *
 * @remarks
 * Every layout carries its **own** history now: the seeded tree is the only state of the preset it belongs to (its
 * factory tree when the tree is one of them, the `Editor` otherwise — a test that builds its own tree works on the
 * editor preset).
 *
 * @param page The page to prepare.
 * @param layout The tree the editor should start with.
 */
export async function seedLayout(page: Page, layout: LayoutNode): Promise<void> {
  const preset =
    factoryPresets.find((candidate) => {
      return layoutEquals(candidate.layout, layout)
    })?.id ?? 'editor'
  // the value the storage holds carries the signature of the factory the build has: a test tree that is not the factory
  // tree is still a state of this dock, and the editor reads it as one
  const histories = { [preset]: { states: [layout], index: 0, factory: factorySignatureOf(preset) } }

  await page.addInitScript(
    (seeded: { preset: string; histories: unknown }) => {
      // a navigation (a reload included) runs this script again: the layout of the editor is only seeded when there is
      // none, so a test that reloads keeps what the editor wrote in the first round
      if (localStorage.getItem('layoutPreset') !== null) {
        return
      }

      localStorage.clear()
      localStorage.setItem('layoutPreset', JSON.stringify(seeded.preset))
      localStorage.setItem('layoutHistories', JSON.stringify(seeded.histories))
    },
    { preset, histories },
  )
}

/**
 * Seeds the export grid of the view for the next navigation.
 *
 * @remarks
 * The export grid is a view preference in the storage: a test that wants the tile selection instead of the model face
 * of a `.rooms` source asks for the grid before the page opens. It has to follow {@link seedLayout}, because the layout
 * of the test clears the storage first.
 *
 * @param page The page to prepare.
 * @param visible Whether the grid view is on.
 */
export async function seedExportGrid(page: Page, visible: boolean): Promise<void> {
  await page.addInitScript((value: boolean) => {
    if (value) {
      localStorage.setItem('exportGridVisible', 'true')
      return
    }

    localStorage.setItem('exportGridVisible', 'false')
  }, visible)
}

/**
 * Seeds the profile of the lighting the editor opens with.
 *
 * @remarks
 * The profile is a fact of the browser, and its default is the flat one. A test that drives the static light layer (the
 * switch, the palette of the export, the markers of the lights) needs a profile that reads the lights: the flat and the
 * rainbow ones have a light of their own, and they hide the static lights (2026-11-22, the owner). The call goes after
 * {@link seedLayout}, whose script clears the storage.
 *
 * @param page The page to prepare.
 * @param profile The profile the editor opens with, `Arx` by default.
 */
export async function seedLightingProfile(page: Page, profile = 'Arx'): Promise<void> {
  await page.addInitScript((value: string) => {
    localStorage.setItem('lightingProfile', JSON.stringify(value))
  }, profile)
}

/**
 * Reads the value of a row of an info widget.
 *
 * @remarks
 * The rows are a `dt`/`dd` pair per line: the label is what a test knows, the index of the row is not.
 *
 * @param page The page to read.
 * @param kind The kind of the widget, like `map-statistics`.
 * @param label The text of the cell on the left of the row.
 *
 * @returns The text of the value next to the label, an empty string when the widget has no such row.
 */
export async function rowOf(page: Page, kind: string, label: string): Promise<string> {
  // the row in one round trip: a poll asks for it again and again, and each call of the protocol is a wait on the main
  // thread of a page that draws a level
  const text = await page.evaluate(
    ({ kind: widgetKind, label: wanted }) => {
      const widget = [...globalThis.document.querySelectorAll<HTMLElement>('[data-widget-kind]')].find((node) => {
        return node.dataset.widgetKind === widgetKind
      })

      if (widget === undefined) {
        return ''
      }

      const terms = [...widget.querySelectorAll('dt')]
      const index = terms.findIndex((cell) => {
        return cell.textContent === wanted
      })

      if (index === -1) {
        return ''
      }

      return widget.querySelectorAll('dd')[index]?.textContent ?? ''
    },
    { kind, label },
  )

  return text
}

/**
 * Opens the import dialog of the header.
 *
 * @param page The page to drive.
 *
 * @returns The dialog, ready for the sections inside it.
 */
export async function openImportDialog(page: Page): Promise<Locator> {
  await page.locator('header button[aria-label="Import"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Import"]')

  await expect(dialog).toBeVisible()

  return dialog
}

/**
 * Opens a zip through the import dialog of the header.
 *
 * @remarks
 * The browser does not let a script choose a file, so the button only presses the input: the chooser event is what the
 * test waits for, and the files it hands over are the ones the level comes from.
 *
 * @param page The page to drive.
 * @param name The name the browser shows for the file.
 * @param content The bytes of the zip.
 */
export async function openZip(page: Page, name: string, content: Buffer): Promise<void> {
  const dialog = await openImportDialog(page)
  const chooser = page.waitForEvent('filechooser')

  await dialog.locator('.ImportArchive .choose').click()

  const fileChooser = await chooser

  await fileChooser.setFiles({ name, mimeType: 'application/zip', buffer: content })

  await expect(dialog.locator('.ImportArchive .file-name')).toHaveText(name)
  await dialog.getByRole('button', { name: 'Open level' }).click()
}

/**
 * The value of a row of the map statistics, as a number.
 *
 * @param page The page to read.
 * @param label The text of the cell on the left of the row.
 *
 * @returns The number the row shows, or `undefined` while the row still shows the pending dots.
 */
export async function statOf(page: Page, label: string): Promise<number | undefined> {
  const text = await rowOf(page, WIDGET_KINDS.mapStatistics, label)

  if (/^\s*…\s*$/u.test(text)) {
    return undefined
  }

  return Number(text.replaceAll(/\s/gu, ''))
}

/**
 * Reads the value of a row of an accordion (the entity list, the selection inspector).
 *
 * @param page The page to read.
 * @param kind The kind of the widget.
 * @param label The label of the row.
 *
 * @returns The text of the value next to the label, an empty string when the widget has no such row or the row shows no
 * value.
 */
export async function accordionValueOf(page: Page, kind: string, label: string): Promise<string> {
  return await page.evaluate(
    ({ kind: widgetKind, label: wanted }) => {
      const widget = [...globalThis.document.querySelectorAll<HTMLElement>('[data-widget-kind]')].find((node) => {
        return node.dataset.widgetKind === widgetKind
      })

      if (widget === undefined) {
        return ''
      }

      const rows = [...widget.querySelectorAll<HTMLElement>('.AccordionRow')]
      const row = rows.find((node) => {
        return node.querySelector('.label')?.textContent === wanted
      })

      return row?.querySelector('.value')?.textContent ?? ''
    },
    { kind, label },
  )
}

/**
 * How many faces the selection holds, as the selection inspector shows it.
 *
 * @remarks
 * The count moved out of the statistics with the texture round: the selection is what the selection inspector is about,
 * so the tests read it there (the layout they seed has the widget on the dock, see {@link painterLayout}).
 *
 * @param page The page to read.
 *
 * @returns The number of the selected faces, or `undefined` before the widget is on the screen.
 */
export async function selectionCount(page: Page): Promise<number | undefined> {
  const value = await accordionValueOf(page, WIDGET_KINDS.selectionInspector, 'Face Indices')
  const text = value.trim()

  if (text === '') {
    return undefined
  }

  return Number(text.replaceAll(/\s/gu, ''))
}

/**
 * Renames the kinds of a layout tree.
 *
 * @param layout The tree to walk.
 * @param renames The kinds to swap, by the kind they have in the tree.
 *
 * @returns The tree, with the kinds of `renames` in the place of the ones they replace.
 */
export function renameKinds(layout: LayoutNode, renames: Readonly<Record<string, string>>): LayoutNode {
  if (layout.type === 'empty') {
    return layout
  }

  if (layout.type === 'widget') {
    return { type: 'widget', kind: renames[layout.kind] ?? layout.kind }
  }

  return {
    ...layout,
    children: layout.children.map((child) => {
      return renameKinds(child, renames)
    }),
  }
}

/**
 * The editor preset, which carries the selection inspector since 2026-11-09.
 *
 * @remarks
 * The count of the selected faces lives in the selection inspector (see {@link selectionCount}), and the owner put it on
 * the factory `Editor` itself: the row under the undo and redo takes what the locks leave, so a test that selects faces
 * reads it there and seeds the preset as it is.
 *
 * @returns The tree to put into the storage.
 */
export function layoutWithSelectionInspector(): LayoutNode {
  return testLayout
}

/**
 * The editor preset with the Clipboard Inspector on the dock.
 *
 * @remarks
 * The clipboard takes the row of the polygon inspector: the test of the copy and the paste reads what the clipboard
 * holds, and nothing in it reads the inspector of one face (TODO 303).
 *
 * @returns The tree to put into the storage.
 */
export function layoutWithClipboard(): LayoutNode {
  return renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.clipboard })
}

/**
 * The editor preset with the key table on the dock.
 *
 * @remarks
 * The keys are not in the factory `Editor` any more (2026-11-09): the polygon inspector gives its row to them, so a test
 * that drives the help of the history (its undo, redo and reset buttons) has the table on the screen. The camera form,
 * the jump and the statistics stay where the preset puts them.
 *
 * @returns The tree to put into the storage.
 */
export function layoutWithTheKeys(): LayoutNode {
  return renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.keyboardShortcuts })
}

/**
 * The editor preset with the texture list on the dock.
 *
 * @remarks
 * The texture list takes the row of the polygon inspector: a test that paints faces needs the list and the selection
 * inspector, and nothing in it reads the inspector of one face.
 *
 * @returns The tree to put into the storage.
 */
export function painterLayout(): LayoutNode {
  return renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.textures })
}

/**
 * The layout of a test of the uv mapper: the selected face in the row of the undo, the uv mapper in the room the
 * selection inspector leaves.
 *
 * @remarks
 * The mapper needs a tall widget: the square it draws shrinks with the box, and a corner of it has to stay inside the
 * widget for the drag of the test. The selection inspector is only read for the count of the selected faces, so the 60
 * pixel row carries it.
 *
 * @returns The tree to put into the storage.
 */
export function uvLayout(): LayoutNode {
  return renameKinds(testLayout, {
    [WIDGET_KINDS.undoRedo]: WIDGET_KINDS.selectionInspector,
    [WIDGET_KINDS.selectionInspector]: WIDGET_KINDS.uvMapper,
  })
}

/**
 * Waits until the level is on, and gives the value of a row of the statistics.
 *
 * @remarks
 * The statistics is the signal the editor gives when the level is ready: its rows show the pending dots until
 * the mesh is built, so a number there means the level is on. The timeout is long because the level is
 * downloaded (see the note in the spec of the deletion about why it comes over the network).
 *
 * @param page The page to read.
 * @param label The row to read, `Total faces` by default.
 *
 * @returns The number the row shows.
 */
export async function waitForLevel(page: Page, label = 'Total faces'): Promise<number> {
  await expect
    .poll(
      async () => {
        return await statOf(page, label)
      },
      { timeout: 90_000 },
    )
    .toBeGreaterThan(0)

  const value = await statOf(page, label)

  if (value === undefined) {
    throw new Error(`the level is not on: ${label} still shows the pending dots`)
  }

  // the level is covered until its baked light is on the mesh: the tests of the view start when the cover is gone
  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 60_000 })

  return value
}

/**
 * Lets the page draw a few frames.
 *
 * @remarks
 * The editor draws on the animation frames, and a pick, a relayout or a paint that the input of the moment set off lands
 * in the next one or two. A fixed sleep is a guess at the length of that (the first tests waited 400 ms here); two
 * frames are the length the browser itself takes, and a gesture that changes nothing emits no event to wait for, which
 * is why the frames are the condition. The view renders on every frame, so a browser that is asked for a frame answers.
 *
 * @param page The page to wait in.
 * @param count How many frames to let the page draw.
 */
export async function nextFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(async (frames) => {
    const view = globalThis

    for (let index = 0; index < frames; index++) {
      await new Promise<void>((resolve) => {
        view.requestAnimationFrame(() => {
          resolve()
        })
      })
    }
  }, count)
}

/**
 * Waits for the loading cover of the level to go away.
 *
 * @remarks
 * The cover is over the whole page until the paint of the level is done, and that paint **publishes the textures of the
 * level**: a texture dropped into the list before it is gone with the custom group the publish starts again, and the
 * list falls back to the placeholder (2026-11-29, the `textures` spec). A spec without the statistics widget has no
 * other signal of the load, so it waits on the cover itself. The two frames come first: the cover renders on the tick
 * after the mount of the app, and a check before it would see no cover at all and read a loading level as open.
 *
 * @param page The page to wait for.
 */
export async function waitForLoadingCover(page: Page): Promise<void> {
  await nextFrames(page)

  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 60_000 })
}

/**
 * Takes the pointer lock, with a real click in the middle of the walkable view.
 *
 * @remarks
 * The lock is what the walkable view needs before it reads a gesture at all, and only a real click asks the
 * browser for it. The first click locks and selects nothing: the press still finds the pointer free.
 *
 * @param page The page to click.
 * @param view The canvas of the walkable view.
 */
export async function lockPointer(page: Page, view: Locator): Promise<void> {
  const box = await view.boundingBox()

  if (box === null) {
    throw new Error('the view has no box')
  }

  // the click goes to the lower left corner, away from the middle of the view: the move gizmo of a selection stands in
  // the middle, and a click on its plane would grab it (and nudge the selection) instead of locking the camera
  await page.mouse.click(box.x + 20, box.y + box.height - 20)

  // the browser grants the lock after the click: a press that follows asks the camera controls for the lock, and a
  // gesture under a lock that has not arrived yet selects nothing (measured under the load of the whole suite, 2026-11-23)
  await expect
    .poll(
      async () => {
        return await page.evaluate(() => {
          const { document } = globalThis

          return document.pointerLockElement !== null
        })
      },
      { timeout: 5000 },
    )
    .toBe(true)
}

/**
 * How far above the handle of the selection gizmo the green arrow is pressed, in pixels.
 *
 * @remarks
 * The gizmo draws with a size of its own on the screen, so the arrow is at a steady place: the picker of it is a wide
 * tube along the axis, and this is well inside it on a canvas of any height this widget takes.
 */
const ARROW_ABOVE_HANDLE = 60

/**
 * The projected handle of the common selection gizmo, in the coordinates of the page.
 *
 * @remarks
 * The handle of the selection follows the camera on a point of the selection, while the box and the pivot stand at the
 * center of the box of the whole selection. The arrows and rings are drawn at the handle, so a test that presses one of
 * them reads the place of the handle and adds the offset of the arrow it wants.
 *
 * @param view The canvas of the walkable view.
 *
 * @returns The point of the handle, in the coordinates of the page.
 */
export async function gizmoHandlePoint(view: Locator): Promise<{ readonly x: number; readonly y: number }> {
  const box = await view.boundingBox()

  if (box === null) {
    throw new Error('the view has no box')
  }

  const point = await view.evaluate((node) => {
    const canvas = node as HTMLCanvasElement & {
      readonly __arxViewScene?: {
        getObjectByName: (name: string) =>
          | {
              readonly position: {
                readonly clone: () => {
                  readonly project: (camera: unknown) => { readonly x: number; readonly y: number }
                }
              }
            }
          | undefined
      }
      readonly __arxViewCamera?: unknown
    }
    const proxy = canvas.__arxViewScene?.getObjectByName('selection-gizmo-proxy')
    const camera = canvas.__arxViewCamera

    if (proxy === undefined || camera === undefined) {
      return undefined
    }

    const projected = proxy.position.clone().project(camera)

    return {
      x: (projected.x + 1) * canvas.clientWidth * 0.5,
      y: (1 - projected.y) * canvas.clientHeight * 0.5,
    }
  })

  if (point === undefined) {
    throw new TypeError('the view has no selection gizmo')
  }

  return { x: box.x + point.x, y: box.y + point.y }
}

/**
 * The point of a walkable view the green arrow of the selection gizmo is pressed at.
 *
 * @remarks
 * The arrows and rings of the gizmo stand at the handle, and the arrows reach out of it. The picker of an arrow is a
 * generous tube along the axis (wider than the drawn arrow), so a press this far above the projected handle grabs the
 * green one, whatever the widget is sized to (2026-12-16, the common gizmo).
 *
 * @param view The canvas of the walkable view.
 *
 * @returns The point, in the coordinates of the page.
 */
export async function gizmoArrowPoint(view: Locator): Promise<{ readonly x: number; readonly y: number }> {
  const handle = await gizmoHandlePoint(view)

  return { x: handle.x, y: handle.y - ARROW_ABOVE_HANDLE }
}

/**
 * What a gesture of the walkable view does.
 */
export type SelectionGesture = {
  /**
   * Adds to the selection instead of starting a new one.
   */
  readonly shift?: boolean
  /**
   * Takes away from the selection.
   */
  readonly ctrl?: boolean
  /**
   * How many clicks the gesture holds: two of them and a double click make the area click.
   */
  readonly clicks?: number
}

/**
 * Clicks the crosshair of the walkable view.
 *
 * @remarks
 * The events are dispatched by the page, not by playwright, and the pointer lock is the reason. Chromium moves
 * the cursor into the middle of the element it locked, while a real mouse event from playwright carries the
 * absolute coordinates of the test: every real click therefore reports a movement of several hundred pixels,
 * the camera turns, and the crosshair is no longer on the face the test picked. The events here reach the same
 * listeners of the editor (the `mousedown`, `mouseup` and `dblclick` of the document, bubbling up from the
 * canvas) and the same pick, without a movement — so the camera stands still and the same face stays under the
 * crosshair. The lock itself has to come from a real click, see {@link lockPointer}.
 *
 * The mode of the gesture comes from the modifiers of the event (`selectionModeOf` reads them off the click),
 * so the flags here decide it: `shift` adds, `ctrl` removes, and nothing starts a new selection.
 *
 * @param view The canvas of the walkable view.
 * @param gesture The modifiers of the gesture, and how many clicks it holds.
 */
export async function clickCrosshair(view: Locator, gesture: SelectionGesture = {}): Promise<void> {
  await view.evaluate((canvas, given) => {
    const box = canvas.getBoundingClientRect()
    const halfWidth = box.width / 2
    const halfHeight = box.height / 2
    const place = { clientX: box.left + halfWidth, clientY: box.top + halfHeight }

    function make(type: string): MouseEvent {
      return new MouseEvent(type, {
        ...place,
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: 1,
        shiftKey: given.shift === true,
        ctrlKey: given.ctrl === true,
      })
    }

    const clicks = given.clicks ?? 1

    for (let index = 0; index < clicks; index = index + 1) {
      canvas.dispatchEvent(make('mousedown'))
      canvas.dispatchEvent(make('mouseup'))
    }

    if (clicks > 1) {
      canvas.dispatchEvent(make('dblclick'))
    }
  }, gesture)

  // the press and the pick run on the next frame, and the widget that follows the selection a tick later: three frames
  // are the length of that (a gesture that changes nothing emits no event to wait for)
  await nextFrames(view.page(), 3)
}

/**
 * Presses the crosshair until the selection grows, and gives the count it took.
 *
 * @remarks
 * A press after a programmatic camera move (a pose written into the form, a turn) can land before the view and the
 * triangle map of a cut geometry are in step, and such a press selects nothing. The gesture is the same one every time,
 * so the press is repeated until it lands: the test it runs is about the cut geometry, not about the frame of a press
 * (measured under the load of the whole suite, 2026-11-23).
 *
 * @param page The page to drive.
 * @param view The canvas of the walkable view.
 * @param timeout The longest the press is tried, in milliseconds.
 *
 * @returns The number of selected faces.
 */
export async function clickCrosshairUntilSelected(page: Page, view: Locator, timeout = 10_000): Promise<number> {
  await expect
    .poll(
      async () => {
        await clickCrosshair(view)

        return await selectionCount(page)
      },
      { timeout, intervals: [200, 400, 800, 1200] },
    )
    .toBeGreaterThan(0)

  return (await selectionCount(page)) ?? 0
}

/**
 * The six fields of the camera form, in the order the widget shows them.
 */
const CAMERA_FIELDS = ['x', 'y', 'z', 'pitch', 'yaw', 'roll'] as const

/**
 * The text of the six fields of the camera form.
 */
export type CameraPoseFields = Record<(typeof CAMERA_FIELDS)[number], string>

/**
 * Opens the Presets menu and chooses a layout by its label.
 *
 * @param page The page to change.
 * @param label The exact name of the preset row.
 */
export async function choosePreset(page: Page, label: string): Promise<void> {
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu').getByRole('button', { name: label, exact: true }).click()
}

/**
 * Waits for the boxes of the dock to settle.
 *
 * @remarks
 * A preset, a lock, a drag or a reset moves the widgets of the dock in one or two frames, and a test that asserts a
 * geometry reads the boxes of the moment: the wait ends when two frames in a row give the same boxes (a widget of a
 * resizing dock moves by more than a pixel), and a dock that keeps moving is waited for at most a second and a half. The
 * first tests slept a fixed 600-900 ms here, which is both slower than the dock and a guess at the frames of a loaded
 * machine. A caller that needs the **new** tree first waits for it (the count or the name of the preset), and then for
 * the boxes: this wait says "the dock stands still", not "the dock is done".
 *
 * @param page The page to wait in.
 */
export async function waitForLayoutSettled(page: Page): Promise<void> {
  await page.waitForFunction(
    async () => {
      const { document, requestAnimationFrame } = globalThis

      /**
       * Reads the boxes of the widgets of the dock as one text.
       *
       * @returns The boxes, rounded to the pixels.
       */
      function boxesOf(): string {
        return [...document.querySelectorAll('.lm-DockPanel-widget')]
          .map((node) => {
            const box = node.getBoundingClientRect()
            const numbers = [box.x, box.y, box.width, box.height].map((value) => {
              return String(Math.round(value))
            })

            return numbers.join(':')
          })
          .join(' ')
      }

      /**
       * Waits for a frame, so the dock has drawn what it did.
       *
       * @returns Nothing, when the frame is over.
       */
      async function nextFrame(): Promise<void> {
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            resolve()
          })
        })
      }

      let previous = ''

      for (let round = 0; round < 90; round++) {
        const current = boxesOf()

        if (current === previous) {
          return true
        }

        previous = current
        await nextFrame()
      }

      return false
    },
    undefined,
    { timeout: 5000 },
  )
}

/**
 * Waits for the camera store to take a position, as the url of the editor carries it.
 *
 * @remarks
 * The text of the camera form reaches the store of the camera through a debounce, so a test that clicks a button right
 * after {@link writePose} can read the camera of a moment before it (measured: the export of the settings wrote the
 * spawn of the level instead of the pose of the test). The url is the mirror of the store, and the position of it is the
 * signal. It is for a position the page does **not** already carry: a link that holds the same numbers hides the write,
 * and the poll would end before the store took it (measured: the first version of this wait flaked on exactly that).
 *
 * @param page The page to wait in.
 * @param position The position the test wrote, as the url carries it.
 */
export async function waitForUrlPose(page: Page, position: readonly number[]): Promise<void> {
  const wanted = position.join(',')

  await expect
    .poll(() => {
      return new URL(page.url()).searchParams.get('position')
    })
    .toBe(wanted)
}

/**
 * Reads the pose the camera form shows.
 *
 * @remarks
 * The form is filled from the camera store, so before the walkable view reports anything it shows the spawn of
 * the level: a test reads it there, and puts it back after a real click turned the camera (see {@link writePose}).
 *
 * @param page The page to read.
 *
 * @returns The text of the six fields.
 */
export async function readPose(page: Page): Promise<CameraPoseFields> {
  // one round trip for the six fields: each `inputValue` is a protocol call of its own, and the tests read the pose
  // before every gesture (a dozen calls of a millisecond each is a rounding error, a hundred of them is not)
  const pose = await page.evaluate(
    (fields: readonly string[]) => {
      const values: Record<string, string> = {}
      const { document } = globalThis

      for (const field of fields) {
        const input = document.querySelector<HTMLInputElement>(`#camera-${field}`)

        if (input !== null) {
          values[field] = input.value
        }
      }

      return values
    },
    [...CAMERA_FIELDS],
  )

  return pose as CameraPoseFields
}

/**
 * Moves the walkable camera by writing its pose into the camera form.
 *
 * @remarks
 * The gesture that takes the pointer lock is a real click, and chromium reports a movement with it (it moves the
 * cursor into the middle of the locked element), so the camera turns: a test that needs a known aim writes the
 * pose back here. The form applies the pose on every input, so the fields are the way in — and a field needs no
 * mouse, which is what a pointer lock takes away. The last field is blurred at the end: a focused input puts the
 * keyboard into its typing mode, where `Delete` and the other keys of the editor do nothing.
 *
 * @param page The page to write into.
 * @param pose The text of the six fields.
 */
export async function writePose(page: Page, pose: CameraPoseFields): Promise<void> {
  // the roll is disabled: the camera has no roll, and a disabled input takes no text. The flags come in one read, so
  // the loop below is the only work of the write
  const enabled = await page.evaluate(
    (fields) => {
      const { document } = globalThis

      return fields.filter((field) => {
        const input = document.querySelector<HTMLInputElement>(`#camera-${field}`)

        return input !== null && !input.disabled
      })
    },
    [...CAMERA_FIELDS],
  )

  for (const field of enabled) {
    await page.locator(`#camera-${field}`).fill(pose[field])
  }

  // every field is blurred, not just the first one: `fill` leaves the last field it wrote focused, and a focused input
  // puts the keyboard into its typing mode, where the keys of the editor do nothing
  await page.evaluate((fields) => {
    const { document } = globalThis

    for (const field of fields) {
      document.querySelector<HTMLInputElement>(`#camera-${field}`)?.blur()
    }
  }, enabled)

  // the pose reaches the view on the input, and the view draws the next frame: the pick of a click after this reads the
  // camera of that frame
  await nextFrames(page, 3)
}

/**
 * Counts the pixels of a canvas that are not the empty background.
 *
 * @param view The canvas to read.
 *
 * @returns The number of lit pixels.
 */
export async function litPixels(view: Locator): Promise<number> {
  // the **page** is shot and cut to the box of the canvas, not the canvas itself: a WebGL buffer without
  // `preserveDrawingBuffer` may be cleared when the element is captured on its own, and the picture would read black
  // (measured: the deletion case read 1208 pixels of a bright floor, 2026-11-23)
  const box = await view.boundingBox()

  if (box === null) {
    throw new Error('the view has no box')
  }

  const shot = await view.page().screenshot({ clip: box })

  return await view.page().evaluate(async (base64) => {
    const image = new Image()

    image.src = `data:image/png;base64,${base64}`
    await image.decode()

    const surface = document.createElement('canvas')

    surface.width = image.width
    surface.height = image.height

    const context = surface.getContext('2d')

    if (context === null) {
      return 0
    }

    context.drawImage(image, 0, 0)

    const { data } = context.getImageData(0, 0, image.width, image.height)
    let count = 0

    for (let index = 0; index < data.length; index = index + 4) {
      if (data[index] + data[index + 1] + data[index + 2] > 90) {
        count = count + 1
      }
    }

    return count
  }, shot.toString('base64'))
}

/**
 * The dotted reading of two screenshots: how many pixels differ, and how bright the two are together.
 *
 * @param page The page the screenshots were taken in: the browser decodes the images.
 * @param first The picture of the level before the change.
 * @param second The picture of it after the change.
 *
 * @returns The count of the pixels that differ, the brightness of both and the largest difference.
 */
export async function screenshotDifference(
  page: Page,
  first: Buffer,
  second: Buffer,
): Promise<{ differing: number; pixels: number; firstSum: number; secondSum: number; peak: number }> {
  return await page.evaluate(
    async ([one, other]) => {
      const view = globalThis
      async function imageOf(base64: string): Promise<ImageData> {
        const image = new view.Image()

        image.src = `data:image/png;base64,${base64}`
        await image.decode()

        const canvas = view.document.createElement('canvas')

        canvas.width = image.width
        canvas.height = image.height

        const context = canvas.getContext('2d')

        if (context === null) {
          throw new Error('the browser gave no canvas to decode the screenshot')
        }

        context.drawImage(image, 0, 0)

        return context.getImageData(0, 0, image.width, image.height)
      }

      const firstImage = await imageOf(one)
      const secondImage = await imageOf(other)
      let differing = 0
      let firstSum = 0
      let secondSum = 0
      let peak = 0

      for (let index = 0; index < firstImage.data.length; index = index + 4) {
        const firstColor = firstImage.data[index] + firstImage.data[index + 1] + firstImage.data[index + 2]
        const secondColor = secondImage.data[index] + secondImage.data[index + 1] + secondImage.data[index + 2]

        firstSum = firstSum + firstColor
        secondSum = secondSum + secondColor

        const difference = Math.abs(firstColor - secondColor)

        if (difference > 6) {
          differing = differing + 1
        }

        if (difference > peak) {
          peak = difference
        }
      }

      return { differing, pixels: firstImage.data.length / 4, firstSum, secondSum, peak }
    },
    [first.toString('base64'), second.toString('base64')],
  )
}

/**
 * Reads the text of a source field.
 *
 * @remarks
 * The tests read and write a source through the helpers of the level, not through the element the editor makes of it:
 * the field is a `textarea` today, and the code editor the `.rooms` and the ASL panels get (TODO 443) changes the element
 * and this helper, not the tests. The element of the field is the one a test finds with its own locator.
 *
 * @param field The element the editor makes of the source.
 *
 * @returns The text of the source.
 */
export async function sourceOf(field: Locator): Promise<string> {
  return await field.evaluate((element) => {
    const editor = (element as { __arxEditorView?: { state: { doc: { toString: () => string } } } }).__arxEditorView

    if (editor !== undefined) {
      return editor.state.doc.toString()
    }

    return (element as HTMLTextAreaElement).value
  })
}

/**
 * Writes the text of a source field, and leaves the caret at the end of it.
 *
 * @param field The element that holds the text of the source.
 * @param text The text to write.
 */
export async function setSourceOf(field: Locator, text: string): Promise<void> {
  await field.evaluate((element, value) => {
    const editor = (
      element as {
        __arxEditorView?: {
          state: { doc: { length: number } }
          dispatch: (spec: unknown) => void
          focus: () => void
        }
      }
    ).__arxEditorView

    if (editor !== undefined) {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: value },
        selection: { anchor: value.length },
      })
      editor.focus()

      return
    }

    const textarea = element as HTMLTextAreaElement

    textarea.value = value
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  }, text)
}

/**
 * Reads the place of the caret in a source field.
 *
 * @param field The field of the source.
 *
 * @returns The offset of the caret from the start of the text.
 */
export async function caretOf(field: Locator): Promise<number> {
  return await field.evaluate((element) => {
    const editor = (element as { __arxEditorView?: { state: { selection: { main: { head: number } } } } })
      .__arxEditorView

    if (editor !== undefined) {
      return editor.state.selection.main.head
    }

    return (element as HTMLTextAreaElement).selectionStart
  })
}

/**
 * Puts the caret of a source field on a place of the text.
 *
 * @param field The field of the source.
 * @param offset The offset of the caret from the start of the text.
 */
export async function setCaretOf(field: Locator, offset: number): Promise<void> {
  await field.focus()
  await field.evaluate((element, at) => {
    const editor = (element as { __arxEditorView?: { dispatch: (spec: unknown) => void; focus: () => void } })
      .__arxEditorView

    if (editor !== undefined) {
      editor.dispatch({ selection: { anchor: at } })
      editor.focus()

      return
    }

    const textarea = element as HTMLTextAreaElement

    textarea.setSelectionRange(at, at)
  }, offset)
}

/**
 * Waits until the `.rooms` editor has a level.
 *
 * @remarks
 * The field of the source takes a text when the level is in the store: the draft of a level is keyed by its
 * fingerprint, so an editor that can take a text is one that has a level. The old field was disabled until then; the
 * code editor of the panel (TODO 443) has no such attribute, so the widget says it on its own root.
 *
 * @param page The page to wait in.
 */
export async function waitForRoomsEditor(page: Page): Promise<void> {
  await expect(page.locator(`[data-widget-kind="${WIDGET_KINDS.roomsEditor}"] [data-ready="true"]`)).toHaveCount(1, {
    timeout: 90_000,
  })
}

/**
 * Reads the element of the source field of the `.rooms` editor.
 *
 * @param page The page to read.
 *
 * @returns The element the editor makes of the field.
 *
 * @remarks
 * The element is the `.cm-content` of the code mirror (the field of the source since 2026-12-10); the tests find the
 * field here, and read it with {@link sourceOf} and its caret with {@link caretOf}.
 */
export function sourceFieldOf(page: Page): Locator {
  return page.locator(`[data-widget-kind="${WIDGET_KINDS.roomsEditor}"] .cm-content`)
}
