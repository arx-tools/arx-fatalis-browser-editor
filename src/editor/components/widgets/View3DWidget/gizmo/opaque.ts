import { Line, Mesh, NormalBlending, type Material, type Object3D } from 'three'

/**
 * The type of a material of the transform controls: the helper of three keeps its own two fields on it.
 */
type GizmoMaterial = Material & {
  _opacity?: number
}

/**
 * Writes the opaque state on one material of the gizmo.
 *
 * @param material The material to change.
 */
function applyOpaqueOf(material: Material): void {
  material.transparent = true
  material.opacity = 1
  material.blending = NormalBlending
  material.depthTest = false
  material.depthWrite = false
  material.needsUpdate = true

  // the update of the controls remembers the opacity of the first frame: it has to remember the opaque one
  const tracked = material as GizmoMaterial

  tracked._opacity = 1
}

/**
 * Makes the elements of the transform controls read in their own color.
 *
 * @remarks
 * The gizmo of three blends its colors as the **difference** of the picture under it, and its two states are translucent
 * (the hover of an axis fills its shapes at 0.5, the ring of the screen at 0.25). Over the bright checkerboard of a level
 * that turned the green, red and blue handles into their inverse, and the author could not find them. The handles keep
 * the colors of three, and their opacity is 1: the level under them changes nothing of what they look like
 * (2026-12-17, the owner).
 *
 * The materials are written in place: the update of the controls keeps their original colors and restores the opacity
 * it remembers, so the remembered opacity has to be 1 as well. The transparent pass is kept on purpose: the scene draws
 * the transparent things (the signs of the missing models, the markers of the lights, the fog) after the opaque ones,
 * and a gizmo drawn in the opaque pass would be covered by them. With opacity 1 the color is still the raw color of
 * three, and the render order keeps the gizmo over every other transparent thing (2026-12-17, the owner).
 *
 * @param helper The helper of the transform controls, as `getHelper` gives it.
 */
export function makeGizmoOpaque(helper: Object3D): void {
  // the helper is the root of the controls: its gizmo is the child that says it is one, and the plane of the drag is the
  // other, which paints nothing
  const gizmo = helper.children.find((child) => {
    return (child as { isTransformControlsGizmo?: boolean }).isTransformControlsGizmo === true
  })

  if (gizmo === undefined) {
    return
  }

  gizmo.traverse((object) => {
    if (!(object instanceof Mesh) && !(object instanceof Line)) {
      return
    }

    const material = object.material as Material | Material[]

    // a handle of the controls is drawn after every other thing of the scene
    object.renderOrder = Number.POSITIVE_INFINITY

    if (Array.isArray(material)) {
      for (const entry of material) {
        applyOpaqueOf(entry)
      }

      return
    }

    applyOpaqueOf(material)
  })
}
