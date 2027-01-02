import { Buffer } from 'node:buffer'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, test, type Locator } from '@playwright/test'
import { AdditiveBlending, FrontSide } from 'three'
import { WIDGET_KINDS } from '../../src/editor/modules/layout/widgetKinds.ts'
import { seedLayout } from './support/editor.ts'
import { LEVEL_FIXTURE_DIR } from './support/levelFixture.ts'

/**
 * The three files of level 8, as the fixture data dir keeps them.
 */
const LEVEL_FILES = ['level8.dlf', 'fast.fts', 'level8.llf'] as const

/**
 * The model of the npcs, at the path the data directory keeps it at.
 */
const NPC_MODEL_PATH = 'graph/obj3d/interactive/npc/human_base/human_base.ftl'

/**
 * The folder of the tweaks of the npcs, at the path the data directory keeps it at.
 */
const NPC_TWEAK_FOLDER = 'graph/obj3d/interactive/npc/human_base/tweaks'

/**
 * The main script of the npcs, at the path the data directory keeps it at.
 */
const NPC_SCRIPT_PATH = 'graph/obj3d/interactive/npc/human_base/human_base.asl'

/**
 * A texture the guard skin of the chainmail swaps in, with an extension other than the one the FTL writes.
 */
const SACRED_BODY_TEXTURE_PATH = 'graph/obj3d/textures/npc_human_chainmail_sacred_body.jpg'

/**
 * The file of that texture, outside the model fixture folder, so it does not enter the shared data dir.
 */
const SACRED_BODY_TEXTURE_FIXTURE = join('tests', 'e2e', 'fixtures', 'textures', 'npc_human_chainmail_sacred_body.jpg')

/**
 * The tweaks the instance scripts use.
 */
const NPC_TWEAKS = [
  'human_chainmail',
  'human_ylside',
  'human_villager_head2',
  'human_villager_head3',
  'human_villager_chest2',
  'human_villager_legs1',
] as const

/**
 * The fixture models of the run.
 */
const MODEL_FIXTURE_DIR = join('tests', 'e2e', 'fixtures', 'models')

/**
 * An npc of level 8, and what its scripts make it look like.
 *
 * @remarks
 * Level 8 has five `npc/human_base` objects, with the identifiers 118 to 122, in the order of its DLF. Their scripts are
 * the ones of the zip of the test: the main script is the real one of the fixture, and the instance scripts set the type
 * and the tweaks the class script of the game branches on.
 */
const NPC_ENTITIES = [
  {
    index: 1,
    identifier: 118,
    instance: ['on init {', '  set £type "human_guard_ss"', '  accept', '}', 'on initend {', '  accept', '}'].join(
      '\n',
    ),
    hidden: false,
    opacity: 1,
    additive: false,
    positions: 3408,
    scaleMax: 1.01,
    scaleMin: 0.98,
  },
  {
    index: 2,
    identifier: 119,
    instance: [
      'on init {',
      '  set £type "human_ylside"',
      '  accept',
      '}',
      'on initend {',
      '  object_hide human_base_0119 yes',
      '  accept',
      '}',
    ].join('\n'),
    hidden: true,
    opacity: 1,
    additive: false,
    positions: 4182,
    scaleMax: 1.01,
    scaleMin: 0.98,
  },
  {
    index: 3,
    identifier: 120,
    instance: [
      'on initend {',
      '  tweak head "human_villager_head3"',
      '  tweak torso "human_villager_chest2"',
      '  tweak legs "human_villager_legs1"',
      '  set_transparency 15',
      '  accept',
      '}',
    ].join('\n'),
    hidden: false,
    opacity: 0.85,
    additive: true,
    positions: 3747,
    scaleMax: 1.01,
    scaleMin: 0.98,
  },
  {
    index: 4,
    identifier: 121,
    instance: [
      'on init {',
      '  set_group e2e_group',
      '  setobjecttype weapon',
      '  settarget player',
      '  accept',
      '}',
      'on initend {',
      '  GOTO START',
      '  tweak all "human_chainmail"',
      '  accept',
      '}',
      '>>START',
      '  IF (SELF ISGROUP E2E_GROUP) {',
      '    GOTO GROUPED',
      '  }',
      '  tweak all "human_chainmail"',
      '  accept',
      '>>GROUPED',
      '  IF (SELF ISTYPE WEAPON) {',
      '    GOTO TYPED',
      '  }',
      '  tweak all "human_chainmail"',
      '  accept',
      '>>TYPED',
      '  IF (^TARGET == PLAYER) {',
      '    GOTO TARGETED',
      '  }',
      '  tweak all "human_chainmail"',
      '  accept',
      '>>TARGETED',
      '  IF (^SENDER == NONE) {',
      '    GOTO SENDER',
      '  }',
      '  tweak all "human_chainmail"',
      '  accept',
      '>>SENDER',
      '  IF (^$PARAM1 == "") {',
      '    GOTO PARAMS',
      '  }',
      '  tweak all "human_chainmail"',
      '  accept',
      '>>PARAMS',
      '  IFEXISTINTERNAL SELF {',
      '    GOTO SELF_EXISTS',
      '  }',
      '  tweak all "human_chainmail"',
      '  accept',
      '>>SELF_EXISTS',
      '  IFEXISTINTERNAL HUMAN_BASE_0118 {',
      '    GOTO WORLD_EXISTS',
      '  }',
      '  tweak all "human_chainmail"',
      '  accept',
      '>>WORLD_EXISTS',
      '  settarget human_base_0118',
      '  IF (^TARGET == HUMAN_BASE_0118) {',
      '    GOTO WORLD_TARGET',
      '  }',
      '  tweak all "human_chainmail"',
      '  accept',
      '>>WORLD_TARGET',
      '  tweak icon "e2e_icon"',
      '  tweak all "human_chainmail"',
      '  tweak remove',
      '  tweak head "human_villager_head2"',
      '  HALO -os 60',
      '  SETSHADOW OFF',
      '  GOSUB LOWER',
      '  accept',
      '>>LOWER',
      '  tweak lower "human_chainmail"',
      '  return',
    ].join('\n'),
    hidden: false,
    opacity: 1,
    additive: false,
    halo: { r: 0.2, g: 0.5, b: 1 },
    shadow: false,
    positions: 3621,
    scaleMax: 1.01,
    scaleMin: 0.98,
  },
  {
    index: 5,
    identifier: 122,
    instance: ['on game_ready {', '  setscale 50', '  accept', '}'].join('\n'),
    hidden: false,
    opacity: 1,
    additive: false,
    positions: 3915,
    scaleMax: 0.5,
    scaleMin: 0.5,
  },
] as const

/**
 * The index of the entity in the scene.
 */
const ENTITY_INDICES = NPC_ENTITIES.map((npc) => {
  return npc.index
})

/**
 * The layout of the appearance work: the Entity Inspector and the walkable view.
 */
const APPEARANCE_LAYOUT = {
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
 * A material of a model, as the scene holds it.
 */
type MaterialLike = {
  readonly blending?: number
  readonly color?: {
    readonly b?: number
    readonly g?: number
    readonly r?: number
  }
  readonly map?: {
    readonly image?: {
      readonly height?: number
      readonly width?: number
    } | null
  } | null
  readonly opacity?: number
  readonly side?: number
  readonly transparent?: boolean
  readonly uniforms?: {
    readonly haloColor?: {
      readonly value?: {
        readonly b?: number
        readonly g?: number
        readonly r?: number
      }
    }
  }
}

/**
 * A node of the scene, as the test reads it.
 */
type SceneNode = {
  readonly children?: readonly SceneNode[]
  readonly geometry?: {
    readonly attributes?: {
      readonly position?: {
        readonly count?: number
      }
    }
  }
  readonly getObjectByName?: (name: string) => SceneNode | undefined
  readonly material?: MaterialLike | MaterialLike[]
  readonly scale?: {
    readonly x?: number
  }
  readonly visible?: boolean
  readonly userData?: {
    readonly entityIndex?: unknown
    readonly scriptHidden?: unknown
  }
}

/**
 * The scene of the walkable view, with the seam the tests read.
 */
type SceneLike = {
  readonly getObjectByName: (name: string) => SceneNode | undefined
}

/**
 * The canvas of the walkable view, with the scene seam the tests read.
 */
type ViewCanvasLike = HTMLCanvasElement & {
  readonly __arxViewScene?: SceneLike
}

/**
 * What the scene says about one of the npcs.
 */
type NpcState = {
  readonly blending: ReadonlyArray<number | undefined>
  readonly haloColor: { readonly b?: number; readonly g?: number; readonly r?: number } | undefined
  readonly maps: ReadonlyArray<{ readonly height?: number; readonly width?: number } | undefined>
  readonly opacity: ReadonlyArray<number | undefined>
  readonly positions: number
  readonly scale: number
  readonly scriptHidden: unknown
  readonly shadow: boolean
  readonly sides: ReadonlyArray<number | undefined>
  readonly transparent: ReadonlyArray<boolean | undefined>
  readonly visible: boolean
}

/**
 * Reads the model of an npc in the scene.
 *
 * @param view The canvas of the walkable view.
 *
 * @returns The state of the five npcs, in the order of {@link NPC_ENTITIES}.
 */
async function npcStatesOf(view: Locator): Promise<ReadonlyArray<NpcState | undefined>> {
  return await view.evaluate((node, indices) => {
    const canvas = node as ViewCanvasLike
    const scene = canvas.__arxViewScene

    if (scene === undefined) {
      return indices.map(() => {
        return undefined
      })
    }

    /**
     * Finds the mesh under a node of the scene.
     *
     * @param object The node to look into.
     *
     * @returns The mesh of the node, or `undefined` when the tree has none.
     */
    function meshOf(object: SceneNode): SceneNode | undefined {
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

    const models = scene.getObjectByName('entity-models')

    return indices.map((entityIndex) => {
      const model = models?.children?.find((child) => {
        return child.userData?.entityIndex === entityIndex
      })

      if (model === undefined) {
        return undefined
      }

      const mesh = meshOf(model)
      const positions = mesh?.geometry?.attributes?.position?.count
      const material = mesh?.material

      if (mesh === undefined || positions === undefined || material === undefined || model.scale?.x === undefined) {
        return undefined
      }

      let materials: readonly MaterialLike[] = []

      if (Array.isArray(material)) {
        materials = material
      } else {
        materials = [material]
      }

      const halo = model.getObjectByName?.('entity-halo')
      let haloMesh: SceneNode | undefined

      if (halo !== undefined) {
        haloMesh = meshOf(halo)
      }

      const haloMaterial = haloMesh?.material
      let haloColor: { readonly b?: number; readonly g?: number; readonly r?: number } | undefined

      if (haloMaterial !== undefined) {
        let entry: MaterialLike | undefined

        if (Array.isArray(haloMaterial)) {
          entry = haloMaterial[0]
        } else {
          entry = haloMaterial
        }

        if (entry?.uniforms?.haloColor?.value === undefined) {
          haloColor = entry?.color
        } else {
          haloColor = entry.uniforms.haloColor.value
        }
      }

      return {
        blending: materials.map((entry) => {
          return entry.blending
        }),
        haloColor,
        maps: materials.map((entry) => {
          const image = entry.map?.image

          if (image === undefined || image === null) {
            return undefined
          }

          return { height: image.height, width: image.width }
        }),
        opacity: materials.map((entry) => {
          return entry.opacity
        }),
        positions,
        scale: model.scale.x,
        scriptHidden: model.userData?.scriptHidden,
        shadow: model.getObjectByName?.('entity-shadow') !== undefined,
        sides: materials.map((entry) => {
          return entry.side
        }),
        transparent: materials.map((entry) => {
          return entry.transparent
        }),
        visible: model.visible === true,
      }
    })
  }, ENTITY_INDICES)
}

/**
 * Checks the states of the npc models against the expectations of the test.
 *
 * @param states The states read from the scene.
 */
function expectNpcStatesOf(states: ReadonlyArray<NpcState | undefined>): void {
  for (const [position, npc] of NPC_ENTITIES.entries()) {
    const state = states[position]

    expect(state?.positions).toBe(npc.positions)
    expect(state?.scriptHidden).toBe(npc.hidden)
    expect(state?.visible).toBe(!npc.hidden)
    expect(state?.scale).toBeGreaterThanOrEqual(npc.scaleMin)
    expect(state?.scale).toBeLessThanOrEqual(npc.scaleMax)
    expect(state?.opacity.length).toBeGreaterThan(0)
    expect(state?.sides).toContain(FrontSide)

    for (const opacity of state?.opacity ?? []) {
      expect(opacity).toBeCloseTo(npc.opacity)
    }

    if (npc.opacity < 1) {
      for (const transparent of state?.transparent ?? []) {
        expect(transparent).toBe(true)
      }
    }

    if (npc.additive) {
      for (const blending of state?.blending ?? []) {
        expect(blending).toBe(AdditiveBlending)
      }
    }

    if ('halo' in npc && npc.halo !== undefined) {
      expect(state?.haloColor?.r).toBeCloseTo(npc.halo.r)
      expect(state?.haloColor?.g).toBeCloseTo(npc.halo.g)
      expect(state?.haloColor?.b).toBeCloseTo(npc.halo.b)
    }

    if ('shadow' in npc && npc.shadow !== undefined) {
      expect(state?.shadow).toBe(npc.shadow)
    }
  }
}

test('the first-load scripts of the npcs shape the models, the scale, the transparency and the hidden state', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)

  const archive = new JSZip()

  for (const name of LEVEL_FILES) {
    archive.file(name, await readFile(join(LEVEL_FIXTURE_DIR, 'graph', 'levels', 'level8', name)))
  }

  archive.file(NPC_MODEL_PATH, await readFile(join(MODEL_FIXTURE_DIR, NPC_MODEL_PATH)))
  archive.file(NPC_SCRIPT_PATH, await readFile(join(MODEL_FIXTURE_DIR, NPC_SCRIPT_PATH)))
  archive.file(SACRED_BODY_TEXTURE_PATH, await readFile(SACRED_BODY_TEXTURE_FIXTURE))

  for (const tweak of NPC_TWEAKS) {
    archive.file(
      `${NPC_TWEAK_FOLDER}/${tweak}.ftl`,
      await readFile(join(MODEL_FIXTURE_DIR, NPC_TWEAK_FOLDER, `${tweak}.ftl`)),
    )
  }

  for (const npc of NPC_ENTITIES) {
    // the game stores its scripts in ISO-8859-15: the `£` sigil of the type must arrive as one byte, not as UTF-8
    archive.file(
      `graph/obj3d/interactive/npc/human_base/human_base_${String(npc.identifier).padStart(4, '0')}/human_base.asl`,
      Buffer.from(npc.instance, 'latin1'),
    )
  }

  const zipPath = testInfo.outputPath('level.zip')

  await writeFile(zipPath, Buffer.from(await archive.generateAsync({ type: 'arraybuffer' })))

  await seedLayout(page, APPEARANCE_LAYOUT)
  await page.goto(`/?fromZip=${encodeURIComponent(zipPath)}`)

  const hiddenToggle = page.getByRole('button', { name: 'Show hidden entities', exact: true })

  await expect(hiddenToggle).toBeVisible()
  await expect(hiddenToggle).toHaveAttribute('aria-pressed', 'false')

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

  await expect
    .poll(
      async () => {
        const states = await npcStatesOf(canvas)

        return states.every((state) => {
          return state !== undefined
        })
      },
      { timeout: 60_000 },
    )
    .toBe(true)

  const states = await npcStatesOf(canvas)

  expectNpcStatesOf(states)
  // the guard swaps its chainmail body to a jpg whose FTL name carries another extension: the skin read finds it
  expect(states[0]?.maps).toContainEqual({ height: 11, width: 7 })

  await hiddenToggle.click()
  await expect(hiddenToggle).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(
      async () => {
        const shown = await npcStatesOf(canvas)

        return shown[1]?.visible
      },
      { timeout: 30_000 },
    )
    .toBe(true)

  await hiddenToggle.click()
  await expect(hiddenToggle).toHaveAttribute('aria-pressed', 'false')
  await expect
    .poll(
      async () => {
        const shown = await npcStatesOf(canvas)

        return shown[1]?.visible
      },
      { timeout: 30_000 },
    )
    .toBe(false)
})
