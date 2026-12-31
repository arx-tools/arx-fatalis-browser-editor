import type { ArxMap } from '../../../generator/ArxMap.ts'

/**
 * Expands a face selection to the model faces that cover the selected tiles.
 *
 * @remarks
 * The model view of the `.rooms` editor takes a click by the large face of the source. A selection made in the export
 * grid holds tiles; when the grid is turned off, the tiles of every touched model face are added, so the whole face
 * reads as one selection. A tile that is already its own face (a split face or a face without a model) stays as it is,
 * and so does a selection that already holds every tile of its model faces.
 *
 * @param map The level whose model faces are read.
 * @param faces The selected face indices.
 *
 * @returns The expanded set, or `undefined` when there is nothing to add.
 */
export function expandFacesToModelFacesOf(map: ArxMap, faces: ReadonlySet<number>): ReadonlySet<number> | undefined {
  const expanded = new Set(faces)

  for (const index of faces) {
    const tile = map.polygons[index]

    if (tile === undefined) {
      continue
    }

    const model = map.modelFaceOf(tile)

    if (model === undefined || model === tile) {
      continue
    }

    for (const member of map.bakedPolygonsOfModelFaceOf(model)) {
      const memberIndex = map.polygons.indexOf(member)

      if (memberIndex !== -1) {
        expanded.add(memberIndex)
      }
    }
  }

  if (expanded.size === faces.size) {
    return undefined
  }

  return expanded
}
