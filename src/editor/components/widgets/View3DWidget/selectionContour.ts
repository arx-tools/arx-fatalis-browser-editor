import type { ArxPolygon } from 'arx-convert/types'
import {
  BufferGeometry,
  Color as ThreeColor,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Camera,
  type Vector3,
  type WebGLRenderer,
} from 'three'
import type { SelectionMode } from '../../../modules/selection/selectionStore.ts'
import { CONTOUR_FRAGMENT_SHADER, createContourPass } from './contourPass.ts'
import { polygonFillGeometry } from './polygonSelection.ts'

/**
 * The contour of the faces the crosshair is on, drawn in the frame of the canvas.
 *
 * @remarks
 * The outline of a set of faces is a screen-space question: the edge of the model is not the edge the author sees (a
 * raised face covers the part of it that runs behind), and a line built from the faces shows through what hides it
 * (2026-11-18, the owner: the phantom of a group crossed a fold of the bed). The line comes from the pass of the
 * contour (see `contourPass.ts`), and the mask is the faces themselves.
 */
export type SelectionContour = {
  /**
   * Outlines these faces, or takes the outline away.
   *
   * @param polygons The faces to outline; an empty list takes the contour away.
   * @param mode The mode of the click that is about to happen; it colors the contour.
   */
  readonly set: (polygons: readonly ArxPolygon[], mode: SelectionMode) => void
  /**
   * Draws the contour over the scene of the view.
   *
   * @param camera The camera the scene was drawn with: the mask is a picture of the same view.
   */
  readonly render: (camera: Camera) => void
  /**
   * Frees the target, the geometries and the materials.
   */
  readonly dispose: () => void
}

/**
 * Tells whether two lists of faces are the same list, face by face.
 *
 * @remarks
 * A pick of the crosshair builds the faces of the group it lands on again, in a new array: the mask of the contour is the
 * same picture while the author stands on one group, and building its geometry again is what a hover of a big group pays
 * for (130 446 faces took the view to 5 FPS, 2026-11-26, the owner). The check is the identity of the faces and not a
 * tag of the group: the same faces are the same mask, wherever the list came from.
 *
 * @param one The faces the mask holds.
 * @param other The faces a pick asks for.
 *
 * @returns True when the two lists hold the same faces in the same order.
 */
export function sameFaceListOf(one: readonly ArxPolygon[], other: readonly ArxPolygon[]): boolean {
  if (one.length !== other.length) {
    return false
  }

  for (let index = 0; index < one.length; index = index + 1) {
    if (one[index] !== other[index]) {
      return false
    }
  }

  return true
}

/**
 * The color of the contour of a mode.
 *
 * @param mode The mode of the click that is about to happen: green adds, red takes away.
 *
 * @returns The color, as three numbers of red, green and blue.
 */
function colorOf(mode: SelectionMode): readonly [number, number, number] {
  if (mode === 'remove') {
    return [1, 0, 0]
  }

  return [0, 1, 0]
}

/**
 * Builds the contour of the faces under the crosshair.
 *
 * @param renderer The renderer of the view.
 * @param offset The scene position of the level, already mirrored.
 * @param fixedColor The color of the contour, when the caller does not want the color of the click mode. The group of
 * the selection reads red, like the selected lights and entities of a group.
 *
 * @returns The contour, with nothing outlined yet.
 */
export function createSelectionContour(
  renderer: WebGLRenderer,
  offset: Vector3,
  fixedColor?: readonly [number, number, number],
): SelectionContour {
  const pass = createContourPass(renderer, CONTOUR_FRAGMENT_SHADER, { color: { value: new ThreeColor(0, 1, 0) } })
  const maskMaterial = new MeshBasicMaterial({ color: 0xff_ff_ff })
  const mask = new Mesh<BufferGeometry, MeshBasicMaterial>(new PlaneGeometry(1, 1), maskMaterial)

  pass.scene.add(mask)

  let polygons: readonly ArxPolygon[] = []

  return {
    set: (next: readonly ArxPolygon[], mode: SelectionMode): void => {
      // the color of the contour is read on every ask: the same faces under a remove are red, and the mask is the same
      const color = fixedColor ?? colorOf(mode)
      const uniform = pass.material.uniforms.color as { value: ThreeColor }

      uniform.value.setRGB(color[0], color[1], color[2])

      // the same faces are the same mask: a pick that lands on the same group keeps the geometry it built (2026-11-26,
      // the owner: the hover of a big group took the view to 5 FPS)
      if (sameFaceListOf(polygons, next)) {
        return
      }

      polygons = next
      pass.markDirty()
      mask.geometry.dispose()

      if (polygons.length === 0) {
        mask.geometry = new BufferGeometry()

        return
      }

      mask.geometry = polygonFillGeometry(polygons, offset)
    },
    render: (camera: Camera): void => {
      if (polygons.length === 0) {
        return
      }

      pass.render(camera)
    },
    dispose: (): void => {
      pass.dispose()
      mask.geometry.dispose()
      maskMaterial.dispose()
    },
  }
}
