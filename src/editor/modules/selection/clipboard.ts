import { computed, shallowRef } from 'vue'
import type { ArxColor, ArxInteractiveObject, ArxLight, ArxPolygon, ArxVector3, ArxVertex } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import { createGroupOf } from '../groups/groupCommands.ts'
import { groupOfSelection, nextCopyNameOfGroup } from '../groups/groupQueries.ts'
import { commandOf } from '../history/commands.ts'
import { createPasteFacesRecord } from '../history/records/faces.ts'
import { t } from '../i18n/i18n.ts'
import type { PasteAsset, PasteModelFace, TextureReference } from '../history/records/types.ts'
import { onKeyboardAction } from '../keyboard/keyboard.ts'
import { base64OfBytes } from '../level/assets/assetFiles.ts'
import { runStep } from '../level/edit/editing.ts'
import { playerSpawnOf } from '../level/entities/playerSpawn.ts'
import { isExportGridVisible } from '../level/edit/modelFaceView.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { levelZipData } from '../level/source/levelZip.ts'
import { currentMapId } from '../level/source/maps.ts'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import { textureGroupsOf, type TextureGroupReader, type TextureListGroup } from '../textures/textureGroups.ts'
import { selectionStore, type SelectionItem } from './selectionStore.ts'
import { pasteEntitiesOf, type ClipboardSourceFiles } from './clipboardEntities.ts'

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
   * The whole model faces the copy took, with the positions of their baked faces in {@link polygons}.
   *
   * @remarks
   * A model face travels with its copy only when the copy took every baked face of it. A copy of a part of a model face
   * has no entry here: its tiles stay separate faces, because the rest of the face is not in the copy. The field is
   * absent when the copy took no whole model face.
   */
  readonly modelFaces?: readonly PasteModelFace[]
  /**
   * The id of the level the faces were copied from, like `arx:11`, or `undefined` before the first copy.
   */
  readonly source: string | undefined
  /**
   * The scene position of the level the faces were copied from.
   *
   * @remarks
   * The polygons of a level are absolute, while its lights and entities are relative to the scene position: a paste on
   * another level uses the two scene positions to move the lights and entities with the faces. The field is absent
   * before the first copy.
   */
  readonly sourceScenePosition?: ArxVector3
  /**
   * The files of the source level a copy of an entity may need.
   *
   * @remarks
   * The zip the source level came from and the assets it had are kept with the copy, so an entity of a custom level can
   * carry its own model and its scripts to another level (TODO 463). The field is absent when the copy took no entity, or
   * when the source level has neither a zip nor an asset.
   */
  readonly sourceFiles?: ClipboardSourceFiles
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
 * Reads the box the faces of a clipboard take.
 *
 * @param polygons The faces of the clipboard.
 *
 * @returns The box of their corners, or `undefined` when the clipboard holds no face.
 */
function faceBoxOf(polygons: readonly ArxPolygon[]): ClipboardBox | undefined {
  let box: ClipboardBox | undefined

  for (const polygon of polygons) {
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

  return box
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
 * @param polygons The faces whose textures are read, the counted faces of the view.
 *
 * @returns The textures, with how many faces draw with each.
 */
function texturesOf(
  content: ClipboardContent,
  polygons: readonly ArxPolygon[] = content.polygons,
): readonly ClipboardTexture[] {
  const counts = new Map<number, number>()

  for (const polygon of polygons) {
    counts.set(polygon.textureContainerId, (counts.get(polygon.textureContainerId) ?? 0) + 1)
  }

  return [...counts]
    .map(([id, count]) => {
      return { count, name: content.textureNames.get(id) ?? t('textures.noTexture') }
    })
    .toSorted((one, other) => {
      if (one.count !== other.count) {
        return other.count - one.count
      }

      return one.name.localeCompare(other.name)
    })
}

/**
 * Reads the faces of the clipboard as the current view counts them.
 *
 * @remarks
 * With the large face subdivision off, the baked tiles of a copied model face are one face in the counts, the same way
 * they are in the inspectors and the statistics. A face that no model face covers stays its own face.
 *
 * @param content The content of the clipboard.
 * @param showModelFaces Whether the large model faces are the counted faces.
 *
 * @returns The counted faces, each once.
 */
function countedFacesOf(content: ClipboardContent, showModelFaces: boolean): readonly ArxPolygon[] {
  const modelFaces = content.modelFaces ?? []

  if (!showModelFaces || modelFaces.length === 0) {
    return content.polygons
  }

  const modelOfFace = new Map<number, ArxPolygon>()

  for (const model of modelFaces) {
    for (const index of model.faceIndices) {
      modelOfFace.set(index, model.polygon)
    }
  }

  const counted: ArxPolygon[] = []
  const seen = new Set<ArxPolygon>()

  for (const [index, polygon] of content.polygons.entries()) {
    const model = modelOfFace.get(index)

    if (model === undefined) {
      counted.push(polygon)
      continue
    }

    if (!seen.has(model)) {
      seen.add(model)
      counted.push(model)
    }
  }

  return counted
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
 * @param showModelFaces Whether the large model faces are the counted faces.
 *
 * @returns The numbers of the inspector.
 */
export function clipboardInfoOf(
  content: ClipboardContent,
  groupOfName?: TextureGroupReader,
  showModelFaces = false,
): ClipboardInfo {
  const faces = countedFacesOf(content, showModelFaces)
  const textures = texturesOf(content, faces)
  const rooms = new Set<number>()
  let quadCount = 0

  for (const polygon of faces) {
    if (isQuad(polygon)) {
      quadCount = quadCount + 1
    }

    if (polygon.room >= 0) {
      rooms.add(polygon.room)
    }
  }

  return {
    box: faceBoxOf(content.polygons),
    faceCount: faces.length,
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
    triangleCount: faces.length - quadCount,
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
  return clipboardInfoOf(clipboard.value, undefined, !isExportGridVisible.value)
})

/**
 * Reads the group a copy is, when the selection is exactly one.
 *
 * @remarks
 * A copy of a group is a copy of its members (the spawn is not copied): the paste puts the copies in a new group with the
 * same name (TODO 379). A group without a name is still a group: its copy takes the default of its id.
 *
 * @returns The group the selection is exactly, or `undefined` when it is not one.
 */
function copiedGroupOf(): ClipboardContent['group'] {
  const group = groupOfSelection()

  if (group === undefined) {
    return undefined
  }

  return { name: group.name }
}

/**
 * The copied faces of the selection, with their colors and containers.
 *
 * @param map The level on the screen.
 *
 * @returns The copied polygons, their corner colors and the containers they use.
 */
function copiedFacesOf(map: ArxMap): {
  readonly polygons: ArxPolygon[]
  readonly colors: ArxColor[]
  readonly containerIds: Set<number>
  readonly modelFaces: PasteModelFace[]
} {
  const polygons: ArxPolygon[] = []
  const colors: ArxColor[] = []
  const containerIds = new Set<number>()
  const selectedByModel = new Map<ArxPolygon, number[]>()

  for (const index of [...selectionStore.faces.value].toSorted((one, other) => {
    return one - other
  })) {
    const polygon = map.polygons[index]

    if (polygon === undefined) {
      continue
    }

    const position = polygons.length

    polygons.push(structuredClone(polygon))
    containerIds.add(polygon.textureContainerId)

    const model = map.modelFaceOf(polygon)

    if (model !== undefined) {
      const positions = selectedByModel.get(model) ?? []

      positions.push(position)
      selectedByModel.set(model, positions)
    }

    const base = polygon.vertices[0]?.llfColorIdx ?? 0
    let count = 3

    if (isQuad(polygon)) {
      count = 4
    }

    for (let vertex = 0; vertex < count; vertex = vertex + 1) {
      colors.push({ ...(map.llf.colors[base + vertex] ?? WHITE) })
    }
  }

  // a model face travels only when every tile of it is in the copy: the geometry of a part would stand for more faces
  // than the copy holds, and the large face of the copy would cover a surface that is not there
  const modelFaces: PasteModelFace[] = []

  for (const [model, faceIndices] of selectedByModel) {
    if (map.bakedPolygonsOfModelFaceOf(model).length !== faceIndices.length) {
      continue
    }

    modelFaces.push({ faceIndices, polygon: structuredClone(model) })
  }

  return { colors, containerIds, modelFaces, polygons }
}

/**
 * The copied lights of the selection.
 *
 * @param map The level on the screen.
 *
 * @returns The copies of the selected lights.
 */
function copiedLightsOf(map: ArxMap): ArxLight[] {
  const lights: ArxLight[] = []

  for (const index of [...selectionStore.lights.value].toSorted((one, other) => {
    return one - other
  })) {
    const light = map.lights[index]

    if (light !== undefined) {
      lights.push(structuredClone(light))
    }
  }

  return lights
}

/**
 * The copied entities of the selection.
 *
 * @param map The level on the screen.
 *
 * @returns The copies of the selected entities.
 */
function copiedEntitiesOf(map: ArxMap): ArxInteractiveObject[] {
  const entities: ArxInteractiveObject[] = []

  for (const index of [...selectionStore.entities.value].toSorted((one, other) => {
    return one - other
  })) {
    const entity = map.entities[index]

    if (entity !== undefined) {
      entities.push(structuredClone(entity))
    }
  }

  return entities
}

/**
 * The names of the containers a copy uses.
 *
 * @param map The level on the screen.
 * @param containerIds The containers of the copied faces.
 *
 * @returns The names, by the id of the container.
 */
function textureNamesOf(map: ArxMap, containerIds: ReadonlySet<number>): Map<number, string> {
  const textureNames = new Map<number, string>()

  for (const id of containerIds) {
    const name = map.textureNameOf(id)

    if (name !== undefined) {
      textureNames.set(id, name)
    }
  }

  return textureNames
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

  const { polygons, colors, containerIds, modelFaces } = copiedFacesOf(map)
  const lights = copiedLightsOf(map)
  const entities = copiedEntitiesOf(map)

  if (polygons.length === 0 && lights.length === 0 && entities.length === 0) {
    return
  }

  const textureNames = textureNamesOf(map, containerIds)

  let content: ClipboardContent = {
    colors,
    entities,
    lights,
    polygons,
    source: currentMapId.value,
    sourceScenePosition: { ...map.scenePosition },
    textureNames,
  }

  if (modelFaces.length > 0) {
    content = { ...content, modelFaces }
  }

  if (entities.length > 0 && (levelZipData.value !== undefined || map.assets.size > 0)) {
    content = {
      ...content,
      sourceFiles: { assets: new Map(map.assets), zipData: levelZipData.value },
    }
  }

  // the selection of exactly one group is a copy of the group: the paste makes a new group of the copies
  const group = copiedGroupOf()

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
 * Where a cross-level paste puts its content, and the textures the target level has.
 */
export type CrossLevelPasteTarget = {
  /**
   * The spawn of the target level, relative to its scene position: the feet of the player, the way the map's player
   * holds it.
   */
  readonly spawn: ArxVector3
  /**
   * The scene position of the target level.
   */
  readonly scenePosition: ArxVector3
  /**
   * The id of the container of a texture name in the target level, when the level has one.
   *
   * @param name The name of the texture, relative to `graph/obj3d/textures`.
   *
   * @returns The id of the container, or `undefined` when the level does not have the texture.
   */
  readonly textureContainerIdOfName: (name: string) => number | undefined
  /**
   * The id a new texture container of the target level takes.
   *
   * @returns The id of the next texture container.
   */
  readonly nextTextureContainerId: () => number
}

/**
 * The content of a cross-level paste: the faces, the lights and the entities moved into the target level, and the
 * texture containers the target level has to add.
 */
export type CrossLevelPaste = {
  /**
   * The faces, with the target's texture container ids and at the spawn.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The lights, moved to the spawn and relative to the target scene position.
   */
  readonly lights: readonly ArxLight[]
  /**
   * The entities, moved to the spawn and relative to the target scene position.
   */
  readonly entities: readonly ArxInteractiveObject[]
  /**
   * The model faces of the copy, moved with the faces and with the texture ids of the target.
   */
  readonly modelFaces: readonly PasteModelFace[]
  /**
   * The texture containers the target level does not have yet, with the new ids the faces use.
   */
  readonly textures: readonly TextureReference[]
}

/**
 * Reads the center of the box of the faces of a clipboard.
 *
 * @param content The content of the clipboard.
 *
 * @returns The center of the face box, or `undefined` when the clipboard holds no face.
 */
function centerOfFaceBoxOf(content: ClipboardContent): ArxVector3 | undefined {
  const box = faceBoxOf(content.polygons)

  if (box === undefined) {
    return undefined
  }

  return {
    x: (box.maxX + box.minX) / 2,
    y: (box.maxY + box.minY) / 2,
    z: (box.maxZ + box.minZ) / 2,
  }
}

/**
 * Reads the center of the box of a list of points.
 *
 * @param points The points to box.
 *
 * @returns The center of their box, or `undefined` when the list is empty.
 */
function centerOfPointsOf(points: readonly ArxVector3[]): ArxVector3 | undefined {
  const first = points[0]

  if (first === undefined) {
    return undefined
  }

  let minX = first.x
  let minY = first.y
  let minZ = first.z
  let maxX = first.x
  let maxY = first.y
  let maxZ = first.z

  for (const point of points) {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    minZ = Math.min(minZ, point.z)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
    maxZ = Math.max(maxZ, point.z)
  }

  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 }
}

/**
 * Reads the point a cross-level paste puts at the spawn of the target level.
 *
 * @remarks
 * The center of the face box is the anchor when the clipboard holds faces. A clipboard of lights and entities only uses
 * the center of their absolute positions. The anchor is absolute, the way the polygons are; the lights and the
 * entities are made absolute with the source scene position.
 *
 * @param content The clipboard snapshot whose anchor is read.
 * @param sourceScene The scene position of the source level.
 *
 * @returns The absolute anchor of the content, or `undefined` when it holds nothing.
 */
function clipboardAnchorOf(content: ClipboardContent, sourceScene: ArxVector3): ArxVector3 | undefined {
  const faceCenter = centerOfFaceBoxOf(content)

  if (faceCenter !== undefined) {
    return faceCenter
  }

  const positions = [
    ...content.lights.map((light) => {
      return {
        x: sourceScene.x + light.position.x,
        y: sourceScene.y + light.position.y,
        z: sourceScene.z + light.position.z,
      }
    }),
    ...content.entities.map((entity) => {
      return {
        x: sourceScene.x + entity.position.x,
        y: sourceScene.y + entity.position.y,
        z: sourceScene.z + entity.position.z,
      }
    }),
  ]

  return centerOfPointsOf(positions)
}

/**
 * Moves the corners of a polygon by an offset.
 *
 * @param polygon The polygon to move.
 * @param delta The offset, in the coordinates of the level.
 */
function translatePolygonOf(polygon: ArxPolygon, delta: ArxVector3): void {
  let corners = 3

  if (isQuad(polygon)) {
    corners = 4
  }

  for (let index = 0; index < corners; index = index + 1) {
    const corner = polygon.vertices[index]

    if (corner === undefined) {
      continue
    }

    corner.x = corner.x + delta.x
    corner.y = corner.y + delta.y
    corner.z = corner.z + delta.z
  }
}

/**
 * Reads the target position of a light or an entity of a cross-level paste.
 *
 * @remarks
 * The source position is relative to the source scene, and the target position is relative to the target scene: the two
 * scene positions are what keeps the objects at the side of the faces when the levels stand at different places in the
 * game's map.
 *
 * @param position The position in the source level.
 * @param sourceScene The scene position of the source level.
 * @param targetScene The scene position of the target level.
 * @param delta The offset of the content, in absolute coordinates.
 *
 * @returns The position in the target level, relative to its scene position.
 */
function translatedObjectPositionOf(
  position: ArxVector3,
  sourceScene: ArxVector3,
  targetScene: ArxVector3,
  delta: ArxVector3,
): ArxVector3 {
  return {
    x: sourceScene.x + position.x + delta.x - targetScene.x,
    y: sourceScene.y + position.y + delta.y - targetScene.y,
    z: sourceScene.z + position.z + delta.z - targetScene.z,
  }
}

/**
 * Reads the target ids of the textures of a cross-level paste, and the containers the target level lacks.
 *
 * @remarks
 * A texture the target level already has is used by its own id, whatever the id of the source level was. A missing one
 * gets a new id, and its container is left to the caller to add; the polygons point at the new id. A face whose source
 * container has no name keeps its id: the snapshot has nothing to look it up with.
 *
 * @param content The clipboard snapshot whose texture names are read.
 * @param target The level the texture names are looked up in.
 *
 * @returns The id of every source texture in the target, and the missing containers with their new ids.
 */
function crossLevelTextureMapOf(
  content: ClipboardContent,
  target: CrossLevelPasteTarget,
): { readonly ids: ReadonlyMap<number, number>; readonly textures: readonly TextureReference[] } {
  const ids = new Map<number, number>()
  const textures: TextureReference[] = []
  const known = new Map<string, number>()
  let nextId = target.nextTextureContainerId()
  const sourceIds = [
    ...new Set(
      content.polygons.map((polygon) => {
        return polygon.textureContainerId
      }),
    ),
  ].toSorted((one, other) => {
    return one - other
  })

  for (const sourceId of sourceIds) {
    const name = content.textureNames.get(sourceId)

    if (name === undefined) {
      ids.set(sourceId, sourceId)

      continue
    }

    let targetId = known.get(name)

    if (targetId === undefined) {
      targetId = target.textureContainerIdOfName(name)

      if (targetId === undefined) {
        targetId = nextId
        nextId = nextId + 1
        textures.push({ id: targetId, name })
      }

      known.set(name, targetId)
    }

    ids.set(sourceId, targetId)
  }

  return { ids, textures }
}

/**
 * Moves the content of the clipboard to another level for a paste.
 *
 * @remarks
 * The patch moves the center of the face box to the spawn of the target level (the feet of the player), together with
 * the lights and the entities of the clipboard. A clipboard without a face puts the center of its lights and entities
 * at the spawn. The polygons are absolute and the lights and entities relative to the scene position, so the source and
 * the target scene positions are both used. A texture the target level already has is used by its id, and a missing one
 * is added to the record, which takes it out again on undo.
 *
 * @param content The content of the clipboard.
 * @param target The target level and the spawn where the content lands.
 *
 * @returns The moved content and the texture containers to add.
 */
export function crossLevelPasteOf(content: ClipboardContent, target: CrossLevelPasteTarget): CrossLevelPaste {
  const sourceScene = content.sourceScenePosition ?? target.scenePosition
  const spawn = {
    x: target.scenePosition.x + target.spawn.x,
    y: target.scenePosition.y + target.spawn.y,
    z: target.scenePosition.z + target.spawn.z,
  }
  const anchor = clipboardAnchorOf(content, sourceScene)
  let delta: ArxVector3 = { x: 0, y: 0, z: 0 }

  if (anchor !== undefined) {
    delta = { x: spawn.x - anchor.x, y: spawn.y - anchor.y, z: spawn.z - anchor.z }
  }

  const textureMap = crossLevelTextureMapOf(content, target)
  const polygons = content.polygons.map((polygon) => {
    const copy = structuredClone(polygon)
    const targetId = textureMap.ids.get(polygon.textureContainerId)

    if (targetId !== undefined) {
      copy.textureContainerId = targetId
    }

    translatePolygonOf(copy, delta)

    return copy
  })
  const lights = content.lights.map((light) => {
    const copy = structuredClone(light)

    copy.position = translatedObjectPositionOf(light.position, sourceScene, target.scenePosition, delta)

    return copy
  })
  const entities = content.entities.map((entity) => {
    const copy = structuredClone(entity)

    copy.position = translatedObjectPositionOf(entity.position, sourceScene, target.scenePosition, delta)

    return copy
  })
  const modelFaces = (content.modelFaces ?? []).map((model) => {
    const copy = structuredClone(model.polygon)
    const targetId = textureMap.ids.get(model.polygon.textureContainerId)

    if (targetId !== undefined) {
      copy.textureContainerId = targetId
    }

    translatePolygonOf(copy, delta)

    return { faceIndices: [...model.faceIndices], polygon: copy }
  })

  return { entities, lights, modelFaces, polygons, textures: textureMap.textures }
}

/**
 * Reads the target of a cross-level paste from the map of the level store.
 *
 * @param map The target level, with the spawn and the textures.
 *
 * @returns The target the paste reads the spawn, the scene position and the textures from.
 */
function crossLevelTargetOf(map: ArxMap): CrossLevelPasteTarget {
  return {
    nextTextureContainerId: (): number => {
      return map.nextTextureContainerId()
    },
    scenePosition: map.scenePosition,
    spawn: playerSpawnOf(map).position,
    textureContainerIdOfName: (name: string): number | undefined => {
      return map.textureContainerIdOfName(name)
    },
  }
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

let pasting = false

/**
 * Reads the files a copied entity brings, and applies the paste as one step of the history.
 *
 * @returns A promise that settles when the step is on the level.
 */
async function pasteSelectionWhenReadyOf(): Promise<void> {
  const map = levelStore.map.value
  const content = clipboard.value
  const isEmpty = content.polygons.length === 0 && content.lights.length === 0 && content.entities.length === 0

  if (map === undefined || isEmpty) {
    return
  }

  let { entities, lights, polygons } = content
  let modelFaces = content.modelFaces ?? []
  let textures: readonly TextureReference[] = []
  const crossLevel = content.source !== undefined && content.source !== currentMapId.value

  if (crossLevel) {
    const pasted = crossLevelPasteOf(content, crossLevelTargetOf(map))

    entities = pasted.entities
    lights = pasted.lights
    modelFaces = pasted.modelFaces
    polygons = pasted.polygons
    textures = pasted.textures
  }

  let assets: PasteAsset[] = []

  if (entities.length > 0) {
    const pasted = await pasteEntitiesOf(entities, content.sourceFiles, {
      baseZipData: levelZipData.value,
      map,
    })

    entities = pasted.entities
    assets = pasted.assets.map((asset) => {
      return { base64: base64OfBytes(asset.bytes), path: asset.path }
    })
  }

  // a map switch while the files were read: the paste belongs to the level that was on the screen when it started
  if (levelStore.map.value !== map) {
    return
  }

  const firstFace = map.polygons.length
  const firstLight = map.lights.length
  const firstEntity = map.entities.length
  const command = commandOf(
    createPasteFacesRecord(polygons, {
      assets,
      colors: content.colors,
      entities,
      lights,
      modelFaces,
      textures,
    }),
    map,
  )

  if (command === undefined) {
    return
  }

  runStep(command)

  const items: SelectionItem[] = [
    ...Array.from(appendedIndicesOf(firstFace, polygons.length), (index) => {
      return { index, kind: 'face' as const }
    }),
    ...Array.from(appendedIndicesOf(firstLight, lights.length), (index) => {
      return { index, kind: 'light' as const }
    }),
    ...Array.from(appendedIndicesOf(firstEntity, entities.length), (index) => {
      return { index, kind: 'entity' as const }
    }),
  ]

  if (items.length > 0) {
    selectionStore.selectMany(items, 'replace')
  }

  // a copy of a group is a new group of the copies, named after the source: the step of the paste is one, and the group
  // is a step of its own (a metadata step, so the undo takes the group away first, and the copies after it; TODO 379)
  const { group } = content

  if (group !== undefined && (polygons.length > 0 || lights.length > 0 || entities.length > 0)) {
    let name = ''

    if (group.name !== '') {
      name = nextCopyNameOfGroup(group.name)
    }

    createGroupOf(
      {
        entities: appendedIndicesOf(firstEntity, entities.length),
        faces: appendedIndicesOf(firstFace, polygons.length),
        lights: appendedIndicesOf(firstLight, lights.length),
      },
      name,
    )
  }
}

/**
 * Pastes the content of the clipboard into the level, and selects the copies.
 *
 * @remarks
 * The step is a `pasteFaces` record, so the undo takes the pasted faces, lights and entities out and the redo puts them
 * back, in **one** step. The copies go at the end of their own lists (the polygons, the LLF and the DLF). On the level
 * they were copied from, they stand at the place they were copied from: the faces keep their corners, and a light or an
 * entity lands on the very spot of its source, so it stands on it until the author moves it (2026-12-03, the owner). On
 * another level they land at the spawn: the center of the face box (or of the lights and entities when there is no
 * face) goes to the feet of the player, the polygons are in no room, and a texture the level lacks is added with the
 * record, so the undo takes that container out too.
 *
 * An entity brings its model, its main and instance scripts and the textures of its model when the source level has
 * them in its own zip or assets (TODO 463). The paste reads those files before it applies the history step, so a second
 * paste while the first one is reading is ignored.
 *
 * The three selections take the indices of the copies: the author can move them with the gizmo right after a paste.
 */
export function pasteSelection(): void {
  if (pasting) {
    return
  }

  pasting = true

  void pasteSelectionWhenReadyOf()
    .catch((error: unknown) => {
      console.warn('[clipboard] the paste could not finish.', error)
    })
    .finally(() => {
      pasting = false
    })
}

/**
 * Binds the copy and the paste of the clipboard to their keys.
 */
export function startClipboard(): void {
  onKeyboardAction('copySelection', copySelection)
  onKeyboardAction('pasteSelection', pasteSelection)
}
