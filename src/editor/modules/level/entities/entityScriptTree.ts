import type { DataDirEntityScripts } from '../source/dataDir.ts'
import { INTERACTIVE_FOLDER } from '../source/dataDir/url.ts'
import type { EntityRow } from './entityRows.ts'
import { entityScriptPathsOf, PLAYER_SCRIPT_PATH } from './interactiveModel/paths.ts'

/**
 * The main script of an entity model, inside the interactive tree.
 */
export type EntityScriptMainNode = {
  readonly kind: 'main'
  readonly id: string
  /**
   * The name of the script, without its `.asl` extension.
   */
  readonly name: string
  /**
   * The full path of the script inside the data directory.
   */
  readonly path: string
  /**
   * The name the DLF gives the model of the main: the folder, or the folder and the file when the two differ.
   */
  readonly dataName: string
  /**
   * Whether this is the main script of the player.
   */
  readonly isPlayer: boolean
  /**
   * One entity of the level with this main script, for a model refresh after an edit.
   */
  readonly entityIndex: number | undefined
  readonly searchText: string
}

/**
 * One instance script under a model folder.
 */
export type EntityScriptInstanceNode = {
  readonly kind: 'instance'
  readonly id: string
  /**
   * The name of the instance folder, like `human_base_0118`.
   */
  readonly name: string
  /**
   * The full path of the main script the instance belongs to.
   */
  readonly mainPath: string
  /**
   * The full path of the instance script, or the path the game would use when the file is missing.
   */
  readonly instancePath: string
  /**
   * The entity of the level the instance script belongs to, when the level has one.
   */
  readonly entityIndex: number | undefined
  /**
   * The name of the entity in the level, or the name of the instance folder when the level has no such entity.
   */
  readonly entityName: string
  readonly searchText: string
}

/**
 * A folder of the interactive tree: every subfolder, and the mains and instances directly under it.
 */
export type EntityScriptFolderNode = {
  readonly kind: 'folder'
  /**
   * The path of the folder relative to `graph/obj3d/interactive`.
   */
  readonly id: string
  readonly name: string
  readonly idPath: string
  readonly mains: readonly EntityScriptMainNode[]
  readonly instances: readonly EntityScriptInstanceNode[]
  readonly folders: readonly EntityScriptFolderNode[]
  /**
   * The FTL model of the folder, when it carries one with the name of the folder. A model folder without an ASL main
   * gets a synthetic main from it.
   */
  readonly modelName: string | undefined
  /**
   * Whether the folder, or a folder under it, has an instance of the level.
   */
  readonly hasLevelInstances: boolean
}

/**
 * The interactive tree of the editor: one node per folder, main script and instance script.
 */
export type EntityScriptTree = {
  readonly folders: readonly EntityScriptFolderNode[]
}

/**
 * One visible row of the flattened interactive tree.
 */
export type EntityScriptTreeRow =
  | { readonly kind: 'folder'; readonly key: string; readonly node: EntityScriptFolderNode; readonly depth: number }
  | { readonly kind: 'main'; readonly key: string; readonly node: EntityScriptMainNode; readonly depth: number }
  | { readonly kind: 'instance'; readonly key: string; readonly node: EntityScriptInstanceNode; readonly depth: number }

/**
 * A level entity that belongs to an instance folder of the data directory.
 */
type LevelInstance = {
  readonly row: EntityRow
  readonly mainRelative: string
  readonly instanceRelative: string
}

/**
 * The prefix of the full interactive script paths.
 */
const INTERACTIVE_PREFIX = `${INTERACTIVE_FOLDER}/`

/**
 * Puts a slash separated path in the shape the tree uses: lower case, no leading or trailing slash.
 *
 * @param path The path to normalize.
 *
 * @returns The normalized relative path.
 */
function normalizeRelativePath(path: string): string {
  return path
    .replaceAll('\\', '/')
    .split('/')
    .filter((segment) => {
      return segment !== ''
    })
    .join('/')
    .toLowerCase()
}

/**
 * The folder that holds a relative path.
 *
 * @param path The relative path of a file or folder.
 *
 * @returns The folder of the path, or `undefined` when it sits at the root.
 */
function parentOf(path: string): string | undefined {
  const slash = path.lastIndexOf('/')

  if (slash === -1) {
    return undefined
  }

  return path.slice(0, slash)
}

/**
 * The last segment of a path.
 *
 * @param path The path to read.
 *
 * @returns The name of the file or folder.
 */
function baseNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * The full path of a script inside the data directory.
 *
 * @param relative The path relative to the interactive folder.
 *
 * @returns The path the script reading and the edit store use.
 */
function scriptPathOf(relative: string): string {
  return `${INTERACTIVE_PREFIX}${relative}`.toLowerCase()
}

/**
 * The interactive relative path of a data directory script, when it is inside the interactive tree.
 *
 * @param path The full path of the script.
 *
 * @returns The relative path, or `undefined` when the script is outside the tree.
 */
function relativeScriptPathOf(path: string): string | undefined {
  const normalized = path.toLowerCase()

  if (!normalized.startsWith(INTERACTIVE_PREFIX)) {
    return undefined
  }

  return normalized.slice(INTERACTIVE_PREFIX.length)
}

/**
 * The display name of a main script: its file name without the `.asl` extension.
 *
 * @param relative The path of the script relative to the interactive folder.
 *
 * @returns The name, in lower case.
 */
function mainNameOf(relative: string): string {
  return baseNameOf(relative).replace(/\.asl$/iu, '')
}

/**
 * The name of an FTL model: its file name without the extension.
 *
 * @param relative The path of the model relative to the interactive folder.
 *
 * @returns The name, in lower case.
 */
function modelNameOf(relative: string): string {
  return baseNameOf(relative).replace(/\.ftl$/iu, '')
}

/**
 * Tells whether a folder is a package of tweak models, which are not entities of their own.
 *
 * @param folder The relative path of the folder.
 *
 * @returns True when the path has a `tweaks` segment.
 */
function isTweaksFolder(folder: string): boolean {
  return folder.split('/').includes('tweaks')
}

/**
 * The folders that lead to a path, including the path itself.
 *
 * @param path The relative folder path.
 *
 * @returns The folder and its ancestors, from the top level down.
 */
function ancestorsOf(path: string): string[] {
  const parts = path.split('/')
  const ancestors: string[] = []

  for (let index = 1; index <= parts.length; index++) {
    ancestors.push(parts.slice(0, index).join('/'))
  }

  return ancestors
}

/**
 * Tells whether a child folder name is an instance folder of a main script.
 *
 * @param folderName The name of the child folder.
 * @param mainName The name of the main script, without `.asl`.
 *
 * @returns True when the folder is named with the main and an identifier.
 */
function isInstanceFolderName(folderName: string, mainName: string): boolean {
  if (!folderName.startsWith(`${mainName}_`)) {
    return false
  }

  return /^\d+$/u.test(folderName.slice(mainName.length + 1))
}

/**
 * Reads the entity rows of the level by their instance folders.
 *
 * @param rows The entity rows of the level.
 *
 * @returns The instance rows, by the relative path of their instance folder.
 */
function levelInstancesByFolder(rows: readonly EntityRow[]): Map<string, LevelInstance[]> {
  const found = new Map<string, LevelInstance[]>()

  for (const row of rows) {
    const paths = entityScriptPathsOf(row)
    const mainRelative = relativeScriptPathOf(paths.main)
    const instanceRelative = relativeScriptPathOf(paths.instance)

    if (mainRelative === undefined || instanceRelative === undefined) {
      continue
    }

    const folder = parentOf(instanceRelative)

    if (folder === undefined) {
      continue
    }

    const entries = found.get(folder) ?? []

    entries.push({ row, mainRelative, instanceRelative })
    found.set(folder, entries)
  }

  return found
}

/**
 * Adds a folder and every folder above it to a set.
 *
 * @param folders The set of folders.
 * @param path The relative path to add.
 */
function addFolders(folders: Set<string>, path: string): void {
  const normalized = normalizeRelativePath(path)

  if (normalized === '') {
    return
  }

  for (const ancestor of ancestorsOf(normalized)) {
    folders.add(ancestor)
  }
}

/**
 * Adds the player main script to the tree, which every level has.
 *
 * @param folders The folders of the tree.
 * @param scripts The scripts of the tree.
 */
function addPlayerMain(folders: Set<string>, scripts: Set<string>): void {
  const playerRelative = relativeScriptPathOf(PLAYER_SCRIPT_PATH)

  if (playerRelative === undefined) {
    return
  }

  scripts.add(playerRelative)

  const playerFolder = parentOf(playerRelative)

  if (playerFolder !== undefined) {
    addFolders(folders, playerFolder)
  }
}

/**
 * Collects the FTL model folders and their model names.
 *
 * @param folders The folders of the tree, written in place.
 * @param entries The data directory listing.
 *
 * @returns The model name by the folder, for the model folders that have a matching FTL.
 */
function addModelFoldersOf(folders: Set<string>, entries: DataDirEntityScripts | undefined): Map<string, string> {
  const modelNameByFolder = new Map<string, string>()

  for (const model of entries?.models ?? []) {
    const normalized = normalizeRelativePath(model)

    if (!normalized.endsWith('.ftl')) {
      continue
    }

    const folder = parentOf(normalized)

    if (folder === undefined) {
      continue
    }

    addFolders(folders, folder)

    if (isTweaksFolder(folder)) {
      continue
    }

    const name = modelNameOf(normalized)

    if (name === baseNameOf(folder)) {
      modelNameByFolder.set(folder, name)
    }
  }

  return modelNameByFolder
}

/**
 * Adds a main to every model folder that has no main script of its own.
 *
 * @param scripts The scripts of the tree, written in place.
 * @param modelNameByFolder The model name of each model folder.
 */
function addSyntheticMainsOf(scripts: Set<string>, modelNameByFolder: ReadonlyMap<string, string>): void {
  const foldersWithMain = new Set<string>()

  for (const script of scripts) {
    const parent = parentOf(script)

    if (parent !== undefined) {
      foldersWithMain.add(parent)
    }
  }

  for (const [folder, modelName] of modelNameByFolder) {
    if (foldersWithMain.has(folder)) {
      continue
    }

    scripts.add(`${folder}/${modelName}.asl`)
    foldersWithMain.add(folder)
  }
}

/**
 * Builds the interactive tree of the entity inspector.
 *
 * @remarks
 * The tree starts at `GRAPH/obj3d/interactive`: every folder is a node, a model folder shows its direct ASL files as
 * its main scripts, and its children named `<main>_<identifier>` as the instances of that main. A level entity whose
 * main or instance script is not in the data directory still gets its main, instance and folder nodes, so the list can
 * keep the entities of the level when no data directory is available.
 *
 * @param entries The folders, scripts and models the data directory listed, or `undefined` when it has no list.
 * @param rows The entities of the level.
 *
 * @returns The tree, with the top level folders under {@link EntityScriptTree.folders}.
 */
export function entityScriptTreeOf(
  entries: DataDirEntityScripts | undefined,
  rows: readonly EntityRow[],
): EntityScriptTree {
  const folders = new Set<string>()
  const scripts = new Set<string>()

  for (const folder of entries?.folders ?? []) {
    addFolders(folders, folder)
  }

  for (const script of entries?.scripts ?? []) {
    const normalized = normalizeRelativePath(script)

    if (!normalized.endsWith('.asl')) {
      continue
    }

    scripts.add(normalized)

    const parent = parentOf(normalized)

    if (parent !== undefined) {
      addFolders(folders, parent)
    }
  }

  const modelNameByFolder = addModelFoldersOf(folders, entries)

  const levelInstances = levelInstancesByFolder(rows)

  for (const entry of levelInstances.values()) {
    for (const instance of entry) {
      scripts.add(instance.instanceRelative)
      scripts.add(instance.mainRelative)

      const mainParent = parentOf(instance.mainRelative)
      const instanceParent = parentOf(instance.instanceRelative)

      if (mainParent !== undefined) {
        addFolders(folders, mainParent)
      }

      if (instanceParent !== undefined) {
        addFolders(folders, instanceParent)
      }
    }
  }

  // the player script is part of every level: the Player folder keeps its main even when the data directory has no list
  addPlayerMain(folders, scripts)

  // a model folder without an ASL main still has a main row, and a folder plus, from its model
  addSyntheticMainsOf(scripts, modelNameByFolder)

  const scriptsByFolder = new Map<string, string[]>()
  const childFolders = new Map<string, string[]>()
  const topLevelFolders = new Set<string>()

  for (const script of scripts) {
    const parent = parentOf(script)

    if (parent === undefined) {
      continue
    }

    const list = scriptsByFolder.get(parent) ?? []

    list.push(script)
    scriptsByFolder.set(parent, list)
  }

  for (const folder of folders) {
    const parent = parentOf(folder)

    if (parent === undefined) {
      topLevelFolders.add(folder)

      continue
    }

    const list = childFolders.get(parent) ?? []

    list.push(folder)
    childFolders.set(parent, list)
  }

  /**
   * Builds one folder node and its children.
   *
   * @param folder The relative path of the folder.
   *
   * @returns The node of the folder.
   */
  function buildFolder(folder: string): EntityScriptFolderNode {
    const directScripts = [...(scriptsByFolder.get(folder) ?? [])].toSorted()
    const mains: EntityScriptMainNode[] = directScripts.map((script) => {
      const name = mainNameOf(script)
      const path = scriptPathOf(script)
      let dataName = folder

      if (name !== baseNameOf(folder)) {
        dataName = `${folder}/${name}.asl`
      }

      return {
        kind: 'main',
        id: script,
        name,
        path,
        dataName,
        isPlayer: path === PLAYER_SCRIPT_PATH,
        entityIndex: undefined,
        searchText: `${name} ${script}`,
      }
    })
    const children = [...(childFolders.get(folder) ?? [])].toSorted()
    const instanceOwner = new Map<string, EntityScriptMainNode>()

    for (const main of mains) {
      for (const child of children) {
        if (instanceOwner.has(child)) {
          continue
        }

        if (isInstanceFolderName(baseNameOf(child), main.name)) {
          instanceOwner.set(child, main)
        }
      }
    }

    const instances: EntityScriptInstanceNode[] = []

    for (const child of children) {
      if (!instanceOwner.has(child)) {
        continue
      }

      const levelEntries = levelInstances.get(child) ?? []

      for (const entry of levelEntries) {
        const mainPath = scriptPathOf(entry.mainRelative)

        instances.push({
          kind: 'instance',
          id: `${entry.instanceRelative}#${entry.row.index.toString()}`,
          name: baseNameOf(child),
          mainPath,
          instancePath: scriptPathOf(entry.instanceRelative),
          entityIndex: entry.row.index,
          entityName: entry.row.entityName,
          searchText: `${baseNameOf(child)} ${entry.instanceRelative} ${entry.row.name} ${entry.row.entityName}`,
        })
      }
    }

    for (const main of mains) {
      const representative = instances.find((instance) => {
        return instance.mainPath === main.path && instance.entityIndex !== undefined
      })

      if (representative !== undefined) {
        const index = representative.entityIndex

        mains[mains.indexOf(main)] = { ...main, entityIndex: index }
      }
    }

    const childNodes = children
      .filter((child) => {
        return !instanceOwner.has(child)
      })
      .map((child) => {
        return buildFolder(child)
      })

    return {
      kind: 'folder',
      id: folder,
      name: baseNameOf(folder),
      idPath: folder,
      mains: mains.toSorted((left, right) => {
        return left.name.localeCompare(right.name)
      }),
      instances: instances.toSorted((left, right) => {
        if (left.name !== right.name) {
          return left.name.localeCompare(right.name)
        }

        return left.id.localeCompare(right.id)
      }),
      folders: childNodes.toSorted((left, right) => {
        return left.name.localeCompare(right.name)
      }),
      modelName: modelNameByFolder.get(folder),
      hasLevelInstances:
        instances.length > 0 ||
        childNodes.some((child) => {
          return child.hasLevelInstances
        }),
    }
  }

  const roots = [...topLevelFolders].toSorted().map((folder) => {
    return buildFolder(folder)
  })
  const player = roots.find((folder) => {
    return folder.id === 'player'
  })

  // the Player section is the spawn and its one script: the data directory may keep another main in the player folder
  // (the `g` of the game), which is not an entity of the level and only confuses the author
  if (player !== undefined) {
    const playerMain = player.mains.find((main) => {
      return main.isPlayer
    })
    const index = roots.indexOf(player)
    const mains = [playerMain].filter((main): main is EntityScriptMainNode => {
      return main !== undefined
    })

    roots[index] = {
      ...player,
      folders: [],
      hasLevelInstances: false,
      instances: [],
      mains,
    }
  }

  return { folders: roots }
}

/**
 * The folder paths that lead from the top level to the folder of the main script of an entity.
 *
 * @param row The entity of the level.
 *
 * @returns The folder paths to open so the instance of the entity is shown.
 */
export function entityScriptFoldersOf(row: EntityRow): string[] {
  const relative = relativeScriptPathOf(entityScriptPathsOf(row).main)

  if (relative === undefined) {
    return []
  }

  const folder = parentOf(relative)

  if (folder === undefined) {
    return []
  }

  return ancestorsOf(folder)
}

/**
 * Reads the main a folder adds an entity of, when the folder can add one.
 *
 * @remarks
 * A model folder chooses its FTL model, even when it has several main scripts. A folder with a single main of another
 * kind adds that one. The player and the tweaks folders are not entities of their own. The parent folders without a
 * single main stay without a plus.
 *
 * @param folder The folder to read.
 *
 * @returns The main script to add, or `undefined` when the folder can not add an entity.
 */
export function addableMainOf(folder: EntityScriptFolderNode): EntityScriptMainNode | undefined {
  if (folder.id === 'player' || folder.id.startsWith('player/') || isTweaksFolder(folder.id)) {
    return undefined
  }

  if (folder.modelName !== undefined) {
    const modelMain = folder.mains.find((main) => {
      return main.name === folder.modelName
    })

    if (modelMain !== undefined) {
      return modelMain
    }
  }

  if (folder.mains.length === 1) {
    return folder.mains[0]
  }

  return undefined
}

/**
 * Tells whether a folder has any main, instance or child folder.
 *
 * @param folder The folder to check.
 *
 * @returns True when the folder has something to show.
 */
export function hasEntityScriptFolderContent(folder: EntityScriptFolderNode): boolean {
  return folder.mains.length > 0 || folder.instances.length > 0 || folder.folders.length > 0
}

/**
 * The switches and the text of the interactive tree filter.
 */
type EntityScriptTreeFilter = {
  /**
   * The text of the search field.
   */
  readonly query: string
  /**
   * The paths of the scripts this level has an edit of.
   */
  readonly editedPaths: ReadonlySet<string>
  /**
   * Whether only the scripts with an edit are shown.
   */
  readonly onlyEdited: boolean
  /**
   * The paths of the scripts with an error.
   */
  readonly errorPaths?: ReadonlySet<string>
  /**
   * Whether only the scripts with an error are shown.
   */
  readonly onlyScriptErrors?: boolean
  /**
   * The paths of the scripts with an appearance issue.
   */
  readonly issuePaths?: ReadonlySet<string>
  /**
   * Whether only the scripts with an appearance issue are shown.
   */
  readonly onlyAppearanceIssues?: boolean
  /**
   * Whether the folders without an instance of the level are hidden.
   */
  readonly onlyLevelEntities?: boolean
}

/**
 * Counts the script rows of a tree whose script path is in the set.
 *
 * @remarks
 * A main row is read by its main path, an instance row by its instance path. A record of a script which no row carries
 * does not count: the list only draws the rows of the tree.
 *
 * @param tree The tree to read.
 * @param paths The script paths to count.
 *
 * @returns The number of rows whose script is in the set.
 */
export function countEntityScriptRowsOf(tree: EntityScriptTree, paths: ReadonlySet<string>): number {
  function countFolder(folder: EntityScriptFolderNode): number {
    let count = 0

    for (const main of folder.mains) {
      if (paths.has(main.path)) {
        count = count + 1
      }
    }

    for (const instance of folder.instances) {
      if (paths.has(instance.instancePath)) {
        count = count + 1
      }
    }

    for (const child of folder.folders) {
      count = count + countFolder(child)
    }

    return count
  }

  let total = 0

  for (const folder of tree.folders) {
    total = total + countFolder(folder)
  }

  return total
}

/**
 * Filters the interactive tree by a search, the level entities and the edited scripts.
 *
 * @remarks
 * The search reads the name and the path of a folder, a main script and an instance script. A folder whose own name
 * matches the search keeps its whole subtree. The edited, error and appearance filters follow the entity list of the
 * level: a main edit, error or appearance issue keeps the main row, an instance edit, error or appearance issue keeps
 * its instance row, and a main script is kept as context when one of its instances is found.
 *
 * @param tree The tree to filter.
 * @param filter The text and the switches of the filter.
 *
 * @returns The filtered tree.
 */
export function filterEntityScriptTree(tree: EntityScriptTree, filter: EntityScriptTreeFilter): EntityScriptTree {
  const {
    query,
    editedPaths,
    onlyEdited,
    onlyLevelEntities = false,
    errorPaths = new Set<string>(),
    onlyScriptErrors = false,
    issuePaths = new Set<string>(),
    onlyAppearanceIssues = false,
  } = filter
  const text = query.trim().toLowerCase()

  if (text === '' && !onlyEdited && !onlyScriptErrors && !onlyAppearanceIssues && !onlyLevelEntities) {
    return tree
  }

  /**
   * Tells whether the edited and error filters let an instance through.
   *
   * @param instanceEdited Whether the instance script is edited.
   * @param instanceHasErrors Whether the instance script has an error.
   * @param instanceHasIssues Whether the instance script has an appearance issue.
   *
   * @returns True when the instance matches every active filter.
   */
  function instanceAllowedOf(instanceEdited: boolean, instanceHasErrors: boolean, instanceHasIssues: boolean): boolean {
    return (
      (!onlyEdited || instanceEdited) &&
      (!onlyScriptErrors || instanceHasErrors) &&
      (!onlyAppearanceIssues || instanceHasIssues)
    )
  }

  /**
   * Tells whether the main script matches the edited and error filters itself.
   *
   * @param mainEdited Whether the main script is edited.
   * @param mainHasErrors Whether the main script has an error.
   * @param mainHasIssues Whether the main script has an appearance issue.
   *
   * @returns True when the main matches every active filter.
   */
  function mainOwnOf(mainEdited: boolean, mainHasErrors: boolean, mainHasIssues: boolean): boolean {
    return (
      (!onlyEdited || mainEdited) && (!onlyScriptErrors || mainHasErrors) && (!onlyAppearanceIssues || mainHasIssues)
    )
  }

  /**
   * Tells whether the main row stays in the tree.
   *
   * @param mainMatches Whether the main row matches the search.
   * @param mainOwn Whether the main row matches the active filters itself.
   * @param hasInstances Whether one of its instances was included.
   *
   * @returns True while the main row is a match or context for an included instance.
   */
  function mainAllowedOf(mainMatches: boolean, mainOwn: boolean, hasInstances: boolean): boolean {
    if (onlyEdited || onlyScriptErrors || onlyAppearanceIssues) {
      return (mainOwn || hasInstances) && (mainMatches || hasInstances)
    }

    return mainMatches || hasInstances
  }

  /**
   * Filters the instances of one main, and tells whether the main row stays.
   *
   * @param main The main script of the folder.
   * @param instances The instances of the folder.
   * @param matched Whether the folder or a folder above it matched the search.
   *
   * @returns The included instances, or `undefined` when the main row is not kept.
   */
  function filterMain(
    main: EntityScriptMainNode,
    instances: readonly EntityScriptInstanceNode[],
    matched: boolean,
  ): EntityScriptInstanceNode[] | undefined {
    const mainMatches = text === '' || matched || main.searchText.includes(text)
    const mainEdited = editedPaths.has(main.path)
    const mainHasErrors = errorPaths.has(main.path)
    const mainHasIssues = issuePaths.has(main.path)
    const included: EntityScriptInstanceNode[] = []

    for (const instance of instances) {
      if (instance.mainPath !== main.path) {
        continue
      }

      const instanceMatches = mainMatches || (text !== '' && instance.searchText.includes(text))
      const instanceEdited = editedPaths.has(instance.instancePath)
      const instanceHasErrors = errorPaths.has(instance.instancePath)
      const instanceHasIssues = issuePaths.has(instance.instancePath)

      if (instanceMatches && instanceAllowedOf(instanceEdited, instanceHasErrors, instanceHasIssues)) {
        included.push(instance)
      }
    }

    const hasInstances = included.length > 0
    if (!mainAllowedOf(mainMatches, mainOwnOf(mainEdited, mainHasErrors, mainHasIssues), hasInstances)) {
      return undefined
    }

    return included
  }

  /**
   * Filters one folder.
   *
   * @param folder The folder to filter.
   * @param ancestorMatched Whether a folder above this one matched the search.
   *
   * @returns The filtered folder, or `undefined` when nothing in it matches.
   */
  function filterFolder(folder: EntityScriptFolderNode, ancestorMatched: boolean): EntityScriptFolderNode | undefined {
    if (onlyLevelEntities && !folder.hasLevelInstances) {
      return undefined
    }

    const folderMatches = text !== '' && folder.name.includes(text)
    const matched = ancestorMatched || folderMatches

    if (text !== '' && !onlyEdited && !onlyScriptErrors && !onlyAppearanceIssues && !onlyLevelEntities && matched) {
      return folder
    }

    const includedMains = new Set<string>()
    const includedInstances = new Set<string>()

    for (const main of folder.mains) {
      const included = filterMain(main, folder.instances, matched)

      if (included === undefined) {
        continue
      }

      includedMains.add(main.path)

      for (const instance of included) {
        includedInstances.add(instance.id)
      }
    }

    const folders = folder.folders
      .map((child) => {
        return filterFolder(child, matched)
      })
      .filter((child): child is EntityScriptFolderNode => {
        return child !== undefined
      })
    const mains = folder.mains.filter((main) => {
      return includedMains.has(main.path)
    })
    const instances = folder.instances.filter((instance) => {
      return includedInstances.has(instance.id)
    })

    if (mains.length === 0 && instances.length === 0 && folders.length === 0) {
      return undefined
    }

    return {
      ...folder,
      mains,
      instances,
      folders,
    }
  }

  return {
    folders: tree.folders
      .map((folder) => {
        return filterFolder(folder, false)
      })
      .filter((folder): folder is EntityScriptFolderNode => {
        return folder !== undefined
      }),
  }
}
