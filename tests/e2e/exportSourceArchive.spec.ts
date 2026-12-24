import { Buffer } from 'node:buffer'
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
import { createBlankLevelFiles, MINIMAL_PRESET } from '../../src/editor/modules/level/blankLevel.ts'
import { blankBmpOf } from '../../src/editor/modules/level/minimap/minimap.ts'
import { SETTINGS_PATH } from '../../src/editor/modules/level/source/editorSettings.ts'
import { MANIFEST_NAME } from '../../src/generator/manifest.ts'
import { testLayout } from '../support/layouts.ts'
import { seedLayout, waitForLevel } from './support/editor.ts'

/**
 * The export keeps the files of the archive a level was imported from (TODO 510).
 *
 * @remarks
 * The level of the test is a minimal blank level packed into a zip with a manifest and a handful of mod assets (a custom
 * model, a script, a sound, a localisation text, an interface bitmap and an unused texture), the way a mod archive carries
 * them. The zip is opened with the `fromZip` url, the level is exported under another index, and the archive of the
 * download carries the assets byte for byte, while the old level files and the state of the editor are left out.
 */
test.setTimeout(120_000)

/**
 * The level index of the minimal blank level inside the source zip.
 */
const SOURCE_LEVEL = 1

/**
 * The index the export writes the level under.
 */
const EXPORTED_LEVEL = 13

/**
 * The files of the archive the level came from, by their name.
 */
const SOURCE_ASSETS = {
  ftl: 'graph/obj3d/interactive/items/movable/rune_sword/rune_sword.ftl',
  asl: 'graph/obj3d/interactive/items/movable/rune_sword/rune_sword.asl',
  wav: 'sfx/custom/rune_hum.wav',
  xtext: 'localisation/english/localisation.xtext',
  interfaceBmp: 'graph/interface/icons/rune[icon].bmp',
  unusedTexture: 'graph/obj3d/textures/Unused_MixedCase.PNG',
} as const

/**
 * The old state of the editor the source zip carries; the export writes its own state.
 */
const OLD_EDITOR_STATE = 'editor/old-state.json'

/**
 * The paths of the three files of a level of the archive.
 *
 * @param level The index of the level.
 *
 * @returns The three paths of the level files.
 */
function sourceLevelPathsOf(level: number): readonly [string, string, string] {
  return [
    `game/graph/levels/level${level}/fast.fts`,
    `graph/levels/level${level}/level${level}.dlf`,
    `graph/levels/level${level}/level${level}.llf`,
  ]
}

/**
 * Builds the bytes of the assets of the source archive.
 *
 * @returns The bytes of every asset, by its path.
 */
function sourceAssetBytesOf(): Record<string, Buffer> {
  return {
    [SOURCE_ASSETS.ftl]: Buffer.from([0x00, 0x01, 0x02, 0xfd, 0xfe, 0xff]),
    [SOURCE_ASSETS.asl]: Buffer.from('SET #rune 1\r\n', 'latin1'),
    [SOURCE_ASSETS.wav]: Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x01, 0x02, 0x03]),
    [SOURCE_ASSETS.xtext]: Buffer.from('KEY "The rune hums."\n'),
    [SOURCE_ASSETS.interfaceBmp]: Buffer.from(new Uint8Array(blankBmpOf(2, 2))),
    [SOURCE_ASSETS.unusedTexture]: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  }
}

/**
 * Builds a zip of the minimal blank level with the mod assets beside it.
 *
 * @returns The bytes of the zip.
 */
async function zipOfLevelWithAssets(): Promise<Buffer> {
  const level = createBlankLevelFiles(MINIMAL_PRESET)
  const levelPaths = sourceLevelPathsOf(SOURCE_LEVEL)
  const assets = sourceAssetBytesOf()
  const archive = new JSZip()
  const files = [...levelPaths, ...Object.keys(assets), SETTINGS_PATH]

  archive.file(levelPaths[0], level.fts)
  archive.file(levelPaths[1], level.dlf)
  archive.file(levelPaths[2], level.llf)

  for (const [path, bytes] of Object.entries(assets)) {
    archive.file(path, bytes)
  }

  archive.file(SETTINGS_PATH, JSON.stringify({ marker: 'old settings' }))
  archive.file(OLD_EDITOR_STATE, JSON.stringify({ marker: 'old editor state' }))
  files.push(OLD_EDITOR_STATE)
  archive.file(
    MANIFEST_NAME,
    JSON.stringify({
      name: 'Source archive mod',
      version: '1.2.3',
      oldMarker: true,
      // the paths of the real manifest are absolute machine paths, so the loader matches the names
      files: files.map((path) => {
        return `/home/lali/maps/source/${path}`
      }),
    }),
  )

  return await archive.generateAsync({ type: 'nodebuffer' })
}

/**
 * Reads the bytes of a file of an archive.
 *
 * @param archive The archive to read.
 * @param path The path of the file inside it.
 *
 * @returns The bytes, or `undefined` when the archive has no such file.
 */
async function bytesOf(archive: JSZip, path: string): Promise<Uint8Array | undefined> {
  const file = archive.file(path)

  if (file === null) {
    return undefined
  }

  return await file.async('uint8array')
}

test('the export keeps the assets of the archive the level was imported from', async ({ page }, testInfo) => {
  const zipPath = testInfo.outputPath('source-archive.zip')
  const source = await zipOfLevelWithAssets()
  const assets = sourceAssetBytesOf()

  await writeFile(zipPath, source)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, testLayout)
  await page.goto(`/?${new URLSearchParams({ fromZip: zipPath }).toString()}`)
  await waitForLevel(page)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const dialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(dialog).toBeVisible()
  await dialog.locator('#export-level-index').fill(String(EXPORTED_LEVEL))

  const [download] = await Promise.all([page.waitForEvent('download'), dialog.locator('.export').click()])
  const data = await readFile((await download.path()) ?? '')
  const archive = await JSZip.loadAsync(data)
  const names = Object.values(archive.files)
    .filter((entry) => {
      return !entry.dir
    })
    .map((entry) => {
      return entry.name
    })
  const manifest = JSON.parse((await archive.file(MANIFEST_NAME)?.async('string')) ?? '{}') as {
    readonly name?: string
    readonly version?: string
    readonly files?: readonly string[]
    readonly oldMarker?: boolean
    readonly editor?: { readonly name?: string }
  }

  // the dialog reports the files it kept of the source archive
  await expect(dialog.locator('.notices')).toContainText(
    'The archive keeps 6 files of the source archive that the editor did not change.',
  )

  // the assets come back byte for byte, with their path casing, and the manifest lists them
  const assetPaths = Object.keys(assets)
  const kept = await Promise.all(
    assetPaths.map(async (path) => {
      return await bytesOf(archive, path)
    }),
  )

  expect(kept).toEqual(
    assetPaths.map((path) => {
      return new Uint8Array(assets[path])
    }),
  )
  expect(names).toContain(SOURCE_ASSETS.unusedTexture)
  expect(names).not.toContain(SOURCE_ASSETS.unusedTexture.toLowerCase())

  for (const path of assetPaths) {
    expect(manifest.files).toContain(path)
  }

  // the old level files are left out, and the level is written under the index of the dialog
  for (const path of sourceLevelPathsOf(SOURCE_LEVEL)) {
    expect(names).not.toContain(path)
  }

  expect(names).toContain(`game/graph/levels/level${EXPORTED_LEVEL}/fast.fts`)
  expect(names).toContain(`graph/levels/level${EXPORTED_LEVEL}/level${EXPORTED_LEVEL}.dlf`)
  expect(names).toContain(`graph/levels/level${EXPORTED_LEVEL}/level${EXPORTED_LEVEL}.llf`)

  // the state of the editor is the export's: the old files are gone, the new settings are there
  expect(names).not.toContain(OLD_EDITOR_STATE)
  expect(names).toContain(SETTINGS_PATH)
  const settings = JSON.parse((await archive.file(SETTINGS_PATH)?.async('string')) ?? '{}') as {
    readonly marker?: string
  }

  expect(settings.marker).toBeUndefined()

  // the manifest keeps the keys of the source archive, is signed by the editor, and lists the whole archive
  expect(manifest.name).toBe('Source archive mod')
  expect(manifest.version).toBe('1.2.3')
  expect(manifest.editor?.name).toBe('arx-fatalis-browser-editor')
  expect(manifest.oldMarker).toBeUndefined()
  expect([...(manifest.files ?? [])].toSorted()).toEqual(
    names
      .filter((name) => {
        return name !== MANIFEST_NAME
      })
      .toSorted(),
  )
})
