/**
 * The folder the user gave the page with the directory picker of the browser (2026-11-10, the owner's request).
 *
 * @remarks
 * The `input[type=file][webkitdirectory]` of the first try is a **snapshot**: the page gets the files of the folder, and
 * the browser can not open it again after a reload. The **File System Access API** gives a
 * `FileSystemDirectoryHandle` instead, which is a live reference to the folder: it can be kept in the IndexedDB, and the
 * files of it can be read again after a reload (with the permission of the user). Chromium has it; Firefox does not,
 * and there the input is the only way (and its folder is forgotten by the next load).
 *
 * The handle knows the **name** of the folder, not its absolute path: the browser does not give that out. The two shapes
 * of the data directory (`game/` and the folder itself) and the extensions of a texture are the same here as in the
 * routes of the development server; a segment of the path is matched **case insensitively**, the way the server does,
 * because the game is a windows game and an extracted folder may carry upper case names (`GRAPH`).
 */

import { DATA_DIR_PREFIXES, INTERACTIVE_FOLDER, TEXTURE_FOLDER } from './dataDir/url.ts'

/**
 * How much the browser lets the page read a folder it was given before.
 */
export type DataDirPermission = 'granted' | 'prompt' | 'denied'

/**
 * The picker of a folder, which the types of the DOM do not name yet.
 *
 * @param options The id of the picker (so the browser opens it at the last place) and the mode it is asked for.
 *
 * @returns The handle of the folder the user picked.
 */
type DirectoryPicker = (options?: { readonly id?: string }) => Promise<FileSystemDirectoryHandle>

/**
 * The permission part of a handle, which the types of the DOM do not carry yet.
 */
type PermissionHandle = {
  /**
   * Reads the permission the browser holds without asking the user.
   */
  queryPermission(options: { readonly mode: 'read' }): Promise<DataDirPermission>
  /**
   * Asks the user for the permission of the folder (a user gesture is needed for it).
   */
  requestPermission(options: { readonly mode: 'read' }): Promise<DataDirPermission>
}

/**
 * The extensions the image files of the game have.
 */
export const IMAGE_EXTENSIONS = /\.(?:bmp|jpe?g|png|tga)$/iu

/**
 * The name of the database and of the object store the folder is kept in.
 */
const DATABASE_NAME = 'arx-data-dir'
const STORE_NAME = 'handles'
const HANDLE_KEY = 'data-dir'

/**
 * The store of the folder the user picked, so the browser remembers it for the next visit.
 */
export type DataDirHandleStore = {
  readonly load: () => Promise<FileSystemDirectoryHandle | undefined>
  readonly save: (handle: FileSystemDirectoryHandle) => Promise<void>
  readonly forget: () => Promise<void>
}

/**
 * Reads the picker of the browser.
 *
 * @returns The picker, or `undefined` when the browser has none (Firefox, Safari).
 */
export function directoryPickerOf(): DirectoryPicker | undefined {
  const picker = (globalThis as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker

  if (typeof picker !== 'function') {
    return undefined
  }

  return picker
}

/**
 * Asks the user for a folder, with the picker of the browser.
 *
 * @param picker The picker of the browser, the one of the page by default.
 *
 * @returns The folder, or `undefined` when the browser has no picker or the user canceled it.
 */
export async function pickDirectory(
  picker: DirectoryPicker | undefined = directoryPickerOf(),
): Promise<FileSystemDirectoryHandle | undefined> {
  if (picker === undefined) {
    return undefined
  }

  try {
    return await picker({ id: 'arx-data-dir' })
  } catch {
    // the user closed the picker: there is no folder, and that is not an error
    return undefined
  }
}

/**
 * Reads how much the browser lets the page read a folder it was given before, without asking the user.
 *
 * @remarks
 * A browser that does not carry the permission part of the API (it can not: the handle came from its picker) is read as
 * granted, and a read that fails says what happened.
 *
 * @param handle The folder.
 *
 * @returns The permission the browser holds.
 */
export async function permissionOf(handle: FileSystemDirectoryHandle): Promise<DataDirPermission> {
  const permission = handle as unknown as Partial<PermissionHandle>

  if (typeof permission.queryPermission !== 'function') {
    return 'granted'
  }

  try {
    return await permission.queryPermission({ mode: 'read' })
  } catch {
    return 'denied'
  }
}

/**
 * Asks the user for the permission of a folder the browser remembered.
 *
 * @remarks
 * The browser only asks inside a user gesture: the dialog calls this from the press of the button that says the folder
 * needs it.
 *
 * @param handle The folder.
 *
 * @returns The permission the browser holds after the question.
 */
export async function requestPermissionOf(handle: FileSystemDirectoryHandle): Promise<DataDirPermission> {
  const permission = handle as unknown as Partial<PermissionHandle>

  if (typeof permission.requestPermission !== 'function') {
    return 'granted'
  }

  try {
    return await permission.requestPermission({ mode: 'read' })
  } catch {
    return 'denied'
  }
}

/**
 * Opens the database of the store.
 *
 * @param factory The IndexedDB of the page, the one of the browser by default.
 *
 * @returns The database, or `undefined` when the browser has none (or refuses to open it).
 */
async function openDatabase(factory: IDBFactory | undefined): Promise<IDBDatabase | undefined> {
  if (factory === undefined) {
    return undefined
  }

  return await new Promise<IDBDatabase | undefined>((resolve) => {
    let request: IDBOpenDBRequest

    try {
      request = factory.open(DATABASE_NAME, 1)
    } catch {
      resolve(undefined)

      return
    }

    request.addEventListener('upgradeneeded', () => {
      const database = request.result

      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME)
      }
    })

    request.addEventListener('success', () => {
      resolve(request.result)
    })

    request.addEventListener('error', () => {
      resolve(undefined)
    })

    request.addEventListener('blocked', () => {
      resolve(undefined)
    })
  })
}

/**
 * Builds the store of the folder, over the IndexedDB of the browser.
 *
 * @param factory The IndexedDB of the page, the one of the browser by default.
 *
 * @returns The store; without an IndexedDB it keeps nothing, and every operation is a no-op.
 */
export function createHandleStore(factory: IDBFactory | undefined = globalThis.indexedDB): DataDirHandleStore {
  return {
    load: async (): Promise<FileSystemDirectoryHandle | undefined> => {
      const database = await openDatabase(factory)

      if (database === undefined) {
        return undefined
      }

      try {
        return await new Promise<FileSystemDirectoryHandle | undefined>((resolve) => {
          const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(HANDLE_KEY)

          request.addEventListener('success', () => {
            const value: unknown = request.result

            if (value === undefined) {
              resolve(undefined)

              return
            }

            resolve(value as FileSystemDirectoryHandle)
          })

          request.addEventListener('error', () => {
            resolve(undefined)
          })
        })
      } catch {
        return undefined
      } finally {
        database.close()
      }
    },

    save: async (handle: FileSystemDirectoryHandle): Promise<void> => {
      const database = await openDatabase(factory)

      if (database === undefined) {
        return
      }

      try {
        await new Promise<void>((resolve) => {
          const request = database.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).put(handle, HANDLE_KEY)

          request.addEventListener('success', () => {
            resolve()
          })

          request.addEventListener('error', () => {
            resolve()
          })
        })
      } catch {
        // a browser that refuses the store keeps the folder for the session only
      } finally {
        database.close()
      }
    },

    forget: async (): Promise<void> => {
      const database = await openDatabase(factory)

      if (database === undefined) {
        return
      }

      try {
        await new Promise<void>((resolve) => {
          const request = database.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).delete(HANDLE_KEY)

          request.addEventListener('success', () => {
            resolve()
          })

          request.addEventListener('error', () => {
            resolve()
          })
        })
      } catch {
        // nothing to forget
      } finally {
        database.close()
      }
    },
  }
}

/**
 * Finds the entry of a path in a folder, matching the names of the segments **without the case**.
 *
 * @remarks
 * The game is a windows game, and an extracted folder may have `GRAPH` where the editor asks for `graph`: the listing of
 * a folder is read and the names are compared in lower case, the way the routes of the development server do it. The
 * walk is lazy (one listing per folder it has to open).
 *
 * @param root The folder the path starts from.
 * @param path The path inside it, like `game/graph/levels/level8/fast.fts`.
 *
 * @returns The entry, or `undefined` when the folder has no such path.
 */
export async function entryInDirectory(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<FileSystemDirectoryHandle | FileSystemFileHandle | undefined> {
  const segments = path.split('/').filter((segment) => {
    return segment !== ''
  })
  let current: FileSystemDirectoryHandle | undefined = root

  for (const [index, segment] of segments.entries()) {
    if (current === undefined) {
      return undefined
    }

    let found: FileSystemDirectoryHandle | FileSystemFileHandle | undefined
    const wanted = segment.toLowerCase()

    for await (const [name, entry] of current.entries()) {
      if (name.toLowerCase() === wanted) {
        found = entry

        break
      }
    }

    if (found === undefined) {
      return undefined
    }

    if (index === segments.length - 1) {
      return found
    }

    if (found.kind !== 'directory') {
      return undefined
    }

    current = found
  }

  return undefined
}

/**
 * Finds a folder of a path in a folder, without the case of the names.
 *
 * @param root The folder the path starts from.
 * @param path The path of the folder inside it.
 *
 * @returns The folder, or `undefined` when the path does not lead to one.
 */
export async function directoryInDirectory(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<FileSystemDirectoryHandle | undefined> {
  const entry = await entryInDirectory(root, path)

  if (entry?.kind !== 'directory') {
    return undefined
  }

  return entry
}

/**
 * Reads one file of a folder, without the case of the names.
 *
 * @param root The folder the path starts from.
 * @param path The path of the file inside it.
 *
 * @returns The file, or `undefined` when the folder has no such file.
 */
export async function fileInDirectory(root: FileSystemDirectoryHandle, path: string): Promise<File | undefined> {
  const entry = await entryInDirectory(root, path)

  if (entry?.kind !== 'file') {
    return undefined
  }

  try {
    return await entry.getFile()
  } catch {
    // a file the folder has but the browser refuses to read (it was removed, or the permission is gone)
    return undefined
  }
}

/**
 * Walks a folder of the textures, collecting the names of the images.
 *
 * @param folder The folder to walk.
 * @param prefix The path of the folder inside the folder of the textures.
 * @param names The names found so far, written in place.
 */
async function collectTextures(folder: FileSystemDirectoryHandle, prefix: string, names: string[]): Promise<void> {
  for await (const [name, entry] of folder.entries()) {
    if (entry.kind === 'directory') {
      await collectTextures(entry, `${prefix}${name}/`, names)

      continue
    }

    if (IMAGE_EXTENSIONS.test(name)) {
      names.push(`${prefix}${name}`.toLowerCase())
    }
  }
}

/**
 * Lists the textures of a folder of the game, under the folder of the textures.
 *
 * @remarks
 * The names are relative to `graph/obj3d/textures` and in lower case, the way a level names a texture and the way the
 * picked folder keys its files. The subfolders (the spells, the refinements) are walked, and the names carry them.
 *
 * @param root The data directory.
 *
 * @returns The names of the textures, in order, or `undefined` when the folder has no textures.
 */
export async function textureNamesInDirectory(root: FileSystemDirectoryHandle): Promise<string[] | undefined> {
  for (const prefix of DATA_DIR_PREFIXES) {
    const folder = await directoryInDirectory(root, `${prefix}${TEXTURE_FOLDER}`)

    if (folder === undefined) {
      continue
    }

    const names: string[] = []

    await collectTextures(folder, '', names)

    return names.toSorted()
  }

  return undefined
}

/**
 * Walks an interactive folder, collecting every folder, every ASL script and every FTL model under it.
 *
 * @param folder The folder to walk.
 * @param prefix The relative path of the folder inside the interactive tree, with a trailing slash.
 * @param entries The folders, scripts and models found so far, written in place.
 * @param entries.folders The folders found under the interactive folder.
 * @param entries.scripts The ASL scripts found under the interactive folder.
 * @param entries.models The FTL models found under the interactive folder.
 */
async function collectInteractiveEntries(
  folder: FileSystemDirectoryHandle,
  prefix: string,
  entries: {
    readonly folders: string[]
    readonly scripts: string[]
    readonly models: string[]
  },
): Promise<void> {
  for await (const [name, entry] of folder.entries()) {
    const path = `${prefix}${name}`.toLowerCase()

    if (entry.kind === 'directory') {
      entries.folders.push(path)
      await collectInteractiveEntries(entry, `${path}/`, entries)

      continue
    }

    if (name.toLowerCase().endsWith('.asl')) {
      entries.scripts.push(path)
    } else if (name.toLowerCase().endsWith('.ftl')) {
      entries.models.push(path)
    }
  }
}

/**
 * Lists the interactive tree of a data directory: every folder, every ASL script and every FTL model, relative to the
 * interactive folder.
 *
 * @remarks
 * The paths are in lower case, the way the picked folder keys its files and the routes of the development server walk
 * the game. Every folder is kept, even one with no script, so the editor can show the model folder of an entity whose
 * main script is missing.
 *
 * @param root The data directory.
 *
 * @returns The folders, scripts and models, or `undefined` when the folder has no interactive tree.
 */
export async function interactiveEntriesInDirectory(root: FileSystemDirectoryHandle): Promise<
  | {
      readonly folders: readonly string[]
      readonly scripts: readonly string[]
      readonly models: readonly string[]
    }
  | undefined
> {
  const folders = new Set<string>()
  const scripts = new Set<string>()
  const models = new Set<string>()
  let hasTree = false

  for (const prefix of DATA_DIR_PREFIXES) {
    const folder = await directoryInDirectory(root, `${prefix}${INTERACTIVE_FOLDER}`)

    if (folder === undefined) {
      continue
    }

    hasTree = true

    const found: {
      readonly folders: string[]
      readonly scripts: string[]
      readonly models: string[]
    } = { folders: [], scripts: [], models: [] }

    await collectInteractiveEntries(folder, '', found)

    for (const path of found.folders) {
      folders.add(path)
    }

    for (const path of found.scripts) {
      scripts.add(path)
    }

    for (const path of found.models) {
      models.add(path)
    }
  }

  if (!hasTree) {
    return undefined
  }

  return {
    folders: [...folders].toSorted(),
    scripts: [...scripts].toSorted(),
    models: [...models].toSorted(),
  }
}

/**
 * Finds a file of a level folder, in either shape of the data directory.
 *
 * @remarks
 * The scene of a level may sit under `game/graph/levels` while the dlf and the llf are under `graph/levels` (the
 * extracted demo is like that), so the file is tried in both shapes, the same way the reading of a file is.
 *
 * @param root The data directory.
 * @param name The name of the level folder, like `level8`.
 * @param fileName The name of the file inside it, like `fast.fts`.
 *
 * @returns The file, or `undefined` when neither shape has it.
 */
async function levelFileInDirectory(
  root: FileSystemDirectoryHandle,
  name: string,
  fileName: string,
): Promise<File | undefined> {
  for (const prefix of DATA_DIR_PREFIXES) {
    const file = await fileInDirectory(root, `${prefix}graph/levels/${name}/${fileName}`)

    if (file !== undefined) {
      return file
    }
  }

  return undefined
}

/**
 * Lists the level folders of a data directory.
 *
 * @remarks
 * A level is the folder with the three files of it: the scene (`fast.fts`), the dlf and the llf. The walk reads the
 * folders of the levels once, and asks for the three files of a folder only when it looks like a level (`level8`). A
 * file is looked for in both shapes of the data directory, so a folder whose scene is under `game/graph/levels` and
 * whose other two files are under `graph/levels` is a level too.
 *
 * @param root The data directory.
 *
 * @returns The numbers of the levels, in order, or `undefined` when the folder has no levels.
 */
export async function levelNumbersInDirectory(root: FileSystemDirectoryHandle): Promise<number[] | undefined> {
  const names = new Set<string>()
  let hasLevelsFolder = false

  for (const prefix of DATA_DIR_PREFIXES) {
    const levels = await directoryInDirectory(root, `${prefix}graph/levels`)

    if (levels === undefined) {
      continue
    }

    hasLevelsFolder = true

    for await (const [name, entry] of levels.entries()) {
      if (entry.kind !== 'directory' || !/^level\d+$/iu.test(name)) {
        continue
      }

      names.add(name)
    }
  }

  if (!hasLevelsFolder) {
    return undefined
  }

  const numbers = new Set<number>()

  for (const name of names) {
    const level = Number(/^level(?<level>\d+)$/iu.exec(name)?.groups?.level)

    if (!Number.isSafeInteger(level)) {
      continue
    }

    const [fts, dlf, llf] = await Promise.all([
      levelFileInDirectory(root, name, 'fast.fts'),
      levelFileInDirectory(root, name, `level${level}.dlf`),
      levelFileInDirectory(root, name, `level${level}.llf`),
    ])

    if (fts !== undefined && dlf !== undefined && llf !== undefined) {
      numbers.add(level)
    }
  }

  return [...numbers].toSorted((left, right) => {
    return left - right
  })
}
