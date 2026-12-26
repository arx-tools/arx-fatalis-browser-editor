import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addableMainOf,
  countEntityScriptRowsOf,
  entityScriptFoldersOf,
  entityScriptTreeOf,
  filterEntityScriptTree,
  type EntityScriptFolderNode,
  type EntityScriptTree,
} from '../../../../../src/editor/modules/level/entities/entityScriptTree.ts'
import type { EntityRow } from '../../../../../src/editor/modules/level/entities/entityRows.ts'

/**
 * Builds an entity row with the fields the tree tests need.
 *
 * @param overrides The fields a test changes.
 *
 * @returns The row with the base fields of the test.
 */
function rowOf(overrides: Partial<EntityRow> = {}): EntityRow {
  return {
    index: 0,
    identifier: 118,
    name: 'npc/human_base',
    kind: 'human_base',
    entityName: 'human_base_0118',
    category: 'npc',
    position: { x: 0, y: 0, z: 0 },
    ...overrides,
  }
}

/**
 * The folders and scripts of a small interactive tree.
 */
const TREE_ENTRIES = {
  folders: [
    'npc',
    'npc/human_base',
    'npc/human_base/human_base_0118',
    'npc/goblin_base',
    'npc/goblin_base/goblin_base_0005',
    'items',
    'items/provisions',
    'items/provisions/mushroom',
    'items/provisions/mushroom/food_mushroom_0001',
    'system',
    'system/camera',
    'system/camera/camera_0027',
  ],
  scripts: [
    'npc/human_base/human_base.asl',
    'npc/human_base/human_base_0118/human_base.asl',
    'npc/goblin_base/Goblin_base.ASL',
    'npc/goblin_base/goblin_base_0005/goblin_base.ASL',
    'items/provisions/mushroom/food_mushroom.ASL',
    'items/provisions/mushroom/food_mushroom_0001/food_mushroom.ASL',
    'system/camera/camera.asl',
    'system/camera/camera_0027/camera.asl',
  ],
  models: [],
}

/**
 * Walks the folder nodes down to a relative path.
 *
 * @param folder The folder to search.
 * @param path The relative path to find.
 *
 * @returns The folder, or `undefined` when it is not in the tree.
 */
function folderAt(folder: EntityScriptFolderNode, path: string): EntityScriptFolderNode | undefined {
  if (folder.id === path) {
    return folder
  }

  for (const child of folder.folders) {
    const found = folderAt(child, path)

    if (found !== undefined) {
      return found
    }
  }

  return undefined
}

/**
 * Looks up the root node of the tree by its relative folder path.
 *
 * @param tree The tree to search.
 * @param path The top-level folder by its name.
 *
 * @returns The folder, or `undefined` when the tree has no such top-level folder.
 */
function topFolder(tree: EntityScriptTree, path: string): EntityScriptFolderNode | undefined {
  return tree.folders.find((folder) => {
    return folder.id === path
  })
}

/**
 * Reads a top-level folder and fails the test when it is missing.
 *
 * @param tree The tree to search.
 * @param path The top-level folder by its name.
 *
 * @returns The folder the tree shows at the requested path.
 *
 * @throws When the tree has no top-level folder at the path.
 */
function requiredTopFolder(tree: EntityScriptTree, path: string): EntityScriptFolderNode {
  const found = topFolder(tree, path)

  if (found === undefined) {
    throw new Error(`No top-level folder ${path}`)
  }

  return found
}

/**
 * Reads a nested folder and fails the test when it is missing.
 *
 * @param folder The folder to search through.
 * @param path The relative path to find.
 *
 * @returns The folder the tree shows at the requested path.
 *
 * @throws When the folder has no child at the path.
 */
function requiredFolderAt(folder: EntityScriptFolderNode, path: string): EntityScriptFolderNode {
  const found = folderAt(folder, path)

  if (found === undefined) {
    throw new Error(`No folder ${path}`)
  }

  return found
}

/**
 * Reads the names of the mains of a folder.
 *
 * @param folder The folder to read.
 *
 * @returns The names of its mains.
 */
function mainNamesOf(folder: EntityScriptFolderNode): string[] {
  return folder.mains.map((main) => {
    return main.name
  })
}

/**
 * Reads the names of the instances of a folder.
 *
 * @param folder The folder to read.
 *
 * @returns The names of its instances.
 */
function instanceNamesOf(folder: EntityScriptFolderNode): string[] {
  return folder.instances.map((instance) => {
    return instance.name
  })
}

/**
 * Reads the ids of the top level folders of a tree.
 *
 * @param tree The tree to read.
 *
 * @returns The ids in the order the tree shows them.
 */
function topIdsOf(tree: EntityScriptTree): string[] {
  return tree.folders.map((folder) => {
    return folder.id
  })
}

void describe('the entity script tree', () => {
  void it('groups the scripts of a model folder under its main, and its instances under the main', () => {
    const tree = entityScriptTreeOf(TREE_ENTRIES, [rowOf()])
    const npc = requiredTopFolder(tree, 'npc')
    const items = requiredTopFolder(tree, 'items')
    const human = requiredFolderAt(npc, 'npc/human_base')
    const goblin = requiredFolderAt(npc, 'npc/goblin_base')
    const mushroom = requiredFolderAt(requiredTopFolder(tree, 'items'), 'items/provisions/mushroom')

    assert.equal(npc.hasLevelInstances, true)
    assert.equal(human.hasLevelInstances, true)
    assert.equal(goblin.hasLevelInstances, false)
    assert.equal(mushroom.hasLevelInstances, false)
    assert.equal(items.hasLevelInstances, false)
    assert.deepEqual(mainNamesOf(human), ['human_base'])
    assert.deepEqual(instanceNamesOf(human), ['human_base_0118'])
    assert.equal(
      human.instances[0]?.instancePath,
      'graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl',
    )
    assert.deepEqual(mainNamesOf(goblin), ['goblin_base'])
    assert.deepEqual(mainNamesOf(mushroom), ['food_mushroom'])
    assert.deepEqual(instanceNamesOf(mushroom), [])
    assert.equal(mushroom.mains[0]?.dataName, 'items/provisions/mushroom/food_mushroom.asl')
    assert.equal(requiredTopFolder(tree, 'player').mains[0]?.isPlayer, true)
  })

  void it('keeps only the player main in the player folder, even when the data directory lists another script', () => {
    const tree = entityScriptTreeOf(
      {
        folders: ['player'],
        scripts: ['player/player.asl', 'player/g.asl'],
        models: [],
      },
      [],
    )
    const player = requiredTopFolder(tree, 'player')

    assert.deepEqual(
      player.mains.map((main) => {
        return main.name
      }),
      ['player'],
    )
    assert.equal(player.mains[0]?.isPlayer, true)
    assert.deepEqual(player.folders, [])
    assert.deepEqual(player.instances, [])
  })

  void it('keeps every folder, including a folder with no script, and hides the instance folders the level does not have', () => {
    const tree = entityScriptTreeOf(TREE_ENTRIES, [])
    const npc = requiredTopFolder(tree, 'npc')
    const human = requiredFolderAt(npc, 'npc/human_base')

    assert.deepEqual(topIdsOf(tree), ['items', 'npc', 'player', 'system'])
    assert.equal(human.folders.length, 0)
    assert.equal(human.instances.length, 0)
  })

  void it('shows a main script that has no instance', () => {
    const tree = entityScriptTreeOf(
      {
        folders: ['npc/pig'],
        scripts: ['npc/pig/pig.asl'],
        models: [],
      },
      [],
    )
    const pig = requiredFolderAt(requiredTopFolder(tree, 'npc'), 'npc/pig')

    assert.deepEqual(mainNamesOf(pig), ['pig'])
    assert.deepEqual(instanceNamesOf(pig), [])
  })

  void it('adds the entities of the level and attaches them to the instance of the data directory', () => {
    const tree = entityScriptTreeOf(undefined, [rowOf({ index: 2 })])
    const human = requiredFolderAt(requiredTopFolder(tree, 'npc'), 'npc/human_base')

    assert.deepEqual(mainNamesOf(human), ['human_base'])
    assert.equal(human.mains[0]?.entityIndex, 2)
    assert.equal(human.instances[0]?.entityIndex, 2)
    assert.equal(human.instances[0]?.entityName, 'human_base_0118')
  })

  void it('gives a main to a level entity whose model has no main script', () => {
    const tree = entityScriptTreeOf(
      {
        folders: ['fix_inter/ingot_maker/ingot_maker_0000'],
        scripts: ['fix_inter/ingot_maker/ingot_maker_0000/ingot_maker.asl'],
        models: [],
      },
      [
        rowOf({
          identifier: 0,
          name: 'fix_inter/ingot_maker',
          kind: 'ingot_maker',
          entityName: 'ingot_maker_0000',
          category: 'fix_inter',
        }),
      ],
    )
    const ingot = requiredFolderAt(requiredTopFolder(tree, 'fix_inter'), 'fix_inter/ingot_maker')

    assert.deepEqual(mainNamesOf(ingot), ['ingot_maker'])
    assert.equal(ingot.mains[0]?.dataName, 'fix_inter/ingot_maker')
    assert.deepEqual(instanceNamesOf(ingot), ['ingot_maker_0000'])
    assert.equal(ingot.instances[0]?.mainPath, 'graph/obj3d/interactive/fix_inter/ingot_maker/ingot_maker.asl')
  })

  void it('adds a main to an FTL model folder, but not to a tweaks folder', () => {
    const tree = entityScriptTreeOf(
      {
        folders: ['fix_inter/chest_metal', 'fix_inter/chest_ylsides', 'npc/human_base/tweaks'],
        scripts: ['fix_inter/chest_metal/chest_metal.asl'],
        models: [
          'fix_inter/chest_metal/chest_metal.ftl',
          'fix_inter/chest_ylsides/chest_ylsides.ftl',
          'npc/human_base/tweaks/human_plate.ftl',
        ],
      },
      [],
    )
    const model = requiredFolderAt(requiredTopFolder(tree, 'fix_inter'), 'fix_inter/chest_ylsides')
    const tweaks = requiredFolderAt(requiredTopFolder(tree, 'npc'), 'npc/human_base/tweaks')

    assert.deepEqual(mainNamesOf(model), ['chest_ylsides'])
    assert.equal(model.modelName, 'chest_ylsides')
    assert.equal(addableMainOf(model)?.name, 'chest_ylsides')
    assert.deepEqual(mainNamesOf(tweaks), [])
    assert.equal(tweaks.modelName, undefined)
    assert.equal(addableMainOf(tweaks), undefined)
  })

  void it('adds a model folder of several mains from its own model', () => {
    const tree = entityScriptTreeOf(
      {
        folders: ['fix_inter/drawer_iserbius'],
        scripts: ['fix_inter/drawer_iserbius/drawer_iserbius.asl', 'fix_inter/drawer_iserbius/drawer_iserbius2.asl'],
        models: ['fix_inter/drawer_iserbius/drawer_iserbius.ftl'],
      },
      [],
    )
    const drawer = requiredFolderAt(requiredTopFolder(tree, 'fix_inter'), 'fix_inter/drawer_iserbius')

    assert.deepEqual(mainNamesOf(drawer), ['drawer_iserbius', 'drawer_iserbius2'])
    assert.equal(addableMainOf(drawer)?.name, 'drawer_iserbius')
  })

  void it('keeps both level entities that share an instance script', () => {
    const tree = entityScriptTreeOf(undefined, [
      rowOf({ index: 1, position: { x: 10, y: 0, z: 0 } }),
      rowOf({ index: 4, position: { x: 20, y: 0, z: 0 } }),
    ])
    const human = requiredFolderAt(requiredTopFolder(tree, 'npc'), 'npc/human_base')

    assert.deepEqual(
      human.instances.map((instance) => {
        return instance.entityIndex
      }),
      [1, 4],
    )
  })

  void it('finds the folders to open for an entity of the level', () => {
    assert.deepEqual(entityScriptFoldersOf(rowOf()), ['npc', 'npc/human_base'])
  })

  void it('searches the folder, the main and the instances', () => {
    const tree = entityScriptTreeOf(TREE_ENTRIES, [rowOf()])
    const byFolder = filterEntityScriptTree(tree, { query: 'provisions', editedPaths: new Set(), onlyEdited: false })
    const byMain = filterEntityScriptTree(tree, { query: 'food_mushroom', editedPaths: new Set(), onlyEdited: false })
    const byInstance = filterEntityScriptTree(tree, {
      query: 'human_base_0118',
      editedPaths: new Set(),
      onlyEdited: false,
    })
    const human = requiredFolderAt(requiredTopFolder(byInstance, 'npc'), 'npc/human_base')

    assert.deepEqual(topIdsOf(byFolder), ['items'])
    assert.equal(folderAt(requiredTopFolder(byFolder, 'items'), 'items/provisions/mushroom')?.instances.length, 0)
    assert.deepEqual(topIdsOf(byMain), ['items'])
    assert.notStrictEqual(folderAt(requiredTopFolder(byMain, 'items'), 'items/provisions/mushroom'), undefined)
    assert.deepEqual(topIdsOf(byInstance), ['npc'])
    assert.deepEqual(instanceNamesOf(human), ['human_base_0118'])
  })

  void it('hides the folders without an instance of the level', () => {
    const tree = entityScriptTreeOf(TREE_ENTRIES, [rowOf()])
    const onlyLevel = filterEntityScriptTree(tree, {
      query: '',
      editedPaths: new Set(),
      onlyEdited: false,
      onlyLevelEntities: true,
    })
    const npc = requiredTopFolder(onlyLevel, 'npc')
    const human = requiredFolderAt(npc, 'npc/human_base')

    assert.deepEqual(topIdsOf(onlyLevel), ['npc'])
    assert.equal(folderAt(npc, 'npc/goblin_base'), undefined)
    assert.deepEqual(instanceNamesOf(human), ['human_base_0118'])
  })

  void it('counts only the script rows of the tree, not a path without a row', () => {
    const tree = entityScriptTreeOf(TREE_ENTRIES, [rowOf({ index: 2 })])
    const mainPath = 'graph/obj3d/interactive/npc/human_base/human_base.asl'
    const instancePath = 'graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl'
    const orphanPath = 'graph/obj3d/interactive/npc/orphan/orphan.asl'

    assert.equal(countEntityScriptRowsOf(tree, new Set([mainPath])), 1)
    assert.equal(countEntityScriptRowsOf(tree, new Set([instancePath])), 1)
    assert.equal(countEntityScriptRowsOf(tree, new Set([mainPath, instancePath, orphanPath])), 2)
    assert.equal(countEntityScriptRowsOf(tree, new Set([orphanPath])), 0)
  })

  void it('filters an edited main and an edited instance separately, and hides the unedited folders', () => {
    const tree = entityScriptTreeOf(TREE_ENTRIES, [rowOf({ index: 2 })])
    const mainPath = 'graph/obj3d/interactive/npc/human_base/human_base.asl'
    const instancePath = 'graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl'
    const onlyMain = filterEntityScriptTree(tree, { query: '', editedPaths: new Set([mainPath]), onlyEdited: true })
    const onlyInstance = filterEntityScriptTree(tree, {
      query: '',
      editedPaths: new Set([instancePath]),
      onlyEdited: true,
    })
    const system = filterEntityScriptTree(tree, { query: 'system', editedPaths: new Set([mainPath]), onlyEdited: true })
    const mainFolder = requiredFolderAt(requiredTopFolder(onlyMain, 'npc'), 'npc/human_base')
    const instanceFolder = requiredFolderAt(requiredTopFolder(onlyInstance, 'npc'), 'npc/human_base')

    assert.deepEqual(topIdsOf(onlyMain), ['npc'])
    assert.deepEqual(mainNamesOf(mainFolder), ['human_base'])
    assert.deepEqual(instanceNamesOf(mainFolder), [])
    assert.equal(folderAt(mainFolder, 'npc/human_base/human_base_0118'), undefined)
    assert.deepEqual(topIdsOf(onlyInstance), ['npc'])
    assert.deepEqual(mainNamesOf(instanceFolder), ['human_base'])
    assert.deepEqual(instanceNamesOf(instanceFolder), ['human_base_0118'])
    assert.deepEqual(system.folders, [])
  })

  void it('filters an error in the main and in an instance separately, and keeps the main as context', () => {
    const tree = entityScriptTreeOf(TREE_ENTRIES, [rowOf({ index: 2 })])
    const mainPath = 'graph/obj3d/interactive/npc/human_base/human_base.asl'
    const instancePath = 'graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl'
    const onlyMain = filterEntityScriptTree(tree, {
      query: '',
      editedPaths: new Set(),
      onlyEdited: false,
      errorPaths: new Set([mainPath]),
      onlyScriptErrors: true,
    })
    const onlyInstance = filterEntityScriptTree(tree, {
      query: '',
      editedPaths: new Set(),
      onlyEdited: false,
      errorPaths: new Set([instancePath]),
      onlyScriptErrors: true,
    })
    const mainFolder = requiredFolderAt(requiredTopFolder(onlyMain, 'npc'), 'npc/human_base')
    const instanceFolder = requiredFolderAt(requiredTopFolder(onlyInstance, 'npc'), 'npc/human_base')

    assert.deepEqual(topIdsOf(onlyMain), ['npc'])
    assert.deepEqual(mainNamesOf(mainFolder), ['human_base'])
    assert.deepEqual(instanceNamesOf(mainFolder), [])
    assert.deepEqual(topIdsOf(onlyInstance), ['npc'])
    assert.deepEqual(mainNamesOf(instanceFolder), ['human_base'])
    assert.deepEqual(instanceNamesOf(instanceFolder), ['human_base_0118'])
  })
})
