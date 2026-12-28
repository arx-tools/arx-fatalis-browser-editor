import { readFile } from 'node:fs/promises'
import type { Buffer } from 'node:buffer'
import { expect, test, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { FLAT_ROOMS_SOURCE } from '../../src/editor/modules/level/blankLevel.ts'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { testLayout } from '../support/layouts.ts'
import {
  editorUrlForLevel,
  openZip,
  renameKinds,
  seedLayout,
  setSourceOf,
  sourceFieldOf,
  sourceOf,
  statOf,
  waitForLevel,
  waitForRoomsEditor,
} from './support/editor.ts'

test.setTimeout(120_000)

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
 * Another source of a smaller plane, for the local draft of a test.
 */
const LOCAL_SOURCE = `define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 300 300 300 plane
`

/**
 * Waits until the draft of the level holds the text.
 *
 * @param page The page to read.
 * @param source The text the draft should hold.
 */
async function waitForDraftOf(page: Page, source: string): Promise<void> {
  await expect
    .poll(async () => {
      return await page.evaluate((expected) => {
        return Object.keys(localStorage).some((key) => {
          return key.startsWith('roomsDraft:') && localStorage.getItem(key) === expected
        })
      }, source)
    })
    .toBe(true)
}

/**
 * Takes the local drafts away, so the archive is the only source of the source text.
 *
 * @param page The page to change.
 */
async function clearRoomsDrafts(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('roomsDraft:')) {
        localStorage.removeItem(key)
      }
    }
  })
}

/**
 * Downloads the archive of the level on the screen.
 *
 * @param page The page to drive.
 * @param withHistory Whether the history checkbox of the dialog is on.
 *
 * @returns The bytes of the zip.
 */
async function exportArchiveOf(page: Page, withHistory: boolean): Promise<Buffer> {
  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()

  if (withHistory) {
    await dialog.locator('#export-history').check()
  }

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const data = await readFile((await download.path()) ?? '')

  await dialog.locator('.close').click()

  return data
}

test('the .rooms source of a blank level travels in the zip, and the import shows it again', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)

  await setSourceOf(field, SMALL_SOURCE)
  await waitForDraftOf(page, SMALL_SOURCE)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  const data = await exportArchiveOf(page, false)
  const archive = await JSZip.loadAsync(data)
  const entries = Object.values(archive.files).map((entry) => {
    return entry.name
  })
  const settings = JSON.parse((await archive.file('editor/settings.json')?.async('string')) ?? '{}') as {
    readonly history?: unknown
    readonly roomsSourceMode?: string
  }

  // the source travels without the history: the result of the archive already carries its level
  expect(await archive.file('editor/source.rooms')?.async('string')).toBe(SMALL_SOURCE)
  expect(settings.roomsSourceMode).toBe('own')
  expect(settings.history).toBeUndefined()
  expect(
    entries.some((entry) => {
      return entry.startsWith('editor/source/')
    }),
  ).toBe(false)

  // the archive opens on another machine, with no local draft of the source
  await clearRoomsDrafts(page)
  await openZip(page, 'mod.zip', data)
  await waitForLevel(page)
  await waitForRoomsEditor(page)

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
})

test('the source history of the archive comes back with the undo and the redo', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)

  await setSourceOf(field, SMALL_SOURCE)
  await waitForDraftOf(page, SMALL_SOURCE)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  const data = await exportArchiveOf(page, true)
  const archive = await JSZip.loadAsync(data)
  const settings = JSON.parse((await archive.file('editor/settings.json')?.async('string')) ?? '{}') as {
    readonly history?: { readonly records?: ReadonlyArray<{ readonly kind?: string }> }
    readonly roomsSourceMode?: string
  }

  // the source and its step travel together: the step is a change of the text, so it stands on the source
  expect(await archive.file('editor/source.rooms')?.async('string')).toBe(SMALL_SOURCE)
  expect(settings.roomsSourceMode).toBe('own')
  expect(
    settings.history?.records?.some((record) => {
      return record.kind === 'roomsSource'
    }),
  ).toBe(true)

  await clearRoomsDrafts(page)
  await openZip(page, 'mod.zip', data)
  await waitForLevel(page)
  await waitForRoomsEditor(page)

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

  const undo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')
  const redo = page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Redo"]')

  await expect(undo).toBeEnabled()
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

  await expect(redo).toBeEnabled()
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
})

test('the source of a blank level travels as its preset when the author did not edit it', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)
  const data = await exportArchiveOf(page, false)
  const archive = await JSZip.loadAsync(data)

  // the source of a blank level is the preset it was built from, and it travels without a draft
  expect(await archive.file('editor/source.rooms')?.async('string')).toBe(FLAT_ROOMS_SOURCE)

  await clearRoomsDrafts(page)
  await openZip(page, 'mod.zip', data)
  await waitForLevel(page)
  await waitForRoomsEditor(page)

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
})

test('a local draft of the source wins over the source and the source steps of the archive', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)

  await setSourceOf(field, SMALL_SOURCE)
  await waitForDraftOf(page, SMALL_SOURCE)

  // the history records the step of the source when its rebuild is done, and the archive carries the steps from there
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(25)

  const data = await exportArchiveOf(page, true)
  const archive = await JSZip.loadAsync(data)
  const settings = JSON.parse((await archive.file('editor/settings.json')?.async('string')) ?? '{}') as {
    readonly history?: { readonly records?: ReadonlyArray<{ readonly kind?: string }> }
  }

  expect(
    settings.history?.records?.some((record) => {
      return record.kind === 'roomsSource'
    }),
  ).toBe(true)

  // the author goes on with other text after the archive: the draft is the local work, and it wins. A draft belongs to
  // the map now, so the draft of the map the archive will open (the first custom map of the session) is the one put
  // beside it
  await setSourceOf(field, LOCAL_SOURCE)
  await waitForDraftOf(page, LOCAL_SOURCE)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(9)

  const fingerprint = await page.evaluate(() => {
    const raw = localStorage.getItem('mapHistory:blank:flat')

    if (raw === null) {
      throw new Error('The history of the blank map is missing.')
    }

    return (JSON.parse(raw) as { fingerprint: string }).fingerprint
  })

  await page.evaluate(
    ({ levelFingerprint, source }) => {
      localStorage.setItem(`roomsDraft:custom:0:${levelFingerprint}`, source)
    },
    { levelFingerprint: fingerprint, source: LOCAL_SOURCE },
  )

  await openZip(page, 'mod.zip', data)
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(LOCAL_SOURCE)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(9)
  // the steps of the source of the archive would not stand on the local text, and they are dropped
  await expect(page.locator('[data-widget-kind="undo-redo"] button[aria-label^="Undo"]')).toBeDisabled()
})

test('the additive source of a level of the files comes back on the level it adds to', async ({ page }) => {
  await page.setViewportSize({ width: 1631, height: 900 })
  await seedLayout(page, renameKinds(testLayout, { [WIDGET_KINDS.polygonInspector]: WIDGET_KINDS.roomsEditor }))
  await page.goto(editorUrlForLevel(8))
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  const field = sourceFieldOf(page)
  const facesBefore = await statOf(page, 'Total faces')

  await setSourceOf(field, SMALL_SOURCE)
  await waitForDraftOf(page, SMALL_SOURCE)

  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBeGreaterThan(facesBefore ?? 0)

  const edited = await statOf(page, 'Total faces')
  const data = await exportArchiveOf(page, false)
  const archive = await JSZip.loadAsync(data)
  const entries = Object.values(archive.files).map((entry) => {
    return entry.name
  })
  const settings = JSON.parse((await archive.file('editor/settings.json')?.async('string')) ?? '{}') as {
    readonly roomsSourceMode?: string
  }

  // the additive source adds to the level of the files, so the archive carries that level beside the result
  expect(settings.roomsSourceMode).toBe('additive')
  expect(
    entries.some((entry) => {
      return entry.startsWith('editor/source/')
    }),
  ).toBe(true)

  await clearRoomsDrafts(page)
  await openZip(page, 'mod.zip', data)
  await waitForLevel(page)
  await waitForRoomsEditor(page)

  await expect
    .poll(async () => {
      return await sourceOf(field)
    })
    .toBe(SMALL_SOURCE)
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBe(edited)
})
