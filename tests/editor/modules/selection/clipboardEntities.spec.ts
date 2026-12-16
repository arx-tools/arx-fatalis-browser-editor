import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxInteractiveObject } from 'arx-convert/types'
import JSZip from 'jszip'
import { pasteEntitiesOf, type EntityPasteMap } from '../../../../src/editor/modules/selection/clipboardEntities.ts'
import { MISSING_ENTITY_ICON } from '../../../../src/generator/assets.ts'

/**
 * The script of the source entity: it asks for a custom mesh.
 */
const INSTANCE_SCRIPT = String.raw`ON INIT { USE_MESH "HUMAN_FEMALE_BASE\TWEAKS\human_female_villager.TEO" }`

/**
 * The path of the instance script of the source entity.
 */
const SOURCE_INSTANCE_PATH = 'graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl'

/**
 * The path of the mesh the script asks for, in the tree the game loads the models from.
 */
const MODEL_PATH = 'game/graph/obj3d/interactive/npc/human_female_base/tweaks/human_female_villager.ftl'

/**
 * The path of the instance script of an item of the source.
 */
const ITEM_INSTANCE_PATH = 'graph/obj3d/interactive/items/movable/trash_bag/trash_bag_0003/trash_bag.asl'

/**
 * The path of the inventory icon of the item.
 */
const ITEM_ICON_PATH = 'graph/obj3d/interactive/items/movable/trash_bag/trash_bag[icon].bmp'

/**
 * The entity of the source, a human base with the id 118.
 *
 * @returns The entity object, as the DLF carries it.
 */
function sourceEntityOf(): ArxInteractiveObject {
  return {
    identifier: 118,
    name: 'npc/human_base',
    orientation: { a: 0, b: 0, g: 0 },
    position: { x: 0, y: 0, z: 0 },
  }
}

/**
 * Reads the url a fetch of the test was called with.
 *
 * @param input The input of the fetch.
 *
 * @returns The url as text.
 */
function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') {
    return input
  }

  if (input instanceof URL) {
    return input.href
  }

  return input.url
}

/**
 * An item entity of the source, a trash bag with the id 3.
 *
 * @returns The entity object, as the DLF carries it.
 */
function itemEntityOf(): ArxInteractiveObject {
  return {
    identifier: 3,
    name: 'items/movable/trash_bag',
    orientation: { a: 0, b: 0, g: 0 },
    position: { x: 0, y: 0, z: 0 },
  }
}

/**
 * Builds the zip of the source level: the custom instance script and the mesh it names.
 *
 * @returns The bytes of the zip.
 */
async function sourceZipOf(): Promise<ArrayBuffer> {
  const archive = new JSZip()

  archive.file(SOURCE_INSTANCE_PATH, new TextEncoder().encode(INSTANCE_SCRIPT))
  archive.file(MODEL_PATH, new Uint8Array([1, 2, 3]))

  return await archive.generateAsync({ type: 'arraybuffer' })
}

/**
 * The target level of the test.
 *
 * @param entities The entities the target level has.
 * @param assets The assets the target level has.
 *
 * @returns The target map.
 */
function targetOf(
  entities: readonly ArxInteractiveObject[] = [],
  assets: ReadonlyMap<string, ArrayBuffer> = new Map(),
): EntityPasteMap {
  return { assets, entities }
}

void describe('pasteEntitiesOf', () => {
  void it('keeps the identifier of the source when the target does not use it, and adds the script and the mesh', async () => {
    const result = await pasteEntitiesOf(
      [sourceEntityOf()],
      { assets: new Map(), zipData: await sourceZipOf() },
      { map: targetOf() },
    )

    assert.equal(result.entities[0]?.identifier, 118)
    assert.deepEqual(
      result.assets.map((asset) => {
        return asset.path
      }),
      [SOURCE_INSTANCE_PATH, MODEL_PATH].toSorted(),
    )
  })

  void it('takes the next free identifier when the target has the entity of the same model and id', async () => {
    const result = await pasteEntitiesOf(
      [sourceEntityOf()],
      { assets: new Map(), zipData: await sourceZipOf() },
      { map: targetOf([sourceEntityOf()]) },
    )

    assert.equal(result.entities[0]?.identifier, 119)
    assert.deepEqual(
      result.assets.map((asset) => {
        return asset.path
      }),
      ['graph/obj3d/interactive/npc/human_base/human_base_0119/human_base.asl', MODEL_PATH].toSorted(),
    )
  })

  void it('does not write over a custom instance script the target already has at that identifier', async () => {
    const targetAssets = new Map([[SOURCE_INSTANCE_PATH, new Uint8Array([9]).buffer]])
    const result = await pasteEntitiesOf(
      [sourceEntityOf()],
      { assets: new Map(), zipData: await sourceZipOf() },
      { map: targetOf([], targetAssets) },
    )

    assert.equal(result.entities[0]?.identifier, 119)
    assert.equal(
      result.assets.some((asset) => {
        return asset.path === SOURCE_INSTANCE_PATH
      }),
      false,
    )
    assert.equal(targetAssets.has(SOURCE_INSTANCE_PATH), true)
  })

  void it('puts a model the source keeps under graph into the game/graph tree of the target', async () => {
    const archive = new JSZip()
    const sourceModelPath = 'graph/obj3d/interactive/npc/human_female_base/tweaks/human_female_villager.ftl'

    archive.file(SOURCE_INSTANCE_PATH, new TextEncoder().encode(INSTANCE_SCRIPT))
    archive.file(sourceModelPath, new Uint8Array([1, 2, 3]))

    const result = await pasteEntitiesOf(
      [sourceEntityOf()],
      { assets: new Map(), zipData: await archive.generateAsync({ type: 'arraybuffer' }) },
      { map: targetOf() },
    )

    assert.deepEqual(
      result.assets.map((asset) => {
        return asset.path
      }),
      [SOURCE_INSTANCE_PATH, MODEL_PATH].toSorted(),
    )
  })

  void it('adds the fallback inventory icon of an item the source has no icon for', async () => {
    const archive = new JSZip()
    const fallbackBytes = Uint8Array.from([9, 8, 7]).buffer

    archive.file(ITEM_INSTANCE_PATH, new TextEncoder().encode('ON INIT { ACCEPT }'))

    async function fetchImpl(input: string | URL | Request): Promise<Response> {
      await Promise.resolve()

      if (urlOf(input) === MISSING_ENTITY_ICON) {
        return new Response(fallbackBytes)
      }

      return new Response(null, { status: 404 })
    }

    const result = await pasteEntitiesOf(
      [itemEntityOf()],
      { assets: new Map(), zipData: await archive.generateAsync({ type: 'arraybuffer' }) },
      { map: targetOf(), fetchImpl },
    )
    const icon = result.assets.find((asset) => {
      return asset.path === ITEM_ICON_PATH
    })

    assert.deepEqual([...new Uint8Array(icon?.bytes ?? new ArrayBuffer(0))], [9, 8, 7])
  })

  void it('adds the fallback icon of an entity that is not an item too', async () => {
    const fallbackBytes = Uint8Array.from([9, 8, 7]).buffer

    async function fetchImpl(input: string | URL | Request): Promise<Response> {
      await Promise.resolve()

      if (urlOf(input) === MISSING_ENTITY_ICON) {
        return new Response(fallbackBytes)
      }

      return new Response(null, { status: 404 })
    }

    const result = await pasteEntitiesOf(
      [sourceEntityOf()],
      { assets: new Map(), zipData: await sourceZipOf() },
      { map: targetOf(), fetchImpl },
    )
    const icon = result.assets.find((asset) => {
      return asset.path === 'graph/obj3d/interactive/npc/human_base/human_base[icon].bmp'
    })

    assert.deepEqual([...new Uint8Array(icon?.bytes ?? new ArrayBuffer(0))], [9, 8, 7])
  })

  void it('keeps the inventory icon the source has, and does not read the fallback', async () => {
    const archive = new JSZip()
    const sourceBytes = Uint8Array.from([1, 2, 3]).buffer

    archive.file(ITEM_INSTANCE_PATH, new TextEncoder().encode('ON INIT { ACCEPT }'))
    archive.file(ITEM_ICON_PATH, new Uint8Array(sourceBytes))

    let fallbackRead = false

    async function fetchImpl(input: string | URL | Request): Promise<Response> {
      await Promise.resolve()

      if (urlOf(input) === MISSING_ENTITY_ICON) {
        fallbackRead = true
      }

      return new Response(null, { status: 404 })
    }

    const result = await pasteEntitiesOf(
      [itemEntityOf()],
      { assets: new Map(), zipData: await archive.generateAsync({ type: 'arraybuffer' }) },
      { map: targetOf(), fetchImpl },
    )
    const icon = result.assets.find((asset) => {
      return asset.path === ITEM_ICON_PATH
    })

    assert.deepEqual([...new Uint8Array(icon?.bytes ?? new ArrayBuffer(0))], [1, 2, 3])
    assert.equal(fallbackRead, false)
  })

  void it('copies the sounds of PLAY and the speech of SPEAK in every language the source has', async () => {
    const archive = new JSZip()
    const audioScript = 'ON INIT { PLAY -p "flies1.wav" PLAY "builtin.wav" SPEAK [custom_speech] SPEAK [builtin] }'

    archive.file(SOURCE_INSTANCE_PATH, new TextEncoder().encode(audioScript))
    archive.file('sfx/flies1.wav', new Uint8Array([4]))
    archive.file('speech/english/custom_speech.wav', new Uint8Array([5]))
    archive.file('speech/deutsch/custom_speech.wav', new Uint8Array([6]))

    const result = await pasteEntitiesOf(
      [sourceEntityOf()],
      { assets: new Map(), zipData: await archive.generateAsync({ type: 'arraybuffer' }) },
      { map: targetOf() },
    )

    assert.deepEqual(
      result.assets.map((asset) => {
        return asset.path
      }),
      [
        SOURCE_INSTANCE_PATH,
        'sfx/flies1.wav',
        'speech/deutsch/custom_speech.wav',
        'speech/english/custom_speech.wav',
      ].toSorted(),
    )
  })
})
