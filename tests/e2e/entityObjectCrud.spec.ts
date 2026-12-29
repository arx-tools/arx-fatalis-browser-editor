import { expect, test, type Locator } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { accordionValueOf, editorUrlForLevel, seedLayout } from './support/editor.ts'

/**
 * The delete and the clipboard of the picked entities and lights.
 *
 * @remarks
 * The second half of TODO 372: a delete of the selection is one step of the history (the `Delete` key and the trash of
 * the heading are the two doors of it), and the clipboard of the editor is one for the faces, the lights and the
 * entities: a copy takes the picks, and a paste puts the copies at the end of their own lists, at the place they were
 * copied from, and selects them.
 *
 * The specs drive the list of the entities and the light inspector, which read the level the run loads from its fixture
 * data dir: no pointer lock is needed, the widgets take the clipboard keys in the editor mode as well.
 */

/**
 * The layout of the entity work: the list of the entities on the left, the walkable view in the middle.
 */
const ENTITY_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
} as const

/**
 * The layout of the history test: the entity list, the undo row and the view.
 */
const ENTITY_HISTORY_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [
        { kind: 'fixed', px: 50 },
        { kind: 'auto', ratio: 1 },
      ],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.undoRedo },
        { type: 'widget', kind: WIDGET_KINDS.view3d },
      ],
    },
  ],
} as const

/**
 * The layout of the selection: the list of the entities on the left, the selection inspector next to it.
 */
const ENTITY_SELECTION_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.entityList },
    { type: 'widget', kind: WIDGET_KINDS.selectionInspector },
  ],
} as const

/**
 * The layout of the light work: the light inspector on the left, the walkable view in the middle.
 */
const LIGHT_LAYOUT = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [
    { kind: 'fixed', px: 360 },
    { kind: 'auto', ratio: 1 },
  ],
  children: [
    { type: 'widget', kind: WIDGET_KINDS.lightInspector },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
} as const

/**
 * Reads the total a widget says in its heading, like `Total: 445`.
 *
 * @param widget The widget to read.
 *
 * @returns The number of the heading.
 */
async function totalOf(widget: Locator): Promise<number> {
  const text = await widget.locator('.total').innerText()
  const match = /Total: (?<total>[\d ]+)/u.exec(text)

  if (match?.groups?.total === undefined) {
    throw new Error(`the heading of the widget says no total: ${text}`)
  }

  return Number(match.groups.total.replaceAll(' ', ''))
}

/**
 * Waits until a widget's heading says a level of its own, and gives its total.
 *
 * @remarks
 * The heading says `Total: 0` while the level is on its way, so the wait is on a number above zero: the level of the
 * run fills the list from its fixture data directory.
 *
 * @param widget The widget to read.
 *
 * @returns The number of the heading.
 */
async function waitForTotalOf(widget: Locator): Promise<number> {
  await expect
    .poll(
      async () => {
        return await totalOf(widget).catch(() => {
          return 0
        })
      },
      { timeout: 90_000 },
    )
    .toBeGreaterThan(0)

  return await totalOf(widget)
}

/**
 * Waits until the entity list has its entities of the level, and gives its total.
 *
 * @remarks
 * The heading already shows the player (Total: 1) while the level is on its way, so a total above one is the sign that
 * the level's entities arrived: the rows themselves sit under the closed folders until the search opens them.
 *
 * @param list The entity list widget.
 *
 * @returns The number of the heading.
 */
async function waitForEntityList(list: Locator): Promise<number> {
  await expect
    .poll(
      async () => {
        return await totalOf(list).catch(() => {
          return 0
        })
      },
      { timeout: 90_000 },
    )
    .toBeGreaterThan(1)

  return await totalOf(list)
}

/**
 * Waits until the light inspector draws a row.
 *
 * @param widget The light inspector.
 */
async function waitForLights(widget: Locator): Promise<void> {
  await expect(widget.locator('.light').first()).toBeVisible({ timeout: 90_000 })
}

test('the delete of the picked entities is one step, and the undo puts them back', async ({ page }) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()

  const total = await waitForEntityList(list)

  // the search opens the folders and leaves the rows of the npcs: a click picks one of them. The field gives the focus
  // back, or the clipboard keys would reach its text instead of the level
  await list.locator('input[aria-label="Search entities"]').fill('human_base')
  await list.locator('input[aria-label="Search entities"]').blur()

  const rows = list.locator('[data-entity-index]')

  await expect
    .poll(async () => {
      return await rows.count()
    })
    .toBeGreaterThan(1)

  const rowCount = await rows.count()

  await rows.first().click()
  await expect(rows.first()).toHaveAttribute('data-selected', 'true')

  // the trash of the heading is the other door of the `Delete` key
  await list.locator('.delete').click()

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total - 1)
  await expect(rows).toHaveCount(rowCount - 1)

  // the step is one step: the undo puts the entity back, and the selection is dropped with it
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total)
  await expect(rows).toHaveCount(rowCount)
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(0)

  // the Shift gathers two of them, and the same key takes both of them out in one step
  await rows.nth(0).click()
  await rows.nth(1).click({ modifiers: ['Shift'] })
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(2)

  await page.keyboard.press('Delete')

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total - 2)
  await expect(rows).toHaveCount(rowCount - 2)

  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total)
  await expect(rows).toHaveCount(rowCount)
})

test('the copied entity pastes at the end of the list, and the copy is the selection', async ({ page }) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()

  const total = await waitForEntityList(list)
  const view = page.locator('[data-widget-kind="3d-view"] [data-entity-models]').first()
  const canvas = page.locator('[data-widget-kind="3d-view"] canvas.stage').first()

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-entity-models'))
      },
      { timeout: 60_000 },
    )
    .toBe(total - 1)

  // the models of the entities before the copy: the copy keeps the group and every instance in it, and only adds the
  // model of the new entity
  await canvas.evaluate((node) => {
    const scene = (
      node as HTMLCanvasElement & {
        readonly __arxViewScene?: {
          readonly getObjectByName: (name: string) => { readonly children: unknown[] } | undefined
        }
      }
    ).__arxViewScene
    const group = scene?.getObjectByName('entity-models')
    const store = globalThis as unknown as {
      __entityModelSnapshot?: { readonly group: unknown; readonly children: unknown[] }
    }

    if (group === undefined) {
      store.__entityModelSnapshot = undefined

      return
    }

    store.__entityModelSnapshot = { group, children: [...group.children] }
  })

  await list.locator('input[aria-label="Search entities"]').fill('human_base')
  await list.locator('input[aria-label="Search entities"]').blur()

  const rows = list.locator('[data-entity-index]')

  await expect
    .poll(async () => {
      return await rows.count()
    })
    .toBeGreaterThan(0)

  await rows.first().click()
  await expect(rows.first()).toHaveAttribute('data-selected', 'true')

  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')

  // the copy is the last entity of the list, and the list selects it: the row says it is the pick
  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total + 1)
  await expect(list.locator(`[data-entity-index="${String(total - 1)}"]`)).toHaveAttribute('data-selected', 'true')
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(1)

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-entity-models'))
      },
      { timeout: 60_000 },
    )
    .toBe(total)

  const kept = await canvas.evaluate((node) => {
    const scene = (
      node as HTMLCanvasElement & {
        readonly __arxViewScene?: {
          readonly getObjectByName: (name: string) => { readonly children: unknown[] } | undefined
        }
      }
    ).__arxViewScene
    const group = scene?.getObjectByName('entity-models')
    const store = globalThis as unknown as {
      __entityModelSnapshot?: { readonly group: unknown; readonly children: readonly unknown[] }
    }
    const before = store.__entityModelSnapshot

    if (group === undefined || before === undefined) {
      return undefined
    }

    return {
      groupSame: before.group === group,
      kept: before.children.every((child) => {
        return group.children.includes(child)
      }),
    }
  })

  expect(kept).toEqual({ groupSame: true, kept: true })

  // the paste is one step: the undo takes the copy out
  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total)
  await expect(list.locator(`[data-entity-index="${String(total - 1)}"]`)).toHaveCount(0)
})

test('copying two picked entities pastes both of them and selects both', async ({ page }) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()

  const total = await waitForEntityList(list)

  await list.locator('input[aria-label="Search entities"]').fill('human_base')
  await list.locator('input[aria-label="Search entities"]').blur()

  const rows = list.locator('[data-entity-index]')

  await expect(rows.first()).toBeVisible()

  await rows.nth(0).click()
  await rows.nth(1).click({ modifiers: ['Shift'] })
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(2)

  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total + 2)
  await expect(list.locator('[data-entity-index][data-selected="true"]')).toHaveCount(2)

  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total)
})

test('the undo of a deleted entity brings its model back in the same frame', async ({ page }) => {
  test.setTimeout(120_000)

  // Hold the model files of the shortened list, so the undo runs while the reload of that list is still in front of
  // the view. The fetch itself is held, not the network request: the list may be served from the browser cache, and
  // the reload still has to stay pending for the test.
  await page.addInitScript(() => {
    const control = globalThis as typeof globalThis & {
      __holdEntityModelFetches?: boolean
      __releaseEntityModelFetches?: () => void
    }
    const originalFetch = fetch
    const { promise: modelFetchGate, resolve: releaseModelFetches } = Promise.withResolvers<void>()

    control.__holdEntityModelFetches = false
    control.__releaseEntityModelFetches = releaseModelFetches

    Reflect.set(globalThis, 'fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
      const [input] = args
      let url: string

      if (typeof input === 'string') {
        url = input
      } else if (input instanceof URL) {
        url = input.href
      } else {
        url = input.url
      }

      const path = new URL(url, globalThis.location.href).searchParams.get('path') ?? ''

      if (control.__holdEntityModelFetches === true && path.endsWith('.ftl')) {
        await modelFetchGate
      }

      return await originalFetch(...args)
    })
  })

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_HISTORY_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')
  const view = page.locator('[data-widget-kind="3d-view"] [data-entity-models]').first()

  await expect(list).toBeVisible()

  const total = await waitForEntityList(list)

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-entity-models'))
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)

  const models = Number(await view.getAttribute('data-entity-models'))

  await page.evaluate(() => {
    const control = globalThis as typeof globalThis & {
      __holdEntityModelFetches?: boolean
    }

    control.__holdEntityModelFetches = true
  })

  await list.locator('input[aria-label="Search entities"]').fill('human_base')
  await list.locator('input[aria-label="Search entities"]').blur()
  await list.locator('[data-entity-index]').first().click()
  await list.locator('.delete').click()

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total - 1)

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-entity-models'))
      },
      { timeout: 30_000 },
    )
    .toBe(0)

  // the history takes its step after the interval of two actions, not while the delete is still in front of it
  await page.waitForTimeout(600)

  // the undo runs in the page, and the next frame already shows the cached group of the models
  const restored = await page.evaluate(async () => {
    const button = globalThis.document.querySelector<HTMLButtonElement>(
      '[data-widget-kind="undo-redo"] button[aria-label^="Undo"]',
    )

    if (button === null) {
      throw new Error('the undo button is not on the screen')
    }

    button.click()

    return await new Promise<string | null>((resolve) => {
      globalThis.requestAnimationFrame(() => {
        const widget = globalThis.document.querySelector('[data-widget-kind="3d-view"] [data-entity-models]')

        resolve((widget as HTMLElement | null)?.dataset.entityModels ?? null)
      })
    })
  })

  expect(Number(restored)).toBe(models)

  await page.evaluate(() => {
    const control = globalThis as typeof globalThis & {
      __holdEntityModelFetches?: boolean
      __releaseEntityModelFetches?: () => void
    }

    control.__holdEntityModelFetches = false
    control.__releaseEntityModelFetches?.()
  })
})

test('the picked lights are deleted and copied from the inspector', async ({ page }) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, LIGHT_LAYOUT)
  await page.goto(editorUrlForLevel(0))

  const inspector = page.locator('[data-widget-kind="light-inspector"]')

  await expect(inspector).toBeVisible()
  await waitForLights(inspector)

  const total = await waitForTotalOf(inspector)
  const rows = inspector.locator('.light')

  await rows.first().click()
  await expect(inspector.locator('.selection')).toContainText('1 selected')

  // the trash of the heading takes the picked light out, in one step
  await inspector.locator('.delete').click()

  await expect
    .poll(async () => {
      return await totalOf(inspector)
    })
    .toBe(total - 1)

  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await totalOf(inspector)
    })
    .toBe(total)

  // the copy takes the pick, and the paste puts a copy at the end of the list, which is the new selection
  await waitForLights(inspector)
  await inspector.locator('.light').first().click()
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')

  await expect
    .poll(async () => {
      return await totalOf(inspector)
    })
    .toBe(total + 1)
  await expect(inspector.locator('.selection')).toContainText('1 selected')
  await expect(inspector.locator(`[data-light-index="${String(total)}"]`)).toHaveClass(/is-selected/)

  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await totalOf(inspector)
    })
    .toBe(total)

  // two lights of the selection go through the clipboard in one step
  await inspector.locator('.light').nth(0).click()
  await inspector
    .locator('.light')
    .nth(1)
    .click({ modifiers: ['Shift'] })
  await expect(inspector.locator('.selection')).toContainText('2 selected')
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')

  await expect
    .poll(async () => {
      return await totalOf(inspector)
    })
    .toBe(total + 2)
  await expect(inspector.locator('.selection')).toContainText('2 selected')

  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await totalOf(inspector)
    })
    .toBe(total)

  // the copy of a selected row copies the whole selection with it
  const copyRow = inspector.locator('.light').nth(0)
  const copyIndex = await copyRow.getAttribute('data-light-index')

  await copyRow.click()
  await inspector
    .locator('.light')
    .nth(1)
    .click({ modifiers: ['Shift'] })
  await expect(inspector.locator(`.light[data-light-index="${copyIndex ?? ''}"]`)).toHaveClass(/is-selected/)
  await inspector.locator(`.light[data-light-index="${copyIndex ?? ''}"] button.copy`).click()

  await expect
    .poll(async () => {
      return await totalOf(inspector)
    })
    .toBe(total + 2)
  await expect(inspector.locator('.selection')).toContainText('2 selected')

  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await totalOf(inspector)
    })
    .toBe(total)
})

test('the selection inspector lists every picked entity, not only the focus', async ({ page }) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_SELECTION_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')
  const inspector = page.locator('[data-widget-kind="selection-inspector"]')

  await expect(list).toBeVisible()
  await expect(inspector).toBeVisible()

  await waitForEntityList(list)

  await list.locator('input[aria-label="Search entities"]').fill('human_base')
  await list.locator('input[aria-label="Search entities"]').blur()

  const rows = list.locator('[data-entity-index]')

  await expect
    .poll(async () => {
      return await rows.count()
    })
    .toBeGreaterThan(1)

  // the Shift gathers two of the entities: the inspector counts both of them, not only the focus (TODO 372)
  await rows.nth(0).click()
  await rows.nth(1).click({ modifiers: ['Shift'] })

  await expect
    .poll(async () => {
      return await accordionValueOf(page, WIDGET_KINDS.selectionInspector, 'Entities')
    })
    .toBe('2')

  // the fold of the row opens with the pick, and it lists both of them, with the name the list gives them
  await expect(inspector.locator('.group li').first()).toBeVisible()

  const names = await inspector.locator('.group li').allInnerTexts()
  const picked = await Promise.all(
    [0, 1].map(async (at) => {
      return await rows.nth(at).locator('.name').innerText()
    }),
  )

  expect(names).toEqual(expect.arrayContaining(picked))
})

test('the trash of an entity row deletes that entity, and the player row has no delete', async ({ page }) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, ENTITY_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list).toBeVisible()

  const total = await waitForEntityList(list)

  // the player sits in its own section, and carries no delete: the spawn is not an entity
  await list.locator('.AccordionRow', { hasText: 'Player' }).locator('.head').click()

  const playerRow = list.locator('.player-row')

  await expect(playerRow).toBeVisible()
  await expect(playerRow.getByRole('button', { name: /^Delete entity /u })).toHaveCount(0)

  await list.locator('input[aria-label="Search entities"]').fill('human_base')
  await list.locator('input[aria-label="Search entities"]').blur()

  const rows = list.locator('[data-entity-index]')

  await expect(rows.first()).toBeVisible()

  const rowCount = await rows.count()

  await rows
    .first()
    .getByRole('button', { name: /^Delete entity /u })
    .click()

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total - 1)
  await expect(rows).toHaveCount(rowCount - 1)

  await page.keyboard.press('Control+z')

  await expect
    .poll(async () => {
      return await totalOf(list)
    })
    .toBe(total)
  await expect(rows).toHaveCount(rowCount)
})
