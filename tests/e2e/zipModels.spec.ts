import { Buffer } from 'node:buffer'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, test } from '@playwright/test'
import { LEVEL_FIXTURE_DIR } from './support/levelFixture.ts'

/**
 * The three files of level 8, as the fixture data dir keeps them.
 */
const LEVEL_FILES = ['level8.dlf', 'fast.fts', 'level8.llf'] as const

/**
 * The model of the npcs, at the path the data directory keeps it at.
 */
const MODEL_PATH = 'graph/obj3d/interactive/npc/human_base/human_base.ftl'

test('the models a zip carries are drawn over the level', async ({ page }, testInfo) => {
  test.setTimeout(120_000)

  const archive = new JSZip()

  for (const name of LEVEL_FILES) {
    archive.file(name, await readFile(join(LEVEL_FIXTURE_DIR, 'graph', 'levels', 'level8', name)))
  }

  archive.file(MODEL_PATH, await readFile(join('tests', 'e2e', 'fixtures', 'models', MODEL_PATH)))

  const zipPath = testInfo.outputPath('level.zip')

  await writeFile(zipPath, Buffer.from(await archive.generateAsync({ type: 'arraybuffer' })))

  await page.goto(`/?fromZip=${encodeURIComponent(zipPath)}`)

  const view = page.locator('[data-widget-kind="3d-view"] [data-entity-models]').first()

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-entity-models'))
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)

  const total = Number(await view.getAttribute('data-entity-models'))

  // the zip carried the model of the npcs: they are drawn, and not every entity is the sign of a missing model
  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-missing-models'))
      },
      { timeout: 60_000 },
    )
    .toBeLessThan(total)
})
