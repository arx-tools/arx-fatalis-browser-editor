import { isQuad } from 'arx-convert/utils'
import type { ArxPolygon } from 'arx-convert/types'
import type { ArxMap, MapStatistics } from '../../../../generator/ArxMap.ts'
import { persistedRef } from '../../persistedRef/persistedRef.ts'

/**
 * Whether the level shows the export tile grid instead of the large model faces of its source.
 *
 * @remarks
 * With the grid on, the wireframe lines follow the baked polygons (the tile grid the export writes), and the phantom
 * cursor and the selection read those tiles. With it off, the lines, the phantom cursor and the selection read the model
 * faces of a `.rooms` source, so a click takes the large face before the bake. The switch is independent of the
 * wireframe: it also decides the phantom cursor and the selection while the wireframe is off.
 */
export const isExportGridVisible = persistedRef<boolean>({
  key: 'exportGridVisible',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * The face the editor counts a polygon as in the current large-face view.
 *
 * @remarks
 * With the large face subdivision off, the baked tiles of one model face are one face in the counts of the inspectors
 * and the statistics. A polygon without a model face, or a level without a source model, stays its own face.
 *
 * @param map The level the polygon belongs to.
 * @param polygon The baked polygon.
 * @param showModelFaces Whether the large model faces are the counted faces.
 *
 * @returns The model face of the polygon, or the polygon itself.
 */
export function logicalFaceOf(map: ArxMap, polygon: ArxPolygon, showModelFaces: boolean): ArxPolygon {
  if (!showModelFaces || (map.modelPolygons?.length ?? 0) === 0) {
    return polygon
  }

  return map.modelFaceOf(polygon) ?? polygon
}

/**
 * Reads the polygons of a list as the faces the current view counts.
 *
 * @param map The level the polygons belong to.
 * @param polygons The baked polygons.
 * @param showModelFaces Whether the large model faces are the counted faces.
 *
 * @returns The model faces without repeats, or the polygons themselves.
 */
export function logicalFacesOf(map: ArxMap, polygons: Iterable<ArxPolygon>, showModelFaces: boolean): ArxPolygon[] {
  if (!showModelFaces || (map.modelPolygons?.length ?? 0) === 0) {
    return [...polygons]
  }

  const faces = new Set<ArxPolygon>()

  for (const polygon of polygons) {
    faces.add(logicalFaceOf(map, polygon, showModelFaces))
  }

  return faces.values().toArray()
}

/**
 * Reads the face counts of a level in the current large-face view.
 *
 * @param map The level.
 * @param showModelFaces Whether the large model faces are the counted faces.
 *
 * @returns The face, triangle and quad counts of the counted faces.
 */
export function logicalFaceStatisticsOf(
  map: ArxMap,
  showModelFaces: boolean,
): Pick<MapStatistics, 'faceCount' | 'quadCount' | 'triangleCount'> {
  const faces = logicalFacesOf(map, map.polygons, showModelFaces)
  let quadCount = 0

  for (const face of faces) {
    if (isQuad(face)) {
      quadCount = quadCount + 1
    }
  }

  return {
    faceCount: faces.length,
    quadCount,
    triangleCount: faces.length - quadCount,
  }
}
