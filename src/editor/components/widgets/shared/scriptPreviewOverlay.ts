import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, type Vector3 } from 'three'
import type { ArxPolygon } from 'arx-convert/types'
import { trianglesOf } from '../../../../generator/csg/volume.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'

/**
 * The color of the mark of the lines of the caret.
 *
 * @remarks
 * A light lilac: the owner asked for the mark of a selected face in a pastel lilac and not the yellow of the pick
 * (2026-12-08), so a line of the source reads as a reading aid and not as a selection. The value is the lilac of the axes
 * of the palette (`$syntax-rooms-alignment`), the color the `.rooms` source writes an alignment with, so the two marks
 * of the format are one color.
 */
const PREVIEW_FILL = '#d295e4'

/**
 * How much of the lilac the mark paints over the faces of the level.
 *
 * @remarks
 * The fill of the selection is 0.35 of the yellow; the mark of a line is a hint that the author reads under the pointer of
 * the source, so it stays a little quieter than a pick.
 */
const PREVIEW_OPACITY = 0.3

/**
 * The order the mark is drawn in, under the fill of the selection (`renderOrder` 7).
 */
const PREVIEW_RENDER_ORDER = 6

/**
 * The faces of the lines of the caret of the `.rooms` editor, as a translucent lilac over the level.
 *
 * @remarks
 * The mark is built from the polygons of the source, not from the level: the faces a cut or the union took are not in the
 * level any more, and the owner wants the box of a `room add` whole in the mark, the parts its cuts took included
 * (2026-12-08, TODO 426). A face is drawn from both sides: the box of a source faces inward, and an author who looks at it
 * from the outside has to see it as well.
 *
 * The fill keeps the depth test (a line behind a wall stays out of the picture) and writes no depth, so the level and the
 * other overlays keep their own surfaces: the polygon offset puts the mark in front of the face it lies on.
 */
export type ScriptPreviewOverlay = {
  /**
   * The mesh of the mark, put into the scene of a view.
   */
  readonly meshes: readonly Mesh[]
  /**
   * Builds the mark of a set of faces, in the space of a scene.
   *
   * @param polygons The faces of the lines of the caret, in the coordinates of the level.
   * @param offset The scene position of the level, already mirrored for the space of the view.
   */
  readonly setPolygons: (polygons: readonly ArxPolygon[], offset: Vector3) => void
  /**
   * Shows or hides the mark with the switch of the editor.
   *
   * @param visible Whether the mark is drawn at all.
   */
  readonly setVisible: (visible: boolean) => void
  /**
   * Frees the geometry and the material of the mark.
   */
  readonly dispose: () => void
}

/**
 * Builds the mark of the lines of the caret.
 *
 * @returns The overlay, with nothing to paint yet.
 */
export function createScriptPreviewOverlay(): ScriptPreviewOverlay {
  const material = new MeshBasicMaterial({
    color: PREVIEW_FILL,
    side: DoubleSide,
    transparent: true,
    opacity: PREVIEW_OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  })
  const mesh = new Mesh(new BufferGeometry(), material)

  mesh.name = 'script-preview'
  mesh.renderOrder = PREVIEW_RENDER_ORDER
  mesh.frustumCulled = false
  mesh.visible = false

  let shown = false
  let hasPositions = false

  return {
    meshes: [mesh],
    setPolygons: (polygons: readonly ArxPolygon[], offset: Vector3): void => {
      const positions: number[] = []

      for (const polygon of polygons) {
        for (const triangle of trianglesOf(polygon)) {
          for (const vertex of triangle) {
            const position = arxVector3toVector3(vertex).sub(offset)

            positions.push(position.x, position.y, position.z)
          }
        }
      }

      const geometry = new BufferGeometry()

      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
      geometry.computeBoundingSphere()
      mesh.geometry.dispose()
      mesh.geometry = geometry
      hasPositions = positions.length > 0
      mesh.visible = shown && hasPositions
    },
    setVisible: (visible: boolean): void => {
      // the geometry of the mark has no position attribute before the first set of faces: the empty geometry of a fresh
      // mesh has nothing to read, and the switch of the editor comes before the faces of a level (2026-12-08)
      shown = visible
      mesh.visible = visible && hasPositions
    },
    dispose: (): void => {
      mesh.geometry.dispose()
      material.dispose()
    },
  }
}
