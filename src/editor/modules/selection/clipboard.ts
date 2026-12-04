import { computed, shallowRef } from 'vue'
import type { ArxColor, ArxInteractiveObject, ArxLight, ArxPolygon, ArxVertex } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import { createFaceGroupOf } from '../groups/groupCommands.ts'
import { faceGroupOfSelection, nextCopyNameOfGroup } from '../groups/groupQueries.ts'
import { commandOf } from '../history/commands.ts'
import { createPasteFacesRecord } from '../history/records/faces.ts'
import { onKeyboardAction } from '../keyboard/keyboard.ts'
import { runStep } from '../level/edit/editing.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { currentMapId } from '../level/source/maps.ts'
import { textureGroupsOf, type TextureGroupReader, type TextureListGroup } from '../textures/textureGroups.ts'
import { entitySelectionStore } from './entitySelectionStore.ts'
import { lightSelectionStore } from './lightSelectionStore.ts'
import { selectionStore } from './selectionStore.ts'

/**
 * The faces the last copy took, as the clipboard holds them.
 *
 * @remarks
 * The clipboard is the editor's own: the system clipboard of the browser would paste text, and the faces of a level
 * are polygons of this application. A copy takes the **snapshot** of the selected faces (they are copied, so a later
 * edit of the level does not change what the next paste puts in), and a paste reads this snapshot, not the selection:
 * a second `Ctrl+V` copies the same faces again, without a new `Ctrl+C`.
 *
 * The snapshot carries what the Clipboard Inspector shows, and what a paste on another level needs: the **source**
 * level the faces came from, and the **names** of the textures they draw with, which the level they came from knew and
 * the one they go to may not (TODO 303).
 *
 * The clipboard is **one for the whole editor** (2026-12-03, the owner): a copy takes the faces of the face selection
 * **and** the lights and the entities of their own stores. A paste puts all of them in, in one step, and selects the
 * copies (TODO 372).
 */
export type ClipboardContent = {
  /**
   * The palette colors of the corners of the faces, in the order of the vertices.
   */
  readonly colors: readonly ArxColor[]
  /**
   * The polygons of the faces, deep cloned.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The id of the level the faces were copied from, like `arx:11`, or `undefined` before the first copy.
   */
  readonly source: string | undefined
  /**
   * The name of the texture of every container the faces draw with, the way the source level calls it.
   */
  readonly textureNames: ReadonlyMap<number, string>
  /**
   * The lights the copy took, deep cloned, in the order of the LLF of the source level.
   */
  readonly lights: readonly ArxLight[]
  /**
   * The entities the copy took, deep cloned, in the order of the DLF list of the source level.
   */
  readonly entities: readonly ArxInteractiveObject[]
  /**
   * The group the copy took, when the selection was exactly one group of faces, as the group held it.
   *
   * @remarks
   * A paste of a group puts its faces in and makes a **new group** of them, named `eredeti nev copy 1`, `copy 2`, and so
   * on (2026-12-04, the owner). The name is empty when the source group had none, and the copy takes the default of its
   * id. The field is `undefined` for a copy that was not a group.
   */
  readonly group?: {
    /**
     * The name of the copied group, or an empty text when it had none.
     */
    readonly name: string
  }
}

/**
 * What a texture the clipboard holds is called when the source level has no name for it.
 */
const NO_TEXTURE = '(no texture)'

/**
 * The clipboard before the first copy: it holds no face, and it comes from no level.
 */
const EMPTY: ClipboardContent = {
  colors: [],
  polygons: [],
  source: undefined,
  textureNames: new Map(),
  lights: [],
  entities: [],
}

/**
 * The faces the last copy took, as the clipboard holds them.
 */
const clipboard = shallowRef<ClipboardContent>(EMPTY)

/**
 * The color a corner takes when the palette has none at its index.
 */
const WHITE: ArxColor = { r: 255, g: 255, b: 255, a: 255 }

/**
 * One texture of the clipboard, with how many faces draw with it.
 */
export type ClipboardTexture = {
  /**
   * How many faces of the clipboard draw with it.
   */
  readonly count: number
  /**
   * The name the source level calls the texture.
   */
  readonly name: string
}

/**
 * The box the faces of the clipboard take, in the coordinates of the level.
 */
export type ClipboardBox = {
  /**
   * The largest x of the corners.
   */
  readonly maxX: number
  /**
   * The largest y of the corners.
   */
  readonly maxY: number
  /**
   * The largest z of the corners.
   */
  readonly maxZ: number
  /**
   * The smallest x of the corners.
   */
  readonly minX: number
  /**
   * The smallest y of the corners.
   */
  readonly minY: number
  /**
   * The smallest z of the corners.
   */
  readonly minZ: number
}

/**
 * The numbers the Clipboard Inspector shows.
 */
export type ClipboardInfo = {
  /**
   * The box of the faces, or `undefined` for an empty clipboard.
   */
  readonly box: ClipboardBox | undefined
  /**
   * How many faces the clipboard holds.
   */
  readonly faceCount: number
  /**
   * How many entities the clipboard holds.
   */
  readonly entityCount: number
  /**
   * The group the copy took, or `undefined` when the clipboard holds no group.
   */
  readonly group: { readonly name: string } | undefined
  /**
   * Whether the clipboard holds nothing at all (no face, no light and no entity): the inspector says so, and the paste
   * has nothing to put in.
   */
  readonly isEmpty: boolean
  /**
   * How many lights the clipboard holds.
   */
  readonly lightCount: number
  /**
   * How many of the faces are quads (the others are triangles).
   */
  readonly quadCount: number
  /**
   * How many rooms of the source level the faces came from.
   */
  readonly roomCount: number
  /**
   * The id of the level the faces were copied from, or `undefined` before the first copy.
   */
  readonly source: string | undefined
  /**
   * How many textures the faces draw with.
   */
  readonly textureCount: number
  /**
   * The textures the faces draw with, grouped by their source, the ones with the most faces first.
   *
   * @remarks
   * The Clipboard Inspector lists them the way the selection inspector does: a section per source (the game's
   * materials, the game's items, the level's own, and the ones no source has), with the faces of the group on its
   * caption.
   */
  readonly groups: readonly TextureListGroup[]
  /**
   * The textures the faces draw with, the ones with the most faces first.
   */
  readonly textures: readonly ClipboardTexture[]
  /**
   * How many of the faces are triangles (the others are quads).
   */
  readonly triangleCount: number
}

/**
 * The box of the clipboard, stretched by one corner.
 *
 * @param box The box so far, or `undefined` for the first corner.
 * @param vertex The corner the box takes.
 *
 * @returns The box that holds the corner too.
 */
function stretchedBoxOf(box: ClipboardBox | undefined, vertex: ArxVertex): ClipboardBox {
  if (box === undefined) {
    return { maxX: vertex.x, maxY: vertex.y, maxZ: vertex.z, minX: vertex.x, minY: vertex.y, minZ: vertex.z }
  }

  return {
    maxX: Math.max(box.maxX, vertex.x),
    maxY: Math.max(box.maxY, vertex.y),
    maxZ: Math.max(box.maxZ, vertex.z),
    minX: Math.min(box.minX, vertex.x),
    minY: Math.min(box.minY, vertex.y),
    minZ: Math.min(box.minZ, vertex.z),
  }
}

/**
 * The textures the faces of the clipboard draw with.
 *
 * @remarks
 * A face names its texture by the id of a container, and the name comes from the snapshot: the level it was copied from
 * knows it, and the one it is pasted into may not. The list is the ones with the most faces first, and the names in
 * their order when two textures have as many (the same order on every copy, which a test can read).
 *
 * @param content The content of the clipboard.
 *
 * @returns The textures, with how many faces draw with each.
 */
function texturesOf(content: ClipboardContent): readonly ClipboardTexture[] {
  const counts = new Map<number, number>()

  for (const polygon of content.polygons) {
    counts.set(polygon.textureContainerId, (counts.get(polygon.textureContainerId) ?? 0) + 1)
  }

  return [...counts]
    .map(([id, count]) => {
      return { count, name: content.textureNames.get(id) ?? NO_TEXTURE }
    })
    .toSorted((one, other) => {
      if (one.count !== other.count) {
        return other.count - one.count
      }

      return one.name.localeCompare(other.name)
    })
}

/**
 * Counts what the clipboard holds.
 *
 * @remarks
 * The Clipboard Inspector reads this: the faces with their quads and triangles, the textures with the faces they draw,
 * the rooms the faces came from, the box they take, and the level they were copied from. It is a pure function of the
 * content, so the numbers are a test of their own, without a level and without a view (TODO 303).
 *
 * @param content The clipboard whose faces are counted, with the names of their textures.
 * @param groupOfName The reader of the group of a texture, by its name: the catalog of the editor, or a fake of a test.
 *
 * @returns The numbers of the inspector.
 */
export function clipboardInfoOf(content: ClipboardContent, groupOfName?: TextureGroupReader): ClipboardInfo {
  const textures = texturesOf(content)
  const rooms = new Set<number>()
  let box: ClipboardBox | undefined
  let quadCount = 0

  for (const polygon of content.polygons) {
    if (isQuad(polygon)) {
      quadCount = quadCount + 1
    }

    if (polygon.room >= 0) {
      rooms.add(polygon.room)
    }

    let corners = 3

    if (isQuad(polygon)) {
      corners = 4
    }

    for (let index = 0; index < corners; index = index + 1) {
      const corner = polygon.vertices[index]

      if (corner === undefined) {
        continue
      }

      box = stretchedBoxOf(box, corner)
    }
  }

  return {
    box,
    faceCount: content.polygons.length,
    entityCount: content.entities.length,
    group: content.group,
    groups: textureGroupsOf(textures, groupOfName),
    isEmpty: content.polygons.length === 0 && content.lights.length === 0 && content.entities.length === 0,
    lightCount: content.lights.length,
    quadCount,
    roomCount: rooms.size,
    source: content.source,
    textureCount: textures.length,
    textures,
    triangleCount: content.polygons.length - quadCount,
  }
}

/**
 * The state of the clipboard, for the Clipboard Inspector.
 *
 * @remarks
 * The clipboard is a `shallowRef`: a copy replaces the content, so the computed counts the new one. The inspector reads
 * this and not the content, so the widget does not have to know how the copy builds it.
 */
export const clipboardInfo = computed<ClipboardInfo>(() => {
  return clipboardInfoOf(clipboard.value)
})

/**
 * Reads the group a copy is, when the selection is exactly one.
 *
 * @remarks
 * A copy of a group is a copy of its faces: a selection that holds lights or entities beside them is not a group for the
 * clipboard, so the paste puts the copies in without one (TODO 379). A group without a name is still a group: its copy
 * takes the default of its id.
 *
 * @param lights The lights the copy took.
 * @param entities The entities the copy took.
 *
 * @returns The group the selection is exactly, or `undefined` when it is not one.
 */
function copiedGroupOf(
  lights: readonly ArxLight[],
  entities: readonly ArxInteractiveObject[],
): ClipboardContent['group'] {
  if (lights.length > 0 || entities.length > 0) {
    return undefined
  }

  const group = faceGroupOfSelection()

  if (group === undefined) {
    return undefined
  }

  return { name: group.name }
}

/**
 * Copies the selection into the clipboard: the faces, the lights and the entities of it.
 *
 * @remarks
 * The copy is the deep clone of the content of the level: the vertices, the room, the texture, the uv, the flags and
 * the normals of a face, and the whole light and entity objects travel with it. An empty selection leaves the clipboard
 * alone, so a stray `Ctrl+C` does not throw away what the author copied before.
 *
 * The three kinds are read in their own order (the faces, then the lights and the entities by their index), so the same
 * selection gives the same clipboard. The copy takes the **source** level and the **names** of the textures too: the
 * inspector says where the faces came from, and a paste on another level has the names the new level may not have
 * (TODO 303).
 */
export function copySelection(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const polygons: ArxPolygon[] = []
  const colors: ArxColor[] = []
  const containerIds = new Set<number>()

  for (const index of [...selectionStore.polygons.value].toSorted((one, other) => {
    return one - other
  })) {
    const polygon = map.polygons[index]

    if (polygon === undefined) {
      continue
    }

    polygons.push(structuredClone(polygon))
    containerIds.add(polygon.textureContainerId)

    const base = polygon.vertices[0]?.llfColorIdx ?? 0
    let count = 3

    if (isQuad(polygon)) {
      count = 4
    }

    for (let vertex = 0; vertex < count; vertex = vertex + 1) {
      colors.push({ ...(map.llf.colors[base + vertex] ?? WHITE) })
    }
  }

  const lights: ArxLight[] = []
  const entities: ArxInteractiveObject[] = []

  for (const index of [...lightSelectionStore.lights.value].toSorted((one, other) => {
    return one - other
  })) {
    const light = map.lights[index]

    if (light !== undefined) {
      lights.push(structuredClone(light))
    }
  }

  for (const index of [...entitySelectionStore.entities.value].toSorted((one, other) => {
    return one - other
  })) {
    const entity = map.entities[index]

    if (entity !== undefined) {
      entities.push(structuredClone(entity))
    }
  }

  if (polygons.length === 0 && lights.length === 0 && entities.length === 0) {
    return
  }

  const textureNames = new Map<number, string>()

  for (const id of containerIds) {
    const name = map.textureNameOf(id)

    if (name !== undefined) {
      textureNames.set(id, name)
    }
  }

  let content: ClipboardContent = { colors, entities, lights, polygons, source: currentMapId.value, textureNames }

  // the selection of exactly one group is a copy of the group: the paste makes a new group of the copies
  const group = copiedGroupOf(lights, entities)

  if (group !== undefined) {
    content = { ...content, group }
  }

  clipboard.value = content
}

/**
 * Empties the clipboard.
 *
 * @remarks
 * The clipboard is not a part of the level, so clearing it is not a step of the history: there is nothing to take back,
 * and the undo of a paste still works after it (it holds the faces it put in, not the clipboard).
 */
export function clearClipboard(): void {
  clipboard.value = EMPTY
}

/**
 * Builds the indices a paste put at the end of a list.
 *
 * @param start How long the list was before the paste.
 * @param count How many of them the paste put in.
 *
 * @returns The indices of the copies, in the order of the record.
 */
function appendedIndicesOf(start: number, count: number): number[] {
  return Array.from({ length: count }, (_, position) => {
    return start + position
  })
}

/**
 * Pastes the content of the clipboard at the end of the level, and selects the copies.
 *
 * @remarks
 * The step is a `pasteFaces` record, so the undo takes the pasted faces, lights and entities out and the redo puts them
 * back, in **one** step. The copies go at the end of their own lists (the polygons, the LLF and the DLF), at the place
 * they were copied from: the faces keep their corners, and a light or an entity lands on the very spot of its source, so
 * it stands on it until the author moves it (2026-12-03, the owner). The three selections take the indices of the copies:
 * the author can move them with the gizmo right after a paste.
 *
 * The faces keep the place they had in the level they were copied from (the first slice). A cross-level paste puts
 * them at the spawn, with no room and with the missing textures added; that is the next slice of the ticket.
 */
export function pasteSelection(): void {
  const map = levelStore.map.value
  const { colors, entities, lights, polygons } = clipboard.value

  if (map === undefined || (polygons.length === 0 && lights.length === 0 && entities.length === 0)) {
    return
  }

  const firstFace = map.polygons.length
  const firstLight = map.lights.length
  const firstEntity = map.entities.length
  const command = commandOf(createPasteFacesRecord(polygons, colors, lights, entities), map)

  if (command === undefined) {
    return
  }

  runStep(command)

  if (polygons.length > 0) {
    selectionStore.selectMany(appendedIndicesOf(firstFace, polygons.length), 'replace')
  }

  if (lights.length > 0) {
    lightSelectionStore.selectMany(appendedIndicesOf(firstLight, lights.length), 'replace')
  }

  if (entities.length > 0) {
    entitySelectionStore.selectMany(appendedIndicesOf(firstEntity, entities.length), 'replace')
  }

  // a copy of a group is a new group of the copies, named after the source: the step of the paste is one, and the group
  // is a step of its own (a metadata step, so the undo takes the group away first, and the faces after it; TODO 379)
  const { group } = clipboard.value

  if (group !== undefined && polygons.length > 0) {
    let name = ''

    if (group.name !== '') {
      name = nextCopyNameOfGroup(group.name)
    }

    createFaceGroupOf(appendedIndicesOf(firstFace, polygons.length), name)
  }
}

/**
 * Binds the copy and the paste of the clipboard to their keys.
 */
export function startClipboard(): void {
  onKeyboardAction('copySelection', copySelection)
  onKeyboardAction('pasteSelection', pasteSelection)
}
