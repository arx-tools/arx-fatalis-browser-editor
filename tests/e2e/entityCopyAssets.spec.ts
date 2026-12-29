import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { openZip, seedLayout } from './support/editor.ts'
import { LEVEL_FIXTURE_DIR } from './support/levelFixture.ts'

/**
 * The layout of the test: the entity list, the view and the Clipboard Inspector.
 */
const LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
    { kind: 'fixed', px: 350 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    { type: 'widget', kind: WIDGET_KINDS.clipboard },
  ],
} as const

/**
 * The custom main script of the test.
 */
const MAIN_SCRIPT = '// the script of the copied entity\nON INIT\n{\n  TWEAK LEGS "custom_legs"\n}\n'

/**
 * The custom instance script of the test: two meshes, a body-part tweak, a skin and an icon.
 */
const INSTANCE_SCRIPT =
  'ON INIT\n{\n  SETSCALE 200\n  USE_MESH "HUMAN_FEMALE_BASE\\TWEAKS\\human_female_villager.TEO"\n  USE_MESH "HUMAN_KING\\HUMAN_KING.TEO"\n  TWEAK HEAD "custom_head"\n  TWEAK SKIN "npc_human_hero_naked_body" "custom_skin"\n  TWEAK ICON "custom_icon"\n  PLAY -p "custom_sound.wav"\n  SPEAK [custom_speech]\n}\n'

/**
 * The combobox the header shows for the maps.
 *
 * @param page The page to read.
 *
 * @returns The combobox.
 */
function mapSelect(page: Page): Locator {
  return page.getByRole('combobox', { name: /The maps the editor can open/u })
}

/**
 * Reads the total of the entity list.
 *
 * @param list The entity list widget.
 *
 * @returns The number of the heading, or `undefined` while the heading still shows the pending dots.
 */
async function totalOfList(list: Locator): Promise<number | undefined> {
  const text = await list
    .locator('.total')
    .innerText()
    .catch(() => {
      return ''
    })
  const match = /Total: (?<total>[\d ]+)/u.exec(text)

  if (match?.groups?.total === undefined) {
    return undefined
  }

  return Number(match.groups.total.replaceAll(/\s/gu, ''))
}

/**
 * Clears the search of the entity list, when it has one.
 *
 * @param list The entity list widget.
 */
async function clearSearchOf(list: Locator): Promise<void> {
  const input = list.locator('input[aria-label="Search entities"]')

  // the search field is only there while the list has a row: a blank level has none
  if ((await input.count()) === 0) {
    return
  }

  await input.fill('')
  await input.blur()
}

/**
 * Waits until the entity list shows the expected total.
 *
 * @param list The entity list widget.
 * @param expected The number of the heading.
 */
async function waitForTotalOf(list: Locator, expected: number): Promise<void> {
  await expect
    .poll(
      async () => {
        return await totalOfList(list)
      },
      { timeout: 120_000 },
    )
    .toBe(expected)
}

/**
 * Waits until the view holds the models of the entities, with none missing.
 *
 * @param page The page to read.
 * @param expected How many entity models the view holds.
 */
async function waitForModelsOf(page: Page, expected: number): Promise<void> {
  const view = page.locator('.View3DWidget')

  await expect
    .poll(
      async () => {
        return await view.getAttribute('data-entity-models')
      },
      { timeout: 120_000 },
    )
    .toBe(String(expected))
  await expect(view).toHaveAttribute('data-missing-models', '0')
}

/**
 * Selects the first row the search finds.
 *
 * @param list The entity list widget.
 * @param search The text of the search.
 */
async function pickEntityOf(list: Locator, search: string): Promise<void> {
  const input = list.locator('input[aria-label="Search entities"]')

  await input.fill(search)
  await input.blur()

  const rows = list.locator('[data-entity-index]')

  await expect
    .poll(async () => {
      return await rows.count()
    })
    .toBeGreaterThan(0)
  await rows.first().click()
  await expect(rows.first()).toHaveAttribute('data-selected', 'true')

  // the search is cleared after the pick: a query that no longer matches the target would hide the field itself
  await clearSearchOf(list)
}

/**
 * Builds a zip of level 8 with a custom script, meshes, tweaks, textures and an icon.
 *
 * @returns The zip, ready for the file chooser.
 */
async function zipOfLevelWithCopiedAssets(): Promise<Buffer> {
  const archive = new JSZip()
  const levelFolder = join(LEVEL_FIXTURE_DIR, 'graph', 'levels', 'level8')
  const humanBase = await readFile(
    fileURLToPath(new URL('fixtures/models/graph/obj3d/interactive/npc/human_base/human_base.ftl', import.meta.url)),
  )
  const ratBase = await readFile(
    fileURLToPath(new URL('fixtures/models/graph/obj3d/interactive/npc/rat_base/rat_base.ftl', import.meta.url)),
  )
  const modelTexture = await readFile(
    fileURLToPath(new URL('../../src/generator/assets/npc_human_base_hero_head.bmp', import.meta.url)),
  )
  const extraTexture = await readFile(fileURLToPath(new URL('../../src/generator/assets/flare.bmp', import.meta.url)))

  for (const name of ['level8.dlf', 'fast.fts', 'level8.llf']) {
    archive.file(`graph/levels/level8/${name}`, await readFile(join(levelFolder, name)))
  }

  archive.file('graph/obj3d/interactive/npc/human_base/human_base.asl', Buffer.from(MAIN_SCRIPT))
  archive.file('graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl', Buffer.from(INSTANCE_SCRIPT))
  archive.file('game/graph/obj3d/interactive/npc/human_female_base/tweaks/human_female_villager.ftl', humanBase)
  archive.file('game/graph/obj3d/interactive/npc/human_king/human_king.ftl', ratBase)

  for (const folder of ['human_base', 'human_female_base/tweaks', 'human_king']) {
    for (const name of ['custom_legs', 'custom_head']) {
      archive.file(`game/graph/obj3d/interactive/npc/${folder}/tweaks/${name}.ftl`, ratBase)
    }
  }

  archive.file('graph/obj3d/textures/custom_skin.bmp', extraTexture)
  archive.file('graph/obj3d/textures/npc_human_base_hero_head.bmp', modelTexture)
  archive.file('graph/obj3d/textures/npc_rat_base.bmp', modelTexture)
  archive.file('graph/obj3d/interactive/npc/human_base/custom_icon.bmp', extraTexture)
  archive.file('sfx/custom_sound.wav', Buffer.from([1, 2, 3]))
  archive.file('speech/english/custom_speech.wav', Buffer.from([4, 5, 6]))
  archive.file('speech/deutsch/custom_speech.wav', Buffer.from([7, 8, 9]))

  return await archive.generateAsync({ type: 'nodebuffer' })
}

/**
 * Builds a zip of level 8 with a model for the item `koltk_sample`, and no inventory icon.
 *
 * @returns The zip, ready for the file chooser.
 */
async function zipOfLevelWithItem(): Promise<Buffer> {
  const archive = new JSZip()
  const levelFolder = join(LEVEL_FIXTURE_DIR, 'graph', 'levels', 'level8')
  const ratBase = await readFile(
    fileURLToPath(new URL('fixtures/models/graph/obj3d/interactive/npc/rat_base/rat_base.ftl', import.meta.url)),
  )

  for (const name of ['level8.dlf', 'fast.fts', 'level8.llf']) {
    archive.file(`graph/levels/level8/${name}`, await readFile(join(levelFolder, name)))
  }

  archive.file('game/graph/obj3d/interactive/items/quest_item/koltk_sample/koltk_sample.ftl', ratBase)

  return await archive.generateAsync({ type: 'nodebuffer' })
}

test('a copied item brings its model and the fallback inventory icon', async ({ page }) => {
  test.setTimeout(240_000)

  await page.setViewportSize({ width: 1800, height: 950 })
  await seedLayout(page, LAYOUT)
  await page.goto(`/?map=blank:flat&dataDir=${encodeURIComponent(LEVEL_FIXTURE_DIR)}`)
  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 120_000 })

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await waitForTotalOf(list, 1)

  await openZip(page, 'copied-item-level.zip', await zipOfLevelWithItem())
  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 120_000 })
  await waitForTotalOf(list, 14)

  await pickEntityOf(list, 'koltk_sample')
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toContainText('koltk_sample_0003')

  const clipboard = page.locator('[data-widget-kind="clipboard"]')

  await page.keyboard.press('Control+c')
  await expect(clipboard.locator('[data-clipboard-entities]')).toHaveText('1')

  await mapSelect(page).selectOption('blank:flat')
  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 120_000 })
  await waitForTotalOf(list, 1)
  await clipboard.locator('[data-action="paste-clipboard"]').click()

  await waitForTotalOf(list, 2)
  await waitForModelsOf(page, 1)

  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const exportDialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(exportDialog).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    exportDialog.locator('.export').click(),
  ])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))
  const names = Object.keys(archive.files)

  expect(names).toContain('game/graph/obj3d/interactive/items/quest_item/koltk_sample/koltk_sample.ftl')
  expect(names).toContain('graph/obj3d/interactive/items/quest_item/koltk_sample/koltk_sample[icon].bmp')

  const icon = await archive
    .file('graph/obj3d/interactive/items/quest_item/koltk_sample/koltk_sample[icon].bmp')
    ?.async('nodebuffer')

  expect(icon?.readUInt32LE(18)).toBe(64)
  expect(icon?.readInt32LE(22)).toBe(64)
})

test('a copied entity brings its models, tweaks, scripts, textures and icon', async ({ page }) => {
  test.setTimeout(240_000)

  await page.setViewportSize({ width: 1800, height: 950 })
  await seedLayout(page, LAYOUT)
  await page.goto(`/?map=blank:flat&dataDir=${encodeURIComponent(LEVEL_FIXTURE_DIR)}`)
  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 120_000 })

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await waitForTotalOf(list, 1)

  await openZip(page, 'copied-entity-level.zip', await zipOfLevelWithCopiedAssets())
  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 120_000 })
  await waitForTotalOf(list, 14)

  await pickEntityOf(list, 'human_base')

  const clipboard = page.locator('[data-widget-kind="clipboard"]')

  await expect(list.locator('[data-entity-index][data-selected="true"]')).toContainText('human_base_0118')
  await page.keyboard.press('Control+c')
  await expect(clipboard.locator('[data-clipboard-entities]')).toHaveText('1')

  // the copy takes the zip of the source level, and the paste brings its files into the flat level
  await mapSelect(page).selectOption('blank:flat')
  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 120_000 })
  await waitForTotalOf(list, 1)
  await clipboard.locator('[data-action="paste-clipboard"]').click()

  await waitForTotalOf(list, 2)
  await waitForModelsOf(page, 1)

  // the instance script of the copy runs at once, with the assets the paste brought: its SETSCALE 200 makes the
  // model twice the size of the base human, the same way the reload shows it
  await expect
    .poll(async () => {
      return await page.locator('.View3DWidget canvas.stage').evaluate((node) => {
        const scene = (
          node as HTMLCanvasElement & {
            readonly __arxViewScene?: {
              readonly getObjectByName: (name: string) =>
                | {
                    readonly children?: ReadonlyArray<{
                      readonly userData?: { readonly entityIndex?: number }
                      readonly scale?: { readonly x?: number }
                    }>
                  }
                | undefined
            }
          }
        ).__arxViewScene

        return scene?.getObjectByName('entity-models')?.children?.find((child) => {
          return child.userData?.entityIndex === 0
        })?.scale?.x
      })
    })
    .toBe(2)

  // the identifier of the source is kept: the id is free in the target
  const targetRow = list.locator('[data-entity-index]').first()

  await expect(targetRow).toContainText('human_base_0118')

  // the target's script dialog reads the two scripts from the assets of the level
  const search = list.locator('input[aria-label="Search entities"]')

  await search.fill('human_base')
  await search.blur()
  await expect(targetRow).toHaveAttribute('data-selected', 'true')
  await targetRow.locator('button.scripts').click()

  const dialog = page.locator('[role="dialog"]')

  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-script-path="instance"]')).toContainText('human_base_0118')
  await expect(dialog.locator('[data-script="main"]')).toContainText('the script of the copied entity')
  await expect(dialog.locator('[data-script="instance"]')).toContainText('USE_MESH')

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // the history keeps the assets, so a reload brings the model and the scripts back
  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        const raw = localStorage.getItem('mapHistory:blank:flat')

        if (raw === null) {
          return 0
        }

        const history = JSON.parse(raw) as { records?: Array<{ assets?: unknown[]; kind?: string }> }

        return (
          history.records?.filter((record) => {
            return record.kind === 'pasteFaces' && (record.assets?.length ?? 0) > 0
          }).length ?? 0
        )
      })
    })
    .toBeGreaterThan(0)

  await page.goto(
    `/?map=blank:flat&dataDir=${encodeURIComponent(LEVEL_FIXTURE_DIR)}&position=6672.42,-998.14,6864.94&rotation=37.13,134.05,0`,
  )
  await expect(page.locator('.LoadingOverlay')).toHaveCount(0, { timeout: 120_000 })

  const listAfterReload = page.locator('[data-widget-kind="entity-list"]')

  await expect(listAfterReload).toBeVisible()
  await waitForTotalOf(listAfterReload, 2)
  await waitForModelsOf(page, 1)

  // the archive carries the files the copy brought
  await page.locator('header button[aria-label="Export the level as a zip"]').click()

  const exportDialog = page.locator('[role="dialog"][aria-label="Export Map"]')

  await expect(exportDialog).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    exportDialog.locator('.export').click(),
  ])
  const archive = await JSZip.loadAsync(await readFile((await download.path()) ?? ''))
  const names = Object.keys(archive.files)

  expect(names).toContain('graph/obj3d/interactive/npc/human_base/human_base.asl')
  expect(names).toContain('graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl')
  expect(names).toContain('game/graph/obj3d/interactive/npc/human_female_base/tweaks/human_female_villager.ftl')
  expect(names).toContain('game/graph/obj3d/interactive/npc/human_king/human_king.ftl')
  expect(names).toContain('game/graph/obj3d/interactive/npc/human_base/tweaks/custom_legs.ftl')
  expect(names).toContain('game/graph/obj3d/interactive/npc/human_base/tweaks/custom_head.ftl')
  expect(names).toContain('game/graph/obj3d/interactive/npc/human_female_base/tweaks/tweaks/custom_legs.ftl')
  expect(names).toContain('game/graph/obj3d/interactive/npc/human_female_base/tweaks/tweaks/custom_head.ftl')
  expect(names).toContain('game/graph/obj3d/interactive/npc/human_king/tweaks/custom_legs.ftl')
  expect(names).toContain('game/graph/obj3d/interactive/npc/human_king/tweaks/custom_head.ftl')
  expect(names).toContain('graph/obj3d/textures/custom_skin.bmp')
  expect(names).toContain('graph/obj3d/textures/npc_human_base_hero_head.bmp')
  expect(names).toContain('graph/obj3d/textures/npc_rat_base.bmp')
  expect(names).toContain('graph/obj3d/interactive/npc/human_base/custom_icon.bmp')
  expect(names).toContain('graph/obj3d/interactive/npc/human_base/human_base[icon].bmp')
  expect(names).toContain('sfx/custom_sound.wav')
  expect(names).toContain('speech/english/custom_speech.wav')
  expect(names).toContain('speech/deutsch/custom_speech.wav')
  expect(names).not.toContain('speech/francais/custom_speech.wav')
})
