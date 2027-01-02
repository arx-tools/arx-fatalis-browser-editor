import { Buffer } from 'node:buffer'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { lineCountOf } from '../../src/editor/modules/editorText/lines.ts'
import { editorUrlForLevel, seedLayout, setSourceOf, sourceOf } from './support/editor.ts'
import { LEVEL_FIXTURE_DIR } from './support/levelFixture.ts'

const SCRIPT_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 420 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
} as const

/**
 * The level files of level 8, as the fixture data dir keeps them.
 */
const LEVEL_FILES = ['level8.dlf', 'fast.fts', 'level8.llf'] as const

/**
 * The path of the main script of the model of the npcs, at the place the game keeps it.
 */
const NPC_SCRIPT_PATH = 'graph/obj3d/interactive/npc/human_base/human_base.asl'

/**
 * Opens the scripts of the first human_base entity of level 8.
 *
 * @param page The page to drive.
 *
 * @returns The main panel and its field and footer.
 */
async function openTheScripts(page: Page): Promise<{
  readonly dialog: Locator
  readonly instance: Locator
  readonly list: Locator
  readonly main: Locator
  readonly panel: Locator
  readonly row: Locator
  readonly footer: Locator
}> {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SCRIPT_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })
  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator('[data-entity-index]').first()

  await expect(row).toBeVisible()
  await row.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')
  const instance = dialog.locator('[data-script="instance"] .cm-content')
  const main = dialog.locator('[data-script="main"] .cm-content')
  const panel = dialog.locator('[data-panel="main"]')
  const footer = panel.locator('.CodeEditorFooter')

  await expect(dialog).toBeVisible()
  await expect(main).toBeEditable()

  return { dialog, instance, list, main, panel, row, footer }
}

/**
 * Reads the box of a visible element.
 *
 * @param locator The element to read.
 *
 * @returns The box of the element.
 */
async function boxOf(locator: Locator): Promise<{
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}> {
  const box = await locator.boundingBox()

  if (box === null) {
    throw new Error('The element has no box.')
  }

  return box
}

/**
 * Hovers an element and checks the text of its tooltip.
 *
 * @remarks
 * A fast move can leave the popper of the previous target on the screen for a moment, so the locator takes the
 * tooltip of the text under the test, and not every visible one.
 *
 * @param page The page to drive.
 * @param locator The element to hover.
 * @param text The text the tooltip has to show.
 */
async function expectTooltipOf(page: Page, locator: Locator, text: string): Promise<void> {
  await locator.hover()
  await expect(
    page.locator('.v-popper--theme-tooltip .v-popper__inner:visible').filter({ hasText: text }),
  ).toContainText(text)
}

test('the ASL editor marks a character ISO 8859-15 has no letter for', async ({ page }) => {
  const { main, panel, footer } = await openTheScripts(page)

  await setSourceOf(main, 'SET #x "😀"\n')

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe('SET #x "😀"\n')

  await expect(footer).toContainText('1 error')
  await expect(panel.locator('.segment-error')).toHaveText('😀')
  await expect(panel.locator('.cm-lineNumbers .cm-gutterElement.diagnostic-line')).toHaveCount(1)

  const toggle = footer.locator('.toggle')

  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')

  const problem = footer.locator('.problem-list li')

  await expect(problem).toHaveCount(1)
  await expect(problem.first()).toContainText('1:9')
  await expect(problem.first()).toContainText('not in ISO 8859-15')
})

test('the ASL editor marks the unknown token of a split command', async ({ page }) => {
  const { main, panel, footer } = await openTheScripts(page)
  const source = 'ON INIT {\n  ACC EPT\n}\n'

  await setSourceOf(main, source)

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe(source)

  await expect(footer).toContainText('1 error')
  await expect(panel.locator('.segment-error')).toHaveText('ACC')
  await expect(panel.locator('.cm-lineNumbers .cm-gutterElement.diagnostic-line')).toHaveCount(1)

  await footer.locator('.toggle').click()

  const problem = footer.locator('.problem-list li')

  await expect(problem).toHaveCount(1)
  await expect(problem.first()).toContainText('2:3')
  await expect(problem.first()).toContainText('Unknown command "ACC".')
})

test('the ASL editor marks an event without a space and the missing brackets', async ({ page }) => {
  const { footer, main, panel } = await openTheScripts(page)
  const source = 'ON INIT{\n  IF ( #x == 1\n    ACCEPT\n'

  await setSourceOf(main, source)

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe(source)

  await expect(footer).toContainText('3 errors')
  await expect(panel.locator('.segment-error')).toHaveCount(3)

  await footer.locator('.toggle').click()

  const problem = footer.locator('.problem-list li')

  await expect(problem).toHaveCount(3)
  await expect(problem.nth(0)).toContainText('The event name and the opening brace need a space between them.')
  await expect(problem.nth(1)).toContainText('Missing closing "}".')
  await expect(problem.nth(2)).toContainText(
    'Missing closing ")". The Arx engine treats parentheses as whitespace, so it can handle this.',
  )
})

test('the ASL editor marks a decimal value assigned to an integer variable', async ({ page }) => {
  const { footer, main, panel } = await openTheScripts(page)

  await setSourceOf(main, 'SET §ez_egy_int 3.2\n')

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe('SET §ez_egy_int 3.2\n')

  await expect(footer).toContainText('1 error')
  await expect(panel.locator('.segment-error')).toHaveText('3.2')

  await footer.locator('.toggle').click()

  const problem = footer.locator('.problem-list li')

  await expect(problem).toHaveCount(1)
  await expect(problem.first()).toContainText('truncates the decimal value "3.2"')
})

test('the entity list marks, aligns and filters the errors of the main and instance scripts', async ({ page }) => {
  const { dialog, instance, list, main, row } = await openTheScripts(page)

  await expect(row.locator('.script-errors')).toHaveCount(0)

  await setSourceOf(main, 'ON INIT {\n  ACC EPT\n}\n')
  await setSourceOf(instance, 'ON INIT {\n  SET #x "😀"\n}\n')

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe('ON INIT {\n  ACC EPT\n}\n')
  await expect
    .poll(async () => {
      return await sourceOf(instance)
    })
    .toBe('ON INIT {\n  SET #x "😀"\n}\n')

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)

  const mainRow = list.locator('.tree-main').filter({ hasText: 'human_base' }).first()
  const errors = row.locator('.script-errors')
  const mainErrors = mainRow.locator('.script-errors')

  await expect(errors).toHaveCount(1)
  await expect(errors).toHaveAttribute('data-script-errors', '1')
  await expect(errors.locator('.error-count')).toHaveText('1')
  await expect(errors.locator('.error-dot')).toHaveCount(1)
  await expect(errors.locator('.error-count')).toHaveCSS('color', 'rgb(255, 0, 0)')
  await expect(mainErrors).toHaveCount(1)
  await expect(mainErrors).toHaveAttribute('data-script-errors', '1')
  await expect(mainErrors.locator('.error-count')).toHaveText('1')
  await expect(mainRow.locator('.edited')).toBeVisible()

  await expectTooltipOf(page, mainErrors, 'The main script has errors')
  await expectTooltipOf(page, errors, 'The instance script has errors')
  await expectTooltipOf(page, mainRow.locator('.edited'), 'The main script has edits')
  await expectTooltipOf(page, row.locator('.edited'), 'The instance script has edits')
  await page.mouse.move(0, 0)

  const errorBox = await boxOf(row.locator('.error-dot'))
  const editedBox = await boxOf(row.locator('.edited'))

  expect(errorBox.x).toBeLessThan(editedBox.x)

  const mainEditedBox = await boxOf(mainRow.locator('.edited'))
  const instanceEditedBox = await boxOf(row.locator('.edited'))

  expect(Math.abs(mainEditedBox.x - instanceEditedBox.x)).toBeLessThanOrEqual(1)

  const mainErrorBox = await boxOf(mainErrors.locator('.error-dot'))

  expect(Math.abs(mainErrorBox.x - errorBox.x)).toBeLessThanOrEqual(1)

  await list.getByRole('searchbox', { name: 'Search entities' }).fill('')

  const filters = list.getByRole('button', { name: 'Filters' })
  const changedFilter = list.getByRole('menuitemcheckbox', { name: 'Has its script changed' })
  const errorFilter = list.getByRole('menuitemcheckbox', { name: 'Has errors in the script' })
  const levelFilter = list.getByRole('menuitemcheckbox', { name: 'Present on the level' })
  const totalText = await list.locator('.total').innerText()
  const levelCount = totalText.replaceAll(/\D/gu, '')

  await filters.click()
  await expect(changedFilter.locator('.filter-indicator.is-edited')).toHaveCount(1)
  await expect(errorFilter.locator('.filter-indicator.is-error')).toHaveCount(1)
  await expect(changedFilter.locator('.filter-total')).toHaveText('(2)')
  await expect(errorFilter.locator('.filter-total')).toHaveText('(2)')
  await expect(levelFilter.locator('.filter-total')).toHaveText(`(${levelCount})`)

  const labelBox = await boxOf(errorFilter.locator('.filter-label > span').first())
  const countBox = await boxOf(errorFilter.locator('.filter-total'))
  const dotBox = await boxOf(errorFilter.locator('.filter-indicator'))
  const optionBox = await boxOf(errorFilter)
  const metaBox = await boxOf(errorFilter.locator('.filter-meta'))

  expect(labelBox.x).toBeLessThan(countBox.x)
  expect(countBox.x + countBox.width).toBeLessThan(dotBox.x)
  expect(Math.abs(optionBox.x + optionBox.width - 8 - (metaBox.x + metaBox.width))).toBeLessThanOrEqual(1)

  await errorFilter.click()
  await expect(errorFilter).toHaveAttribute('aria-checked', 'true')
  await filters.click()

  await expect(mainRow).toBeVisible()
  await expect(list.locator('.instance-row')).toHaveCount(1)
  await expect(list.locator('.instance-row').filter({ hasText: 'camera_0027' })).toHaveCount(0)
})

test('the entity list marks and filters the scripts with an uninterpreted command', async ({ page }) => {
  const { dialog, list, main } = await openTheScripts(page)

  await setSourceOf(main, 'ON INIT {\n  FROB NICATE\n}\n')

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe('ON INIT {\n  FROB NICATE\n}\n')

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)

  const mainRow = list.locator('.tree-main').filter({ hasText: 'human_base' }).first()
  const appearance = mainRow.locator('.script-appearance')

  await expect(appearance).toHaveCount(1)
  await expect(appearance).toHaveAttribute('data-script-appearance', '1')
  await expectTooltipOf(page, appearance, 'Unknown command "frob" in ON INIT')
  await page.mouse.move(0, 0)

  await list.getByRole('button', { name: 'Filters' }).click()
  const filter = list.getByRole('menuitemcheckbox', { name: 'Has an uninterpreted script' })

  await expect(filter.locator('.filter-total')).toHaveText(/^\([1-9]\d*\)$/u)
  await filter.click()
  await expect(filter).toHaveAttribute('aria-checked', 'true')
  await list.getByRole('button', { name: 'Filters' }).click()

  await expect(mainRow).toBeVisible()
  await expect(mainRow.locator('.script-appearance')).toHaveCount(1)
})

test('the changed filter counts the marked rows, not an edit record without a row', async ({ page }) => {
  const { dialog, main } = await openTheScripts(page)

  await setSourceOf(main, 'ON INIT {\n  SET #x 1\n}\n')

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe('ON INIT {\n  SET #x 1\n}\n')

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)

  await expect
    .poll(async () => {
      return await page.evaluate(() => {
        return Object.keys(localStorage).some((key) => {
          return key.startsWith('editedScript:')
        })
      })
    })
    .toBe(true)

  // an edit record of a script no tree row carries: the list does not draw a row for it
  await page.evaluate((mainPath) => {
    const mainKey = Object.keys(localStorage).find((key) => {
      return key.endsWith(`:${mainPath}`)
    })

    if (mainKey === undefined) {
      throw new Error('The main script has no edit record.')
    }

    const value = localStorage.getItem(mainKey)

    if (value === null) {
      throw new Error('The main script has no edit record.')
    }

    const orphanKey = `${mainKey.slice(0, mainKey.length - mainPath.length)}graph/obj3d/interactive/npc/orphan/orphan.asl`
    const stored = JSON.parse(localStorage.getItem('editedScripts') ?? '[]') as unknown

    if (!Array.isArray(stored)) {
      throw new TypeError('The edited script list is not an array.')
    }

    localStorage.setItem(orphanKey, value)
    stored.push(orphanKey)
    localStorage.setItem('editedScripts', JSON.stringify(stored))
  }, NPC_SCRIPT_PATH)

  await page.reload()

  const reloaded = page.locator('[data-widget-kind="entity-list"]')

  await expect(reloaded.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })
  await reloaded.getByRole('button', { name: 'Filters' }).click()

  const changedFilter = reloaded.getByRole('menuitemcheckbox', { name: 'Has its script changed' })

  await expect(changedFilter.locator('.filter-total')).toHaveText('(1)')
})

test('the edited filter shows the player script when it has an edit', async ({ page }) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SCRIPT_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })

  const playerSection = list.locator('.AccordionRow').first()

  await playerSection.locator('.head').click()

  const player = list.locator('.player-row')

  await expect(player).toHaveCount(1)
  await player.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')
  const main = dialog.locator('[data-script="main"] .cm-content')

  await expect(main).toBeEditable()
  await setSourceOf(main, 'ON INIT {\n  SET #x 1\n}\n')

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe('ON INIT {\n  SET #x 1\n}\n')

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)
  await expect(player.locator('.edited')).toHaveCount(1)

  // fold the player section, so the filter has to bring it back open
  await playerSection.locator('.head').click()
  await expect(list.locator('.player-row')).toHaveCount(0)

  const filters = list.getByRole('button', { name: 'Filters' })
  const editedFilter = list.getByRole('menuitemcheckbox', { name: 'Has its script changed' })

  await filters.click()
  await expect(editedFilter.locator('.filter-total')).toHaveText('(1)')
  await editedFilter.click()
  await expect(editedFilter).toHaveAttribute('aria-checked', 'true')
  await filters.click()

  await expect(list.locator('.AccordionRow').first()).toContainText('Player')
  await expect(list.locator('.player-row')).toBeVisible()
  await expect(list.locator('.player-row .edited')).toHaveCount(1)
  await expect(list).not.toContainText('No entity has an edited script.')
})

test('the ASL editor marks a missing model as an error when the data directory is loaded', async ({ page }) => {
  const { main, footer } = await openTheScripts(page)
  const source = 'ON INIT {\n  USE_MESH "not_a_model/not_a_model.teo"\n  ACCEPT\n}\n'

  await setSourceOf(main, source)

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe(source)

  await expect(footer).toContainText('1 error')

  await footer.locator('.toggle').click()

  const problem = footer.locator('.problem-list li')

  await expect(problem).toHaveCount(1)
  await expect(problem).toContainText('Missing model')
  await expect(problem).toContainText('not_a_model/not_a_model.teo')
})

test('the ASL editor marks a missing model as a warning without the data directory', async ({ page }, testInfo) => {
  test.setTimeout(120_000)

  const archive = new JSZip()

  for (const name of LEVEL_FILES) {
    archive.file(name, await readFile(join(LEVEL_FIXTURE_DIR, 'graph', 'levels', 'level8', name)))
  }

  archive.file(NPC_SCRIPT_PATH, 'ON INIT {\n  USE_MESH "not_a_model/not_a_model.teo"\n  ACCEPT\n}\n')

  const zipPath = testInfo.outputPath('missing-model.zip')

  await writeFile(zipPath, Buffer.from(await archive.generateAsync({ type: 'arraybuffer' })))

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SCRIPT_LAYOUT)
  await page.goto(`/?fromZip=${encodeURIComponent(zipPath)}`)

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })

  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator('[data-entity-index]').first()

  await expect(row).toBeVisible()
  await row.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')
  const footer = dialog.locator('[data-panel="main"] .CodeEditorFooter')

  await expect(dialog).toBeVisible()
  await expect(footer).toContainText('1 warning')
  await expect(footer.locator('.toggle')).toHaveClass(/is-warning/u)

  await footer.locator('.toggle').click()

  const problem = footer.locator('.problem-list li')

  await expect(problem).toHaveCount(1)
  await expect(problem).toContainText('Missing model')
  await expect(problem).toContainText('The data directory is not loaded, so this may be a built-in asset.')
})

test('the footer of a panel counts the lines, and switches the whitespace', async ({ page }) => {
  const { dialog, main, footer } = await openTheScripts(page)
  const source = 'ON INIT {\n  NOP\n}\n'

  await setSourceOf(main, source)

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe(source)

  await expect(footer).toContainText(`${String(lineCountOf(source))} lines`)
  await expect(footer).toContainText(`${String(source.length)} characters`)

  const whitespace = footer.locator('.whitespace')

  await expect(whitespace).toHaveAttribute('aria-pressed', 'true')

  await whitespace.hover()

  await expect(page.locator('.v-popper--theme-tooltip .v-popper__inner:visible')).toContainText('Show whitespace')

  await whitespace.click()

  await expect(whitespace).toHaveAttribute('aria-pressed', 'false')

  // the marks of the whitespace leave the field of the panel too
  await expect(dialog.locator('[data-script="main"] .cm-highlightSpace')).toHaveCount(0)

  // the switch under the other panel is the switch of that panel: the two are not one (2026-12-13, the owner)
  await expect(dialog.locator('[data-panel="instance"] .CodeEditorFooter .whitespace')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('the ASL editor marks a zero maximum of the random variable as an error', async ({ page }) => {
  const { footer, main, panel } = await openTheScripts(page)
  const source = 'SET #x ^RND_0\n'

  await setSourceOf(main, source)

  await expect
    .poll(async () => {
      return await sourceOf(main)
    })
    .toBe(source)

  await expect(footer).toContainText('1 error')
  await expect(panel.locator('.segment-error')).toHaveText('^RND_0')

  await footer.locator('.toggle').click()

  const problem = footer.locator('.problem-list li')

  await expect(problem).toHaveCount(1)
  await expect(problem).toContainText('A zero maximum causes an infinite loop in all Arx Fatalis versions')
  await expect(problem).toContainText('^rnd_1')
})
