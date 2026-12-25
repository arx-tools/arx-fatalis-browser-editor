import { Buffer } from 'node:buffer'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { createBlankLevelFiles, MINIMAL_PRESET } from '../../src/editor/modules/level/blankLevel.ts'
import { mapSlugOf } from '../../src/editor/modules/level/source/maps/mapId.ts'
import { testLayout } from '../support/layouts.ts'
import { seedLayout, statOf, waitForLevel } from './support/editor.ts'

/**
 * The data directory of the game, through the button of the header and the url.
 *
 * @remarks
 * The editor reads the level files and the textures of the game from the folder the url names (`?dataDir=`), which the
 * development server serves (the page can not read the disk). The test builds a small data directory of its own, so it
 * needs no game of the machine it runs on.
 */
test.setTimeout(120_000)

/**
 * Writes the three files of the minimal blank level as a data directory.
 *
 * @param root The folder the data directory is built in.
 * @param level The number of the level folder it holds, 0 by default.
 *
 * @returns The folder, ready for the `dataDir` parameter.
 */
async function dataDirOfABlankLevel(root: string, level = 0): Promise<string> {
  const files = createBlankLevelFiles(MINIMAL_PRESET)
  const folder = join(root, 'graph', 'levels', `level${String(level)}`)

  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'fast.fts'), Buffer.from(files.fts))
  await writeFile(join(folder, `level${String(level)}.dlf`), Buffer.from(files.dlf))
  await writeFile(join(folder, `level${String(level)}.llf`), Buffer.from(files.llf))

  return root
}

test('a level opens from the data directory of the url', async ({ page }, testInfo) => {
  const dataDir = await dataDirOfABlankLevel(testInfo.outputPath('data'))

  await seedLayout(page, testLayout)
  await page.goto(`/?map=${mapSlugOf('arx:0')}&dataDir=${encodeURIComponent(dataDir)}`)
  await waitForLevel(page)

  // the level of the folder is the minimal blank one: one face, not the 121 of the blank level of the editor
  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 30_000 },
    )
    .toBe(1)
})

test('the map of the link says what it needs, and both ways out of the notice work', async ({ page }) => {
  await seedLayout(page, testLayout)

  // a link to a level of the game, without the folder it comes from: the blank level opens, and the view says why
  await page.goto('/?map=arx-fatalis-level-11')

  const notice = page.locator('.MissingMapPrompt')
  const dialog = page.locator('[role="dialog"][aria-label="Setting up Arx data dir"]')

  await expect(notice).toBeVisible()
  await expect(notice).toContainText('requires the Arx data dir to be set')
  await expect(notice).toContainText('Connect data dir and load level')
  await expect(notice).toContainText('Connect later and start a blank map')

  // the list of the maps has the row of the level of the link, and the row opens the dialog
  await expect(page.getByRole('option', { name: 'Level 11 (needs the data dir)' })).toHaveCount(1)

  // nothing is on the screen while the notice waits: the pose of the url is the one of the level of the link, and a
  // level under it would put the camera of the link on a map it does not belong to
  await expect
    .poll(async () => {
      return await statOf(page, 'Total faces')
    })
    .toBeUndefined()

  // the second button starts a blank map, and the notice goes
  await notice.locator('.notice-dismiss').click()
  await expect(notice).toHaveCount(0)
  await expect(page.locator('.MapsToOpen')).not.toContainText('needs the data dir')
  await expect(page.getByRole('combobox', { name: /The maps the editor can open/u })).toHaveValue('blank:flat')

  // the address bar keeps the map of the screen: the link of the level does not come back on a reload (and the folder of
  // a later visit does not open the level the author declined)
  await expect
    .poll(() => {
      return new URL(page.url()).searchParams.get('map')
    })
    .toBe('blank-flat')

  await page.reload()
  await expect(page.locator('.MissingMapPrompt')).toHaveCount(0)

  // the first button opens the dialog of the folder
  await page.goto('/?map=arx-fatalis-level-11')
  await expect(notice).toBeVisible()
  await notice.locator('.notice-button').click()
  await expect(dialog).toBeVisible()

  // a map that is not a level of the game has nothing to say about the folder
  await page.goto('/?map=blank-flat')
  await expect(page.locator('.MissingMapPrompt')).toHaveCount(0)
})

test('a level with steps of a visit before says that the edits are safe, and offers the folder', async ({ page }) => {
  await seedLayout(page, testLayout)

  // the steps of level 11, written down by a visit before
  await page.addInitScript(() => {
    localStorage.setItem(
      'mapHistory:arx:11',
      JSON.stringify({
        version: 2,
        fingerprint: 'x',
        records: [{ version: 1, kind: 'deleteFaces', faces: [0] }],
        position: 1,
      }),
    )
  })

  await page.goto('/?map=arx-fatalis-level-11')

  const notice = page.locator('.MissingMapPrompt')

  await expect(notice).toContainText('Found unsaved changes on the previously edited level Arx: Level 11')
  await expect(notice).toContainText('Your edits are kept safe regardless of this')
  await expect(notice.locator('.notice-button')).toHaveText('Reconnect now and load level')
  await expect(notice.locator('.notice-dismiss')).toHaveText('Reconnect later and start a blank map')
})

test('the blank map of the notice starts on its spawn, not on the pose of the link', async ({ page }) => {
  await seedLayout(page, testLayout)

  // the blank map was left at the coordinates the link carries, and the level of the link has steps
  await page.addInitScript(() => {
    localStorage.setItem(
      'mapPoses',
      JSON.stringify({ 'blank:flat': { position: [1000, 2000, 3000], rotation: [10, 45, 0] } }),
    )
    localStorage.setItem(
      'mapHistory:arx:11',
      JSON.stringify({
        version: 2,
        fingerprint: 'x',
        records: [{ version: 1, kind: 'deleteFaces', faces: [0] }],
        position: 1,
      }),
    )
  })

  await page.goto('/?map=arx-fatalis-level-11&position=1000,2000,3000&rotation=10,45,0')

  const notice = page.locator('.MissingMapPrompt')

  await expect(notice).toBeVisible()
  await expect(notice).toContainText('Found unsaved changes on the previously edited level Arx: Level 11')

  await notice.locator('.notice-dismiss').click()
  await expect(notice).toHaveCount(0)
  await page.locator('.LoadingOverlay').waitFor({ state: 'detached', timeout: 120_000 })

  // the new start is the spawn of the blank level: neither the pose of the link nor the one of the blank map follows it
  await expect
    .poll(() => {
      return new URL(page.url()).searchParams.get('position')
    })
    .toBe('6000,-170,6000')
  await expect
    .poll(() => {
      return new URL(page.url()).searchParams.get('rotation')
    })
    .toBe('0,180,0')
})

test('the steps of a level of the link are not overwritten by the answer of the notice', async ({ page }) => {
  await seedLayout(page, testLayout)

  // the steps of level 11, written down by a visit before: the notice waits, and no level is on the screen
  const steps = JSON.stringify({
    version: 2,
    fingerprint: 'x',
    records: [{ version: 1, kind: 'deleteFaces', faces: [0] }],
    position: 1,
  })

  await page.addInitScript((value: string) => {
    localStorage.setItem('mapHistory:arx:11', value)
  }, steps)

  await page.goto('/?map=arx-fatalis-level-11')

  const notice = page.locator('.MissingMapPrompt')

  await expect(notice).toBeVisible()
  await notice.locator('.notice-dismiss').click()
  await expect(notice).toHaveCount(0)

  // the blank map has no steps of its own, and the steps of the level of the link are still there
  expect(
    await page.evaluate(() => {
      return localStorage.getItem('mapHistory:arx:11')
    }),
  ).toBe(steps)
})

test('the dialog closes itself after the folder is seen, and a hand-opened one stays', async ({ page }, testInfo) => {
  // the folder comes through the input of a folder, the way of firefox: the upload hangs under the load of the suite
  // (TODO 282), and the chromium of the suite skips the test anyway
  test.skip(true, 'the directory input of firefox hangs under the load of the suite (TODO 282)')

  const dataDir = await dataDirOfABlankLevel(testInfo.outputPath('data'))

  await seedLayout(page, testLayout)
  await page.goto(`/?map=${mapSlugOf('arx:0')}&dataDir=${encodeURIComponent(dataDir)}`)
  await waitForLevel(page)

  const dialog = page.locator('[role="dialog"][aria-label="Setting up Arx data dir"]')

  // the dialog of the header, with a folder given inside it: the check is seen, and then the dialog goes. The input is
  // the hidden box of the dialog, which is not inside the teleported element of the modal
  await page.locator('.DataDirPicker .setup').click()
  await expect(dialog).toBeVisible()
  // see the note of the same call in `dataDirDialog.spec.ts`: the upload of a directory hangs in firefox once in a few
  // hundred runs, and the timeout turns the hang into a message
  await page.locator('.dir-input').setInputFiles(dataDir, { timeout: 30_000 })
  await expect(dialog).toHaveCount(0, { timeout: 5000 })

  // the dialog opened by hand stays open
  await page.locator('.DataDirPicker .setup').click()
  await expect(dialog).toBeVisible()
  await expect(dialog).toBeVisible()
})

test('the level of the link opens when the folder arrives later, in the dialog', async ({ page }, testInfo) => {
  // the folder comes through the input of a folder, the way of firefox: the upload hangs under the load of the suite
  // (TODO 282), and the chromium of the suite skips the test anyway
  test.skip(true, 'the directory input of firefox hangs under the load of the suite (TODO 282)')

  const dataDir = await dataDirOfABlankLevel(testInfo.outputPath('data'), 11)

  await seedLayout(page, testLayout)
  await page.goto('/?map=arx-fatalis-level-11')

  const notice = page.locator('.MissingMapPrompt')

  await expect(notice).toBeVisible()

  // the folder of the game, given in the dialog from the notice itself: the level of the link opens, and the notice goes
  // with it. The header is under the cover of the notice, so its button is not the way in while the question is up
  await notice.locator('.notice-button').click()
  await page.locator('.dir-input').setInputFiles(dataDir)
  await expect(notice).toHaveCount(0, { timeout: 20_000 })

  // the folder of the link is what opens the level now (a level of the game has no other source), so the test asks for the
  // map the editor opened, not for the number of its faces
  await expect(page.getByRole('combobox', { name: /The maps the editor can open/u })).toHaveValue('arx:11', {
    timeout: 20_000,
  })
})

test('a data directory without the level opens the blank map, and the url keeps the link', async ({
  page,
}, testInfo) => {
  const dataDir = await dataDirOfABlankLevel(testInfo.outputPath('empty'))

  await seedLayout(page, testLayout)

  // the folder has the level 0, the url asks for the level 8: the map is not in the list, so the editor opens its own
  // blank map (the map api, 2026-11-23), and the address bar keeps the link for a visit where the folder has the level
  await page.goto(`/?map=${mapSlugOf('arx:8')}&dataDir=${encodeURIComponent(dataDir)}`)

  await expect(page.getByRole('combobox', { name: /The maps the editor can open/u })).toHaveValue('blank:flat')
  await expect(page).toHaveURL(/map=arx-fatalis-level-8/u)
})

test('the button of the header shows the state of the data directory', async ({ page }) => {
  await seedLayout(page, testLayout)

  // no folder at all: the button carries that state (no level of the game is asked for, so no notice covers the header)
  await page.goto('/')

  const setup = page.locator('header button[aria-label*="Arx data dir"]')

  await expect(setup).toHaveAttribute('aria-label', /No Arx data dir yet/u)

  await setup.click()

  const dialog = page.locator('[role="dialog"][aria-label="Setting up Arx data dir"]')

  await expect(dialog).toBeVisible()

  // the one line about the folder (nothing leaves the tab), then the state of it, then the way in; the two links of the
  // subject are the icons of the title
  await expect(dialog.locator('.lead')).toContainText('nothing is uploaded')
  await expect(dialog.locator('.state-title')).toHaveText('No Arx data dir yet')
  await expect(dialog.locator('.state-name')).toHaveCount(0)
  await expect(dialog.locator('.browse')).toHaveText(/Select Arx data dir/u)

  const links = dialog.locator('.title-actions a')

  await expect(links).toHaveCount(2)
  await expect(links.first()).toHaveAttribute('href', 'https://arx-tools.github.io/wiki/Data_directories')
  await expect(links.first()).toHaveAttribute(
    'aria-label',
    'Read more about data directories on the Arx Libertatis wiki',
  )
  await expect(links.nth(1)).toHaveAttribute('href', /youtu\.be/u)

  // and it closes on Escape, the way the dialogs of the editor do
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // a click on the cover gets out of it too: the dialog does not wait for a critical answer
  await setup.click()
  await expect(dialog).toBeVisible()
  await page.mouse.click(10, 10)
  await expect(dialog).toHaveCount(0)
})

test('the data directory of the header opens the level of the url', async ({ page, browserName }, testInfo) => {
  // a `webkitdirectory` input keeps the relative path of a file only when the **user** picks the folder: chromium
  // drops the paths of the files a test assigns, so the folder of the header can not be driven there. Firefox keeps
  // them; the handler itself is covered by the unit tests of `dataDir.ts`.
  test.skip(browserName === 'chromium', 'chromium drops the relative paths of the assigned files')

  const dataDir = await dataDirOfABlankLevel(testInfo.outputPath('header-data'))

  await seedLayout(page, testLayout)

  // the url names the level, but the folder it names is not there: the map is not in the list, so the blank map opens,
  // and the address bar keeps the link for the folder of the header below (2026-11-23, the map api)
  await page.goto(`/?map=${mapSlugOf('arx:0')}&dataDir=${encodeURIComponent('/no/such/folder')}`)
  await expect(page.getByRole('combobox', { name: /The maps the editor can open/u })).toHaveValue('blank:flat')

  // the button of the header opens the setup dialog, and the state there is the one of the url: a folder is named, even
  // though the level it should hold is not in it
  const setup = page.locator('header button[aria-label*="Arx data dir"]')

  await expect(setup).toBeVisible()
  await expect(setup).toHaveAttribute('aria-label', /The Arx data dir is set/u)

  await setup.click()

  const dialog = page.locator('[role="dialog"][aria-label="Setting up Arx data dir"]')

  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.state-title')).toHaveText('The Arx data dir is set to the following folder')
  await expect(dialog.locator('.state-name')).toContainText('no/such/folder')

  // the folder picker itself is the browser's; the test gives the input the list a pick would (the relative paths and
  // the files), because a directory upload is not the same call in every engine
  const entries = await Promise.all(
    ['fast.fts', 'level0.dlf', 'level0.llf'].map(async (name) => {
      const bytes = await readFile(join(dataDir, 'graph', 'levels', 'level0', name))

      return {
        name,
        path: `header-data/graph/levels/level0/${name}`,
        base64: Buffer.from(bytes).toString('base64'),
      }
    }),
  )

  // the input of the folder is in the header (the dialog only holds the button that presses it: the dialog is teleported
  // to the body, the input is not)
  await page.locator('header input[aria-label="The data directory of the game"]').evaluate((input, list) => {
    // the window of the input, so the test does not reach for the globals of the page
    const view = input.ownerDocument.defaultView

    if (view === null) {
      return
    }

    const transfer = new view.DataTransfer()

    for (const entry of list) {
      const bytes = view.Uint8Array.from(view.atob(entry.base64), (character) => {
        return character.codePointAt(0) ?? 0
      })
      const file = new view.File([bytes], entry.name)

      Object.defineProperty(file, 'webkitRelativePath', { value: entry.path })
      transfer.items.add(file)
    }

    const element = input as HTMLInputElement

    element.files = transfer.files
    element.dispatchEvent(new view.Event('change', { bubbles: true }))
  }, entries)

  // the button of the header keeps the state as its icon. The **flash** of the dialog (the folder named in it, half a
  // second before it closes) is not read here: the close is a timer of the pick and the folder is read before the state
  // shows, so under a load the dialog can go before the name is on it (measured: one run of twelve, the poll of the flash
  // read nothing). The dialog that names the folder is covered by `dataDirDialog.spec.ts`, where no timer closes it
  await expect(setup).toHaveAttribute('aria-label', /The Arx data dir is set/u)

  // the level of the url loads from the folder of the header, no url change needed
  await expect
    .poll(
      async () => {
        return await statOf(page, 'Total faces')
      },
      { timeout: 30_000 },
    )
    .toBe(1)
})
