import { expect, test, type Locator, type Page } from '@playwright/test'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { editorUrlForLevel, nextFrames, seedLayout, setSourceOf, sourceOf } from './support/editor.ts'

/**
 * The layout of the script work: the entity list and the walkable view of the level.
 */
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
 * The editor of the code mirror, as the test reads it through the seam of the component.
 */
type CodeMirrorField = HTMLElement & {
  __arxEditorView?: {
    state: {
      doc: {
        length: number
      }
    }
    dispatch: (spec: unknown) => void
    focus: () => void
  }
}

/**
 * A node of the scene the test reads back.
 */
type ModelNode = {
  readonly children?: readonly ModelNode[]
  readonly geometry?: {
    readonly attributes?: {
      readonly position?: {
        readonly count?: number
      }
    }
  }
  readonly userData?: {
    readonly entityIndex?: unknown
  }
}

/**
 * The canvas of the walkable view, with the scene seam the test reads.
 */
type ViewCanvasLike = HTMLCanvasElement & {
  readonly __arxViewScene?: {
    readonly getObjectByName: (name: string) => ModelNode | undefined
  }
}

/**
 * The model instances of the moment, kept for the comparison with a later read.
 */
type ModelSnapshot = {
  readonly group: ModelNode | undefined
  readonly instances: ReadonlyArray<{ readonly index: number; readonly instance: ModelNode }>
}

/**
 * The window of the page, with the snapshot the test stores on it.
 */
type SnapshotWindow = typeof globalThis & {
  __arxModelSnapshot?: ModelSnapshot
}

/**
 * Puts the caret at the end of a panel, and gives the field the focus.
 *
 * @param panel The field of the panel.
 */
async function putCaretAtEndOf(panel: Locator): Promise<void> {
  const length = await panel.evaluate((node) => {
    return (node as CodeMirrorField).__arxEditorView?.state.doc.length ?? 0
  })

  await panel.focus()
  await panel.evaluate((node, offset) => {
    const editor = (node as CodeMirrorField).__arxEditorView

    if (editor === undefined) {
      return
    }

    editor.dispatch({ selection: { anchor: offset, head: offset } })
    editor.focus()
  }, length)
}

/**
 * Opens the scripts of a row.
 *
 * @param page The page to drive.
 * @param row The row of the entity list.
 *
 * @returns The dialog and the instance panel.
 */
async function openScriptsOf(
  page: Page,
  row: Locator,
): Promise<{ readonly dialog: Locator; readonly instance: Locator }> {
  await row.locator('.scripts').click()

  const dialog = page.locator('[role="dialog"]')
  const instance = dialog.locator('[data-script="instance"] .cm-content')

  await expect(dialog).toBeVisible()
  await expect(instance).toBeEditable()

  return { dialog, instance }
}

/**
 * Keeps the identities of the model instances of the scene for a later comparison.
 *
 * @param canvas The canvas of the walkable view.
 */
async function snapshotModelsOf(canvas: Locator): Promise<void> {
  await canvas.evaluate((node) => {
    const group = (node as ViewCanvasLike).__arxViewScene?.getObjectByName('entity-models')
    const instances: Array<{ readonly index: number; readonly instance: ModelNode }> = []

    for (const child of group?.children ?? []) {
      const index = child.userData?.entityIndex

      if (typeof index === 'number') {
        instances.push({ index, instance: child })
      }
    }

    const store = globalThis as unknown as SnapshotWindow

    store.__arxModelSnapshot = { group, instances }
  })
}

/**
 * Compares the model instances of the scene with the snapshot of the test.
 *
 * @param canvas The canvas of the walkable view.
 *
 * @returns Whether the group is the same, and which entity instances were replaced; `undefined` without a snapshot.
 */
async function changedModelsSinceSnapshotOf(
  canvas: Locator,
): Promise<{ readonly groupSame: boolean; readonly changedIndices: readonly number[] } | undefined> {
  return await canvas.evaluate((node) => {
    const group = (node as ViewCanvasLike).__arxViewScene?.getObjectByName('entity-models')
    const store = globalThis as unknown as SnapshotWindow
    const before = store.__arxModelSnapshot

    if (before === undefined) {
      return undefined
    }

    const current = new Map<number, ModelNode>()

    for (const child of group?.children ?? []) {
      const index = child.userData?.entityIndex

      if (typeof index === 'number') {
        current.set(index, child)
      }
    }

    return {
      groupSame: before.group === group,
      changedIndices: before.instances
        .filter((entry) => {
          return current.get(entry.index) !== entry.instance
        })
        .map((entry) => {
          return entry.index
        })
        .toSorted((left, right) => {
          return left - right
        }),
    }
  })
}

/**
 * Reads the number of the position corners of the mesh of an entity model.
 *
 * @param canvas The canvas of the walkable view.
 * @param entityIndex The index of the entity in the DLF list.
 *
 * @returns The number of the position corners, or `undefined` when the model is not there.
 */
async function entityModelPositionCountOf(canvas: Locator, entityIndex: number): Promise<number | undefined> {
  return await canvas.evaluate((node, index) => {
    const group = (node as ViewCanvasLike).__arxViewScene?.getObjectByName('entity-models')
    const instance = group?.children?.find((child) => {
      return child.userData?.entityIndex === index
    })

    if (instance === undefined) {
      return undefined
    }

    /**
     * Finds the mesh under a node of the scene.
     *
     * @param object The node to look into.
     *
     * @returns The mesh of the node, or `undefined` when the tree has none.
     */
    function meshOf(object: ModelNode): ModelNode | undefined {
      if (object.geometry !== undefined) {
        return object
      }

      for (const child of object.children ?? []) {
        const found = meshOf(child)

        if (found !== undefined) {
          return found
        }
      }

      return undefined
    }

    return meshOf(instance)?.geometry?.attributes?.position?.count
  }, entityIndex)
}

test('closing the script dialog rebuilds only the edited entity, and only after a non-whitespace edit', async ({
  page,
}) => {
  test.setTimeout(120_000)

  await page.setViewportSize({ width: 1631, height: 850 })
  await seedLayout(page, SCRIPT_LAYOUT)
  await page.goto(editorUrlForLevel(8))

  const list = page.locator('[data-widget-kind="entity-list"]')

  await expect(list.locator('.AccordionRow')).toHaveCount(5, { timeout: 90_000 })
  await list.locator('input[aria-label="Search entities"]').fill('human_base')

  const row = list.locator('[data-entity-index]').first()

  await expect(row).toBeVisible()

  const npcIndices = await list.locator('[data-entity-index]').evaluateAll((nodes) => {
    return nodes.map((node) => {
      return Number(node.dataset.entityIndex)
    })
  })
  const index = (await row.getAttribute('data-entity-index')) ?? '0'
  const view = page.locator('[data-widget-kind="3d-view"] [data-entity-models]').first()

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-entity-models'))
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0)

  const canvas = page.locator('[data-widget-kind="3d-view"] canvas').first()

  await snapshotModelsOf(canvas)

  // a close without a change keeps the models of the level
  let opened = await openScriptsOf(page, row)

  await opened.dialog.locator('button[aria-label="Close"]').click()
  await expect(opened.dialog).toHaveCount(0)
  await nextFrames(page, 2)

  expect(await changedModelsSinceSnapshotOf(canvas)).toEqual({ groupSame: true, changedIndices: [] })

  // a change of whitespace only does not rebuild the models either
  opened = await openScriptsOf(page, row)

  await putCaretAtEndOf(opened.instance)
  await page.keyboard.type(' '.repeat(3))

  await expect
    .poll(async () => {
      const text = await sourceOf(opened.instance)

      return text.length
    })
    .toBeGreaterThan(0)
  const whitespace = await sourceOf(opened.instance)

  expect(whitespace.trim()).toBe('')

  await opened.dialog.locator('button[aria-label="Close"]').click()
  await expect(opened.dialog).toHaveCount(0)
  await nextFrames(page, 2)

  expect(await changedModelsSinceSnapshotOf(canvas)).toEqual({ groupSame: true, changedIndices: [] })

  // a non-whitespace change of the instance script rebuilds the model of that entity, and only that one
  opened = await openScriptsOf(page, row)

  await setSourceOf(
    opened.instance,
    ['ON LOAD {', '  USE_MESH "human_base/tweaks/human_chainmail.teo"', '  ACCEPT', '}'].join('\n'),
  )

  await expect
    .poll(async () => {
      const text = await sourceOf(opened.instance)

      return text.includes('human_chainmail')
    })
    .toBe(true)

  await opened.dialog.locator('button[aria-label="Close"]').click()
  await expect(opened.dialog).toHaveCount(0)

  await expect
    .poll(
      async () => {
        const state = await changedModelsSinceSnapshotOf(canvas)

        if (state === undefined) {
          return 'none'
        }

        return state.changedIndices.join(',')
      },
      { timeout: 30_000 },
    )
    .toBe(index)

  const after = await changedModelsSinceSnapshotOf(canvas)

  expect(after?.groupSame).toBe(true)
  expect(after?.changedIndices).toEqual([Number(index)])
  expect(await entityModelPositionCountOf(canvas, Number(index))).toBe(3408)

  // a non-whitespace change of the main script rebuilds the models of the entities that share it
  await snapshotModelsOf(canvas)

  opened = await openScriptsOf(page, row)

  const main = opened.dialog.locator('[data-script="main"] .cm-content')

  await expect(main).toBeEditable()
  await putCaretAtEndOf(main)
  await page.keyboard.type('\n// e2e')

  await expect
    .poll(async () => {
      const text = await sourceOf(main)

      return text.includes('// e2e')
    })
    .toBe(true)

  await opened.dialog.locator('button[aria-label="Close"]').click()
  await expect(opened.dialog).toHaveCount(0)

  const classIndices = npcIndices.toSorted((left, right) => {
    return left - right
  })

  await expect
    .poll(
      async () => {
        const state = await changedModelsSinceSnapshotOf(canvas)

        if (state === undefined) {
          return 'none'
        }

        return state.changedIndices.join(',')
      },
      { timeout: 30_000 },
    )
    .toBe(classIndices.join(','))

  const afterMain = await changedModelsSinceSnapshotOf(canvas)

  expect(afterMain?.groupSame).toBe(true)
  expect(afterMain?.changedIndices).toEqual(classIndices)
})
