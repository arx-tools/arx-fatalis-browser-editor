import {
  AddEquation,
  CustomBlending,
  Line,
  Mesh,
  OneMinusDstColorFactor,
  OneMinusSrcColorFactor,
  type Material,
  type Object3D,
} from 'three'

/**
 * How many groups the visible gizmos of the transform controls take at the start of its helper.
 *
 * @remarks
 * The helper of three's `TransformControls` holds the gizmo of every mode first (translate, rotate, scale), then the
 * invisible pickers of those modes, then the helper lines of a drag. Only the first groups are the picture of the gizmo:
 * the pickers must not paint anything, and the helper lines belong to the drag.
 */
const VISIBLE_GIZMO_GROUPS = 3

/**
 * The difference blend: the color of the gizmo against the picture under it.
 *
 * @remarks
 * The line is `source * (1 - destination) + destination * (1 - source)`, the difference of an image editor: over a dark
 * background the material keeps its own color, over a bright one it takes its inverse. That is what makes a red arrow
 * read over a white flame without a depth test or a render order, which the particles of a light cover anyway
 * (2026-12-01, the owner).
 *
 * @param material The material of the gizmo.
 *
 * @returns A copy of it with the difference blend.
 */
function differenceMaterialOf(material: Material): Material {
  const copy = material.clone()

  copy.transparent = true
  copy.blending = CustomBlending
  copy.blendEquation = AddEquation
  copy.blendSrc = OneMinusDstColorFactor
  copy.blendDst = OneMinusSrcColorFactor

  return copy
}

/**
 * Draws the gizmo of three's transform controls as the difference of its color and the picture under it.
 *
 * @remarks
 * The red arrow of a light over a white flame is a white-on-white line: the particles add to the canvas after every other
 * look, so no draw order makes the arrow darker than the flame under it. The difference blend reads the canvas under the
 * line, so the line is the inverse of the flame there, and the color of the arrow where the level is dark (2026-12-01,
 * the owner).
 *
 * @param helper The helper of the transform controls, as `getHelper` gives it.
 */
export function drawGizmoAsDifference(helper: Object3D): void {
  const copies = new WeakMap<Material, Material>()

  /**
   * The difference copy of a material of the gizmo: one copy per material, wherever the gizmo uses it.
   *
   * @param material The material of the gizmo.
   *
   * @returns The copy, or the one the helper already holds for it.
   */
  function copyOf(material: Material): Material {
    const known = copies.get(material)

    if (known !== undefined) {
      return known
    }

    const copy = differenceMaterialOf(material)

    copies.set(material, copy)

    return copy
  }

  // the helper is the root of the controls: its gizmo is the child that says it is one, and the plane of the drag is the
  // other, which paints nothing
  const gizmo = helper.children.find((child) => {
    return (child as { isTransformControlsGizmo?: boolean }).isTransformControlsGizmo === true
  })

  if (gizmo === undefined) {
    return
  }

  let visible = 0

  for (const group of gizmo.children) {
    if (visible >= VISIBLE_GIZMO_GROUPS) {
      break
    }

    visible = visible + 1

    for (const child of group.children) {
      // the parts of the gizmo that paint: a mesh of an arrow, a line of an axis
      if (!(child instanceof Mesh) && !(child instanceof Line)) {
        continue
      }

      const material = child.material as Material | Material[]

      if (Array.isArray(material)) {
        child.material = material.map((entry) => {
          return copyOf(entry)
        })

        continue
      }

      child.material = copyOf(material)
    }
  }
}
