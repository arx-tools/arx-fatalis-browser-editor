/**
 * The commands of the mesh records: import, paste and CSG.
 */

import type { ArxColor, ArxPolygon } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import type { PolygonInsertion } from '../../../../generator/arxMap/removal.ts'
import { bumpLightingCacheVersion } from '../../level/edit/lightingCache.ts'
import { bytesOfBase64 } from '../../level/assets/assetFiles.ts'
import { NO_ROOM } from '../../rooms/roomList.ts'
import type { HistoryCommand } from '../history.ts'
import { labelOf } from '../records/label.ts'
import type {
  CsgFacesRecord,
  ImportMeshRecord,
  MutableLevel,
  PasteFacesRecord,
  TextureReference,
} from '../records/types.ts'

/**
 * Puts polygons at the end of the level.
 *
 * @param level The level to add to.
 * @param polygons The polygons to add, in order.
 */
function addPolygonsAtTheEndOf(level: MutableLevel, polygons: readonly ArxPolygon[]): void {
  const insertions = Array.from(polygons, (polygon, position): PolygonInsertion => {
    return { index: level.polygons.length + position, polygon }
  })

  level.polygons.insert(insertions)
}

/**
 * The colors a pasted face takes from the palette of the level.
 *
 * @remarks
 * A record written before the colors travelled in it has no block of its own: the faces name the palette entries of
 * the level, and the paste takes those (the colors of the place they came from).
 *
 * @param polygons The faces of the record.
 * @param palette The palette of the level.
 *
 * @returns The colors of the corners, in the order of the polygons.
 */
function colorsOf(polygons: readonly ArxPolygon[], palette: readonly ArxColor[]): ArxColor[] {
  const colors: ArxColor[] = []

  for (const polygon of polygons) {
    const base = polygon.vertices[0]?.llfColorIdx ?? 0
    let count = 3

    if (isQuad(polygon)) {
      count = 4
    }

    for (let vertex = 0; vertex < count; vertex = vertex + 1) {
      colors.push({ ...(palette[base + vertex] ?? { r: 255, g: 255, b: 255, a: 255 }) })
    }
  }

  return colors
}

/**
 * The faces a step put at the end of the level, with the block of colors they took.
 */
type AppendedFaces = {
  /**
   * The polygons of the step, as they went into the level.
   */
  readonly inserted: readonly ArxPolygon[]
  /**
   * How many colors the step appended to the palette.
   */
  readonly appended: number
}

/**
 * Puts polygons at the end of the level, with a block of colors of their own.
 *
 * @remarks
 * The two steps that bring faces of their own (a paste and an import) land here: the colors are appended to the palette
 * of the level, and every corner of a face names its color, so a bake that moves the light of the place can move the
 * colors of the new faces with it. The room of a face is the one the record gives (the import), or no room at all (the
 * paste, which a face of another room would take the flat color of).
 *
 * @param level The level to add to.
 * @param polygons The polygons to put in, as the record holds them.
 * @param colors The colors of the corners, or `undefined` to read them from the palette of the level.
 * @param room The room every face takes, or `undefined` to keep the one it carries.
 *
 * @returns The faces that went in and how many colors came with them.
 */
function appendFacesOf(
  level: MutableLevel,
  polygons: readonly ArxPolygon[],
  colors: readonly ArxColor[] | undefined,
  room?: number,
): AppendedFaces {
  const start = level.llf.colors.length
  const block = colors ?? colorsOf(polygons, level.llf.colors)

  level.addLightingColors(block)

  // the palette grew: a palette baked before this step (the cache of a profile switch) is shorter than the level needs,
  // and writing it back would leave the new faces without a color (their index falls outside of it, and they draw black
  // whatever the profile is). The step that appends the colors is the one that says so (2026-11-27, the owner)
  bumpLightingCacheVersion()

  let offset = 0

  const inserted = polygons.map((polygon) => {
    const copy = structuredClone(polygon)

    if (room !== undefined) {
      copy.room = room
    }

    let count = 3

    if (isQuad(copy)) {
      count = 4
    }

    for (let vertex = 0; vertex < copy.vertices.length; vertex = vertex + 1) {
      let colorIndex = start + offset

      // the fourth vertex of a triangle has no color of its own: it takes the first one, which the game does not read
      if (vertex < count) {
        colorIndex = colorIndex + vertex
      }

      copy.vertices[vertex].llfColorIdx = colorIndex
    }

    offset = offset + count

    return copy
  })

  addPolygonsAtTheEndOf(level, inserted)

  return { inserted, appended: block.length }
}

/**
 * Builds the command of an imported mesh.
 *
 * @remarks
 * The faces go to the end of the level, the way a paste puts them, with the block of colors they take; the container of
 * the texture is added when the level did not have one with that name (the import of a level that never used the missing
 * texture of the generator). The undo takes the faces, the colors and the container back together, so a level edited and
 * undone is the level that was loaded.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command of the step.
 */
export function importMeshCommandOf(record: ImportMeshRecord, level: MutableLevel): HistoryCommand {
  let inserted: readonly ArxPolygon[] = []
  let appended = 0
  const addedContainers: TextureReference[] = []

  if (record.textures === undefined) {
    if (record.addedTexture) {
      addedContainers.push(record.texture)
    }
  } else {
    for (const entry of record.textures) {
      if (entry.addedTexture) {
        addedContainers.push(entry.texture)
      }
    }
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      for (const texture of addedContainers) {
        level.addTextureContainer(texture.id, texture.name)
      }

      const faces = appendFacesOf(level, record.polygons, record.colors)

      inserted = faces.inserted
      appended = faces.appended
    },
    revert: (): void => {
      level.polygons.remove(inserted)
      level.removeLightingColors(appended)

      for (const texture of addedContainers) {
        level.removeTextureContainer(texture.id)
      }
    },
  }
}

/**
 * Builds the command of a paste.
 *
 * @remarks
 * The step puts the polygons of the record at the end of the level, and the undo takes them out again. The polygons
 * are copied on every apply, so the record (and the clipboard it came from) keeps the state of the paste: a later edit
 * of the pasted faces moves the level, not the record, and the redo puts the faces back as they were copied.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command of the step.
 */
export function pasteFacesCommandOf(record: PasteFacesRecord, level: MutableLevel): HistoryCommand {
  let inserted: readonly ArxPolygon[] = []
  let appended = 0
  let lightStart = 0
  let lightCount = 0
  let entityStart = 0
  let entityCount = 0
  let modelFacesBefore: readonly ArxPolygon[] | undefined
  let modelFacesChanged = false

  /**
   * How many light indices the paste put at the end of the LLF.
   *
   * @returns The indices, in the order of the record.
   */
  function pastedLightIndices(): number[] {
    return Array.from({ length: lightCount }, (_, position) => {
      return lightStart + position
    })
  }

  /**
   * How many entity indices the paste put at the end of the DLF list.
   *
   * @returns The indices, in the order of the record.
   */
  function pastedEntityIndices(): number[] {
    return Array.from({ length: entityCount }, (_, position) => {
      return entityStart + position
    })
  }

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      // a copied entity brings its model and its scripts in the assets of the level, and the files win over the zip and
      // the data directory (TODO 463)
      for (const asset of record.assets ?? []) {
        level.addAsset(asset.path, bytesOfBase64(asset.base64))
      }

      // a cross-level paste adds the containers of the textures the level did not have, so the faces it puts in can name
      // them (the undo takes both out together)
      for (const texture of record.textures ?? []) {
        level.addTextureContainer(texture.id, texture.name)
      }

      // the paste makes a new face of the level, and it is in no room yet: the room of the source is a fact of the faces
      // it was cut from, and a pasted face that kept it takes the flat color of that room in the room map, so it
      // disappears over a floor of the same room (the carpet of the throne room lifted over its own floor, 2026-11-24)
      const faces = appendFacesOf(level, record.polygons, record.colors, NO_ROOM)

      inserted = faces.inserted
      appended = faces.appended

      // a copy of whole model faces keeps them: the large face of the copy covers its pasted tiles again. The geometry
      // lookup can not tell a face from its copy standing on the same surface, so the copied tiles are mapped to their
      // own model face after the list is set (a copied face is in no room, the way its tiles are)
      const modelFaces = record.modelFaces ?? []

      if (modelFaces.length > 0 && level.setModelPolygons !== undefined) {
        modelFacesBefore = level.modelPolygons
        modelFacesChanged = true
        const copies = modelFaces.map((model) => {
          const copy = structuredClone(model.polygon)

          copy.room = NO_ROOM

          return copy
        })

        level.setModelPolygons([...(modelFacesBefore ?? []), ...copies])

        for (const [position, model] of copies.entries()) {
          const source = modelFaces[position]

          if (source === undefined || level.assignModelFaceOf === undefined) {
            continue
          }

          const tiles: ArxPolygon[] = []

          for (const index of source.faceIndices) {
            const tile = inserted[index]

            if (tile !== undefined) {
              tiles.push(tile)
            }
          }

          level.assignModelFaceOf(tiles, model)
        }
      }

      // the lights and the entities go to the end of their own lists, the way the faces do: the indices of the level stay
      // where they are, and the pasted copies are the last ones of each list (TODO 372). The copies are made again from
      // the record, so a later edit of a pasted light or entity moves the level, not the clipboard.
      const lights = record.lights ?? []
      const entities = record.entities ?? []

      lightStart = level.lights.length
      lightCount = lights.length
      entityStart = level.entities.length
      entityCount = entities.length

      level.insertLights(
        lights.map((light, position) => {
          return { index: lightStart + position, light: structuredClone(light) }
        }),
      )
      level.insertEntities(
        entities.map((entity, position) => {
          return { index: entityStart + position, entity: structuredClone(entity) }
        }),
      )
    },
    revert: (): void => {
      level.removeEntities(pastedEntityIndices())
      level.removeLights(pastedLightIndices())
      level.polygons.remove(inserted)
      level.removeLightingColors(appended)

      if (modelFacesChanged) {
        level.setModelPolygons?.(modelFacesBefore)
        modelFacesChanged = false
      }

      for (const texture of record.textures ?? []) {
        level.removeTextureContainer(texture.id)
      }

      for (const asset of record.assets ?? []) {
        level.removeAsset(asset.path)
      }
    },
  }
}

/**
 * Builds the command of a CSG step.
 *
 * @remarks
 * The step takes the source faces out and puts the result at the end of the level, the way the paste does. The result
 * is built before the step, so its polygons and colors travel in the record; the command copies them in again on every
 * apply. The undo puts the source faces back at their indices and takes the new faces and their colors away.
 *
 * @param record The record of the step.
 * @param level The level the step changes.
 *
 * @returns The command, or undefined when a source face of the record is not in the level.
 */
export function csgFacesCommandOf(record: CsgFacesRecord, level: MutableLevel): HistoryCommand | undefined {
  const insertions: PolygonInsertion[] = []

  for (const index of record.faces) {
    const polygon = level.polygons[index]

    if (polygon === undefined) {
      return undefined
    }

    insertions.push({ index, polygon })
  }

  let inserted: readonly ArxPolygon[] = []
  let appended = 0

  return {
    label: labelOf(record),
    record,
    apply: (): void => {
      level.polygons.remove(
        insertions.map((insertion) => {
          return insertion.polygon
        }),
      )

      const faces = appendFacesOf(level, record.polygons, record.colors)

      inserted = faces.inserted
      appended = faces.appended
    },
    revert: (): void => {
      level.polygons.remove(inserted)
      level.removeLightingColors(appended)
      level.polygons.insert(insertions)
    },
  }
}
