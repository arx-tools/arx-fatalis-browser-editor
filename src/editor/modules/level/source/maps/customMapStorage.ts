import type { CustomMap } from './customMaps.ts'

/**
 * The name of the database and the two stores the custom maps live in.
 */
const DATABASE_NAME = 'arx-custom-maps'
const MAPS_STORE = 'maps'
const META_STORE = 'meta'
const NEXT_NUMBER_KEY = 'nextNumber'

/**
 * The custom maps and the next id number read from the storage.
 */
export type StoredCustomMaps = {
  /**
   * The maps, as they were last written.
   */
  readonly maps: readonly CustomMap[]
  /**
   * The next id number of a custom map, when the storage has kept one.
   */
  readonly nextNumber: number | undefined
}

/**
 * The store of the custom maps, over the IndexedDB of the browser.
 */
export type CustomMapStorage = {
  /**
   * Reads every custom map and the next id number.
   */
  readonly load: () => Promise<StoredCustomMaps>
  /**
   * Writes a map and the next id number.
   */
  readonly save: (map: CustomMap, nextNumber: number) => Promise<void>
  /**
   * Removes a map and writes the next id number.
   */
  readonly remove: (id: string, nextNumber: number) => Promise<void>
}

/**
 * Opens the database of the custom maps.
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

      if (!database.objectStoreNames.contains(MAPS_STORE)) {
        database.createObjectStore(MAPS_STORE)
      }

      if (!database.objectStoreNames.contains(META_STORE)) {
        database.createObjectStore(META_STORE)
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
 * Reads one custom map record, when the stored value has its shape.
 *
 * @param value The parsed record from the store.
 *
 * @returns The map, or `undefined` when the value is not a custom map.
 */
function storedMapOf(value: unknown): CustomMap | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined
  }

  const candidate = value as { id?: unknown; name?: unknown; label?: unknown; data?: unknown }

  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.name !== 'string' ||
    typeof candidate.label !== 'string' ||
    !(candidate.data instanceof ArrayBuffer)
  ) {
    return undefined
  }

  return { id: candidate.id, name: candidate.name, label: candidate.label, data: candidate.data }
}

/**
 * Writes a map and the next id number into one transaction of the storage.
 *
 * @param database The open database.
 * @param map The map to write.
 * @param nextNumber The next id number to keep.
 */
async function saveMap(database: IDBDatabase, map: CustomMap, nextNumber: number): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const transaction = database.transaction([MAPS_STORE, META_STORE], 'readwrite')

      transaction.objectStore(MAPS_STORE).put(map, map.id)
      transaction.objectStore(META_STORE).put(nextNumber, NEXT_NUMBER_KEY)
      transaction.addEventListener('complete', () => {
        resolve()
      })
      transaction.addEventListener('error', () => {
        resolve()
      })
      transaction.addEventListener('abort', () => {
        resolve()
      })
    } catch {
      resolve()
    }
  })
}

/**
 * Removes a map and writes the next id number into one transaction of the storage.
 *
 * @param database The open database.
 * @param id The id of the map to remove.
 * @param nextNumber The next id number to keep.
 */
async function removeMap(database: IDBDatabase, id: string, nextNumber: number): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const transaction = database.transaction([MAPS_STORE, META_STORE], 'readwrite')

      transaction.objectStore(MAPS_STORE).delete(id)
      transaction.objectStore(META_STORE).put(nextNumber, NEXT_NUMBER_KEY)
      transaction.addEventListener('complete', () => {
        resolve()
      })
      transaction.addEventListener('error', () => {
        resolve()
      })
      transaction.addEventListener('abort', () => {
        resolve()
      })
    } catch {
      resolve()
    }
  })
}

/**
 * Builds the store of the custom maps, over the IndexedDB of the browser.
 *
 * @param factory The IndexedDB of the page, the one of the browser by default.
 *
 * @returns The store; without an IndexedDB it keeps nothing, and every operation is a no-op.
 */
export function createCustomMapStorage(factory: IDBFactory | undefined = globalThis.indexedDB): CustomMapStorage {
  return {
    load: async (): Promise<StoredCustomMaps> => {
      const database = await openDatabase(factory)

      if (database === undefined) {
        return { maps: [], nextNumber: undefined }
      }

      try {
        return await new Promise<StoredCustomMaps>((resolve) => {
          try {
            const transaction = database.transaction([MAPS_STORE, META_STORE], 'readonly')
            const mapsRequest = transaction.objectStore(MAPS_STORE).getAll()
            const nextRequest = transaction.objectStore(META_STORE).get(NEXT_NUMBER_KEY)

            transaction.addEventListener('complete', () => {
              const maps: CustomMap[] = []
              const values: unknown[] = mapsRequest.result as unknown[]

              for (const value of values) {
                const map = storedMapOf(value)

                if (map !== undefined) {
                  maps.push(map)
                }
              }

              const next = nextRequest.result as unknown
              let nextNumber: number | undefined

              if (typeof next === 'number' && Number.isSafeInteger(next)) {
                nextNumber = next
              }

              resolve({ maps, nextNumber })
            })
            transaction.addEventListener('error', () => {
              resolve({ maps: [], nextNumber: undefined })
            })
            transaction.addEventListener('abort', () => {
              resolve({ maps: [], nextNumber: undefined })
            })
          } catch {
            resolve({ maps: [], nextNumber: undefined })
          }
        })
      } finally {
        database.close()
      }
    },
    save: async (map: CustomMap, nextNumber: number): Promise<void> => {
      const database = await openDatabase(factory)

      if (database === undefined) {
        return
      }

      try {
        await saveMap(database, map, nextNumber)
      } finally {
        database.close()
      }
    },
    remove: async (id: string, nextNumber: number): Promise<void> => {
      const database = await openDatabase(factory)

      if (database === undefined) {
        return
      }

      try {
        await removeMap(database, id, nextNumber)
      } finally {
        database.close()
      }
    },
  }
}
