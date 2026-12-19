import type { ArxColor, ArxPolygon } from 'arx-convert/types'
import {
  HISTORY_RECORD_VERSION,
  type ImportMeshRecord,
  type ImportMeshTexture,
  type TextureReference,
} from './types.ts'

/**
 * The optional color and texture pieces of an import record.
 */
type ImportMeshExtras = {
  /**
   * The colors of the corners, when the import brings them.
   */
  readonly colors?: readonly ArxColor[]
  /**
   * The containers of the materials, when the import brings more than the one container.
   */
  readonly textures?: readonly ImportMeshTexture[]
}

/**
 * Builds the record of an imported mesh, the way a step writes it down.
 *
 * @remarks
 * The polygons are copied the way the paste copies them: the map keeps the live faces (a later drag of a corner must not
 * reach back into the step), and the record replays on the level it was made on with the same shapes. The colors are
 * copied too when the import brings them.
 *
 * @param polygons The polygons of the mesh, with the room and the container they take.
 * @param texture The container the faces draw with.
 * @param addedTexture Whether the step adds the container to the level.
 * @param extras The colors and the material containers the import brings.
 *
 * @returns The record of the step.
 */
export function createImportMeshRecord(
  polygons: readonly ArxPolygon[],
  texture: TextureReference,
  addedTexture: boolean,
  extras: ImportMeshExtras = {},
): ImportMeshRecord {
  const record: ImportMeshRecord = {
    version: HISTORY_RECORD_VERSION,
    kind: 'importMesh',
    polygons: polygons.map((polygon) => {
      return structuredClone(polygon)
    }),
    texture: { id: texture.id, name: texture.name },
    addedTexture,
  }

  let next = record
  const { colors, textures } = extras

  if (colors !== undefined) {
    next = {
      ...next,
      colors: colors.map((color) => {
        return { ...color }
      }),
    }
  }

  if (textures !== undefined) {
    next = {
      ...next,
      textures: textures.map((entry) => {
        return { texture: { ...entry.texture }, addedTexture: entry.addedTexture }
      }),
    }
  }

  return next
}
