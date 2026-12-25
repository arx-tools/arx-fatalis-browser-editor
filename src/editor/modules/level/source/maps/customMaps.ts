import { shallowRef } from 'vue'

/**
 * One custom map: the zip the author opened, its stable id and the name the list shows.
 *
 * @remarks
 * The id is the identity of the map in the editor: the map history, the camera pose and the `.rooms` draft are kept
 * under it, so it must not move when the map is renamed or when another map is opened. The label is the source zip's
 * name, which stays the same when the author renames the map; the name is the text of the list and the export.
 */
export type CustomMap = {
  readonly id: string
  readonly name: string
  readonly label: string
  readonly data: ArrayBuffer
}

/**
 * The fields a new custom map needs.
 */
export type CustomMapInput = {
  readonly name: string
  readonly label: string
  readonly data: ArrayBuffer
}

/**
 * The custom maps the session has opened, in the order the list shows them.
 */
export const customMaps = shallowRef<readonly CustomMap[]>([])

/**
 * The next number of a custom map id.
 *
 * @remarks
 * A number is used once, so a removed map's id is not handed to another map: the history and the pose of the removed
 * map cannot be mistaken for the ones of the new map. The counter starts again with {@link forgetCustomMaps}, which the
 * tests use to start from an empty list.
 */
let nextNumber = 0

/**
 * Gives a custom map the next free id.
 *
 * @returns The id, like `custom:0`.
 */
function nextId(): string {
  const used = new Set(
    customMaps.value.map((entry) => {
      return entry.id
    }),
  )

  let id = `custom:${nextNumber}`

  while (used.has(id)) {
    nextNumber = nextNumber + 1
    id = `custom:${nextNumber}`
  }

  nextNumber = nextNumber + 1

  return id
}

/**
 * Finds a custom map by its id.
 *
 * @param id The id of the map, like `custom:0`.
 *
 * @returns The map, or `undefined` when the list has no such custom map.
 */
export function customMapOf(id: string): CustomMap | undefined {
  return customMaps.value.find((entry) => {
    return entry.id === id
  })
}

/**
 * Adds a custom map to the list.
 *
 * @param input The name, the source label and the bytes of the zip.
 *
 * @returns The id of the new map.
 */
export function addCustomMap(input: CustomMapInput): string {
  const id = nextId()

  customMaps.value = [...customMaps.value, { id, ...input }]

  return id
}

/**
 * Renames a custom map.
 *
 * @param id The id of the map, like `custom:0`.
 * @param name The new name of the list and the export.
 *
 * @returns True when the map was found and its name changed.
 */
export function renameCustomMap(id: string, name: string): boolean {
  const trimmed = name.trim()

  if (trimmed === '') {
    return false
  }

  let changed = false
  const next = customMaps.value.map((entry) => {
    if (entry.id !== id || entry.name === trimmed) {
      return entry
    }

    changed = true

    return { ...entry, name: trimmed }
  })

  if (changed) {
    customMaps.value = next
  }

  return changed
}

/**
 * Removes a custom map from the list.
 *
 * @param id The id of the map, like `custom:0`.
 *
 * @returns True when the map was found and removed.
 */
export function removeCustomMap(id: string): boolean {
  const next = customMaps.value.filter((entry) => {
    return entry.id !== id
  })

  if (next.length === customMaps.value.length) {
    return false
  }

  customMaps.value = next

  return true
}

/**
 * Drops every custom map and starts the ids again.
 *
 * @remarks
 * For the tests: a test opens its own maps without the state of the previous one.
 */
export function forgetCustomMaps(): void {
  customMaps.value = []
  nextNumber = 0
}
