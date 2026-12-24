import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { testLayout } from '../support/layouts.ts'
import { openImportDialog, openZip, seedLayout, statOf, waitForLevel } from './support/editor.ts'

/**
 * The archive formats the editor reads besides the ZIP.
 *
 * @remarks
 * The fixtures are the small blank level of the 116 research, in the four formats of libarchive (RAR, 7z, TAR and
 * tar.gz). The ZIP is the same files, to check that the common reader keeps it working.
 */
const ARCHIVE_FIXTURES = [
  'mini-level.rar',
  'mini-level.7z',
  'mini-level.tar',
  'mini-level.tar.gz',
  'mini-level.zip',
] as const

/**
 * Reads one archive fixture.
 *
 * @param name The name of the file in the fixtures folder.
 *
 * @returns The bytes of the fixture.
 */
async function fixtureOf(name: string): Promise<Buffer> {
  return await readFile(fileURLToPath(new URL(`fixtures/archives/${name}`, import.meta.url)))
}

/**
 * Opens the editor on the blank test level, where the archive can be opened over it.
 *
 * @param page The page of the test.
 */
async function openStarter(page: Page): Promise<void> {
  await seedLayout(page, testLayout)
  await page.goto('/?map=blank-flat')
  await waitForLevel(page)
}

for (const name of ARCHIVE_FIXTURES) {
  test(`the level of ${name} opens from the archive`, async ({ page }) => {
    await openStarter(page)
    await openZip(page, name, await fixtureOf(name))

    await expect
      .poll(async () => {
        return await statOf(page, 'Total faces')
      })
      .toBe(1)
  })
}

test('a RAR of the local disk opens from the fromZip url', async ({ page }) => {
  const path = fileURLToPath(new URL('fixtures/archives/mini-level.rar', import.meta.url))

  await seedLayout(page, testLayout)
  await page.goto(`/?fromZip=${encodeURIComponent(path)}`)
  await waitForLevel(page)

  expect(await statOf(page, 'Total faces')).toBe(1)
})

test('the import dialog takes the archive formats', async ({ page }) => {
  await openStarter(page)

  const dialog = await openImportDialog(page)

  await expect(dialog.locator('section').first()).toContainText('Level archive')
  await expect(dialog.locator('.ImportArchive input.zip-input')).toHaveAttribute('accept', /\.zip,\.rar,\.7z,\.tar/u)
})

test('a file that is not an archive says so', async ({ page }) => {
  await openStarter(page)
  await openZip(page, 'broken.rar', Buffer.from('this is not an archive'))

  await expect(page.locator('[role="dialog"][aria-label="Import"] .ImportArchive .failure')).toContainText(
    'broken.rar is not a supported archive',
  )
  await expect(page.locator('[data-widget-kind="3d-view"] .status')).toContainText(
    'broken.rar is not a supported archive',
  )
})
