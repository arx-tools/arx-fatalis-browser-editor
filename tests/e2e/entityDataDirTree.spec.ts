import { expect, test } from '@playwright/test'
import { editorUrl } from './support/editor.ts'

test('the entity tree lists the mains of the data directory and the instances of the level, and opens their scripts', async ({
  page,
}) => {
  test.setTimeout(120_000)

  await page.goto(editorUrl())

  await expect(page.locator('.lm-DockPanel-widget').first()).toBeVisible()
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Entities' }).click()

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })
  await expect(list.locator('.AccordionRow', { hasText: 'npc' }).locator('.folder-icon svg')).toHaveAttribute(
    'fill',
    'currentColor',
  )
  await expect(list.locator('.AccordionRow', { hasText: 'fix_inter' }).locator('.folder-icon svg')).toHaveAttribute(
    'fill',
    'none',
  )
  // the player is always on the level: its main script is its instance, so the folder stays solid
  await expect(list.locator('.AccordionRow', { hasText: 'Player' }).locator('.folder-icon svg')).toHaveAttribute(
    'fill',
    'currentColor',
  )

  const filters = list.getByRole('button', { name: 'Filters' })
  const onlyLevelEntities = list.getByRole('menuitemcheckbox', { name: 'Present on the level' })

  await filters.click()
  await onlyLevelEntities.click()
  await expect(onlyLevelEntities).toHaveAttribute('aria-checked', 'true')
  await expect(list.locator('.AccordionRow', { hasText: 'fix_inter' })).toHaveCount(0)
  await expect(list.locator('.AccordionRow')).toHaveCount(4)
  await onlyLevelEntities.click()
  await expect(onlyLevelEntities).toHaveAttribute('aria-checked', 'false')
  await filters.click()
  await expect(list.locator('.AccordionRow')).toHaveCount(5)

  await list.locator('.AccordionRow', { hasText: 'npc' }).locator('.head').click()

  const goblinFolder = list.locator('.tree-folder', { hasText: 'goblin_base' })
  const humanBaseFolder = list.locator('.tree-folder', { hasText: 'human_base' }).first()

  await expect(list.locator('.row.instance-row[data-entity-index]')).toHaveCount(0)
  await expect(goblinFolder).toHaveCount(1, { timeout: 60_000 })
  await expect(goblinFolder.locator('.tree-folder-icon')).toHaveAttribute('fill', 'none')
  await expect(humanBaseFolder.locator('.tree-folder-icon')).toHaveAttribute('fill', 'currentColor')
  await goblinFolder.click()

  const goblinMain = list.locator('.tree-main', { hasText: 'goblin_base' })

  await expect(goblinMain).toHaveCount(1)
  await expect(list.locator('.row.instance-row', { hasText: 'goblin_base_0005' })).toHaveCount(0)
  await expect(list.locator('.tree-separator')).toHaveCount(0)

  await goblinMain.click()
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)

  await goblinMain.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')

  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('aria-label', 'Main script of goblin_base')
  await expect(dialog.locator('.scripts')).toHaveClass(/is-single/u)
  await expect(dialog.locator('[data-script="main"] .cm-content')).toBeEditable()
  await expect(dialog.locator('[data-script="instance"]')).toHaveCount(0)

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)

  await humanBaseFolder.click()

  const levelInstance = list.locator('.row.instance-row[data-entity-index]', { hasText: 'human_base_' }).first()

  await expect(levelInstance).toHaveCount(1, { timeout: 60_000 })
  await expect(levelInstance.locator('.add')).toHaveCount(0)
  await expect(list.locator('.tree-main', { hasText: 'human_base' }).first().locator('.add')).toHaveCount(0)

  const rawInstanceName = await levelInstance.locator('.name').innerText()
  const instanceName = rawInstanceName.trim()

  await expect(levelInstance.locator('.jump + .scripts')).toHaveCount(1)
  await levelInstance.locator('.scripts').click()
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('aria-label', `Scripts of ${instanceName}`)
  await expect(dialog.locator('.scripts')).not.toHaveClass(/is-single/u)
  await expect(dialog.locator('[data-script="main"] .cm-content')).toBeEditable()
  await expect(dialog.locator('[data-script="instance"] .cm-content')).toBeEditable()

  await dialog.locator('button[aria-label="Close"]').click()
  await expect(dialog).toHaveCount(0)

  const before = await list.locator('.total').innerText()

  await goblinFolder.locator('.add').click()
  await expect
    .poll(async () => {
      return await list.locator('.row.instance-row[data-entity-index]', { hasText: 'goblin_base_' }).count()
    })
    .toBe(1)
  await expect(list.locator('.total')).not.toHaveText(before)
})

test('an FTL model folder without a main script gets a main and a folder plus', async ({ page }) => {
  test.setTimeout(120_000)

  await page.goto(editorUrl())
  await expect(page.locator('.lm-DockPanel-widget').first()).toBeVisible()
  await page.locator('header button[aria-label="Presets"]').click()
  await page.locator('.preset-menu .preset-row', { hasText: 'Entities' }).click()

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()
  await list.locator('.AccordionRow', { hasText: 'fix_inter' }).locator('.head').click()

  const lightDoorFolder = list.locator('.tree-folder', { hasText: 'light_door' }).first()

  await expect(lightDoorFolder).toHaveCount(1, { timeout: 60_000 })
  await expect(lightDoorFolder.locator('.add')).toHaveCount(1)
  await lightDoorFolder.click()

  const lightDoorMain = list.locator('.tree-main', { hasText: 'light_door' }).first()

  // the fixture has the model of light_door but no main script: the tree adds the main from the model, and the folder
  // carries the plus, not the main row
  await expect(lightDoorMain).toHaveCount(1)
  await expect(lightDoorMain.locator('.add')).toHaveCount(0)

  const before = await list.locator('.total').innerText()

  await lightDoorFolder.locator('.add').click()
  await expect(list.locator('.total')).not.toHaveText(before)

  await page.keyboard.press('ControlOrMeta+z')
  await expect(list.locator('.total')).toHaveText(before)
})
