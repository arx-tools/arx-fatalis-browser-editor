import { expect, test, type Locator, type Page } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import type { LayoutNode } from '../../src/editor/modules/layout/layoutNode.ts'
import { editorUrl, seedLayout, waitForLayoutSettled } from './support/editor.ts'

/**
 * The layout of the mixed group tests: the room and the group inspector on the left, the light inspector and the entity
 * list on the right.
 *
 * @remarks
 * The face selection starts with a room row, the light and the entity come from their lists, and the spawn from the
 * Player group of the entity list: the kinds are reachable without the pointer lock. The spawn is selected beside them
 * to prove that the group leaves it out.
 *
 * @returns The tree to put into the storage.
 */
function mixedGroupLayout(): LayoutNode {
  return {
    type: 'split',
    orientation: 'horizontal',
    sizes: [
      { kind: 'fixed', px: 350 },
      { kind: 'auto', ratio: 1 },
      { kind: 'fixed', px: 350 },
    ],
    children: [
      {
        type: 'split',
        orientation: 'vertical',
        sizes: [
          { kind: 'auto', ratio: 1 },
          { kind: 'auto', ratio: 1 },
        ],
        children: [
          { type: 'widget', kind: WIDGET_KINDS.roomInspector },
          { type: 'widget', kind: WIDGET_KINDS.groupInspector },
        ],
      },
      { type: 'widget', kind: WIDGET_KINDS.view3d },
      {
        type: 'split',
        orientation: 'vertical',
        sizes: [
          { kind: 'auto', ratio: 1 },
          { kind: 'auto', ratio: 1 },
        ],
        children: [
          { type: 'widget', kind: WIDGET_KINDS.lightInspector },
          { type: 'widget', kind: WIDGET_KINDS.entityList },
        ],
      },
    ],
  }
}

/**
 * The widgets and the rows of a mixed group, after the group was made.
 */
type MixedGroupPage = {
  readonly entity: Locator
  readonly groups: Locator
  readonly lights: Locator
  readonly list: Locator
  readonly player: Locator
  readonly row: Locator
}

/**
 * Opens level 8 with the mixed group layout, picks a room, a light, an entity and the spawn, and groups the rest.
 *
 * @param page The page to drive.
 *
 * @returns The widgets and the rows the cases read back.
 */
async function openMixedGroup(page: Page): Promise<MixedGroupPage> {
  await page.setViewportSize({ width: 1631, height: 1000 })
  await seedLayout(page, mixedGroupLayout())
  await page.goto(editorUrl())
  await waitForLayoutSettled(page)

  const rooms = page.locator('[data-widget-kind="room-inspector"]')
  const lights = page.locator('[data-widget-kind="light-inspector"]')
  const list = page.locator('[data-widget-kind="entity-list"]')
  const groups = page.locator('[data-widget-kind="group-inspector"]')

  await expect(rooms.locator('li.room').first()).toBeVisible({ timeout: 60_000 })
  await expect(lights.locator('.light').first()).toBeVisible({ timeout: 60_000 })

  // a room gives the faces, and the Shift of the other lists adds the other kinds beside them
  await rooms.locator('li.room').first().click()
  await expect(rooms.locator('li.room').first()).toHaveClass(/is-selected/u)
  await lights
    .locator('.light')
    .first()
    .click({ modifiers: ['Shift'] })

  const search = list.locator('input[aria-label="Search entities"]')

  await expect(search).toBeVisible()
  await search.fill('human_base')

  const entity = list.locator('[data-entity-index="1"]')

  await expect(entity).toHaveCount(1)
  await entity.locator('.name').click({ modifiers: ['Shift'] })

  const playerSection = list.locator('.AccordionRow', { hasText: 'Player' }).first()

  await playerSection.locator('.head').click()

  const player = list.locator('.player-row')

  await expect(player).toBeVisible()
  await player.locator('.name').click({ modifiers: ['Shift'] })

  await page.keyboard.press('ControlOrMeta+g')

  const row = groups.locator('li.group').first()

  await expect(groups.locator('li.group')).toHaveCount(1)

  // the count line is the total of the elements, and the row folds the breakdown out, one kind on a line
  await expect(row.locator('.count')).toHaveText(/^\d[\s\d]* elements$/u)
  await row.locator('.group-expand').click()

  const parts = row.locator('.member-list li')

  await expect(parts).toHaveCount(3)
  await expect(parts.nth(0)).toContainText('faces')
  await expect(parts.nth(1)).toHaveText('1 light')
  await expect(parts.nth(2)).toHaveText('1 entity')
  await expect(parts.nth(3)).toHaveCount(0)

  return { entity, groups, lights, list, player, row }
}

/**
 * Reads the total of a list, as its heading shows it.
 *
 * @param widget The widget whose heading shows the total.
 *
 * @returns The number of the total.
 */
async function totalOf(widget: Locator): Promise<number> {
  const text = await widget.locator('.total').innerText()

  return Number(text.replaceAll(/\D/gu, ''))
}

test('a group holds faces, a light and an entity, and its row picks them all', async ({ page }) => {
  const { entity, lights, player, row } = await openMixedGroup(page)

  // the selection is the whole group, and every kind of it reads as selected; the spawn is left out of both
  await expect(row).toHaveClass(/is-selected/)
  await expect(lights.locator('.light').first()).toHaveClass(/is-selected/)
  await expect(entity).toHaveAttribute('data-selected', 'true')
  await expect(player).toHaveAttribute('data-selected', 'false')

  // a click on the row that is the whole selection takes it away, and the next puts every kind back
  await row.locator('.line').click()
  await expect(lights.locator('.light').first()).not.toHaveClass(/is-selected/)

  // an open row of no selection keeps the wash on the header alone, wherever the pointer stands
  await page.mouse.move(2, 2)
  await row.locator('.member-list').hover()

  const backgrounds = await row.evaluate((node) => {
    const line = node.querySelector('.line')
    const list = node.querySelector('.member-list')

    if (line === null || list === null) {
      return undefined
    }

    return { line: getComputedStyle(line).backgroundColor, list: getComputedStyle(list).backgroundColor }
  })

  expect(backgrounds?.line).not.toBe('rgba(0, 0, 0, 0)')
  expect(backgrounds?.list).toBe('rgba(0, 0, 0, 0)')

  await row.locator('.line').click()
  await expect(row).toHaveClass(/is-selected/)
  await expect(lights.locator('.light').first()).toHaveClass(/is-selected/)
  await expect(entity).toHaveAttribute('data-selected', 'true')
  await expect(player).toHaveAttribute('data-selected', 'false')
})

test('hiding a mixed group clears its selection, and its hidden light stays editable through the list', async ({
  page,
}) => {
  const { entity, lights, row } = await openMixedGroup(page)
  const eye = row.locator('button[aria-pressed]')

  await expect(eye).toHaveAttribute('aria-pressed', 'true')
  await expect(row).toHaveClass(/is-selected/)

  await eye.click()
  await expect(eye).toHaveAttribute('aria-pressed', 'false')

  // the hidden members leave the selection with the group, and the row stops reading selected
  await expect(row).not.toHaveClass(/is-selected/)
  await expect(lights.locator('.light').first()).not.toHaveClass(/is-selected/)
  await expect(entity).toHaveAttribute('data-selected', 'false')

  // a hidden light can still be picked from its list: hiding keeps the members editable
  await lights.locator('.light').first().click()
  await expect(lights.locator('.light').first()).toHaveClass(/is-selected/)
  await expect(entity).toHaveAttribute('data-selected', 'false')

  await page.keyboard.press('c')
  await expect(lights.locator('.light').first()).not.toHaveClass(/is-selected/)

  // showing the group does not select its members back
  await eye.click()
  await expect(eye).toHaveAttribute('aria-pressed', 'true')
  await expect(row).not.toHaveClass(/is-selected/)
})

test('the copy of a mixed group keeps the faces, the light and the entity', async ({ page }) => {
  test.setTimeout(120_000)

  const { groups, lights, list, player, row } = await openMixedGroup(page)

  await row.locator('button[aria-label^="Rename "]').click()

  const field = row.locator('.rename')

  await expect(field).toBeVisible()
  await field.fill('mixed')
  await page.keyboard.press('Enter')
  await expect(row).toContainText('mixed')

  const lightTotalBefore = await totalOf(lights)
  const entityTotalBefore = await totalOf(list)

  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')

  await expect(groups.locator('li.group')).toHaveCount(2)

  const copy = groups.locator('li.group').nth(1)

  await expect(copy).toContainText('mixed copy 1')
  await expect(copy.locator('.count')).toHaveText(/^\d[\s\d]* elements$/u)
  await expect(copy).toHaveClass(/is-selected/)

  await copy.locator('.group-expand').click()

  const copyParts = copy.locator('.member-list li')

  await expect(copyParts).toHaveCount(3)
  await expect(copyParts.nth(0)).toContainText('faces')
  await expect(copyParts.nth(1)).toHaveText('1 light')
  await expect(copyParts.nth(2)).toHaveText('1 entity')
  await expect(copy.locator('.member-list')).not.toContainText('player')

  // the original group holds no player either, and the copies are in the level
  await expect(groups.locator('li.group').first().locator('.member-list')).not.toContainText('player')

  await expect
    .poll(async () => {
      return await totalOf(lights)
    })
    .toBe(lightTotalBefore + 1)
  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(entityTotalBefore + 1)
  await expect(player).toHaveAttribute('data-selected', 'false')
})
