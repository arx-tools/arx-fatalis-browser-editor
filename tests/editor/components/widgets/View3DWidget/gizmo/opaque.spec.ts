import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  BoxGeometry,
  BufferGeometry,
  CustomBlending,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  Object3D,
  OneMinusDstColorFactor,
  OneMinusSrcColorFactor,
} from 'three'
import { makeGizmoOpaque } from '../../../../../../src/editor/components/widgets/View3DWidget/gizmo/opaque.ts'

/**
 * A helper of the tests: the root of the controls, with its gizmo first, then the plane of the drag, the way three
 * builds it.
 *
 * @returns The helper and the parts the tests read.
 */
function helperOf(): {
  helper: Object3D
  mesh: Mesh
  twin: Mesh
  line: Line
  picker: Mesh
  plane: Mesh
  original: MeshBasicMaterial
} {
  const helper = new Object3D()
  const gizmo: Object3D & { isTransformControlsGizmo?: boolean } = new Object3D()
  const translate = new Group()
  const original = new MeshBasicMaterial({ color: 0xff_00_00, opacity: 0.5, transparent: true })
  const mesh = new Mesh(new BoxGeometry(), original)
  const twin = new Mesh(new BoxGeometry(), original)
  const line = new Line(new BufferGeometry(), new LineBasicMaterial({ opacity: 0.5, transparent: true }))
  const picker = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ opacity: 0.15, transparent: true }))
  const plane = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ opacity: 0.1, transparent: true }))

  gizmo.isTransformControlsGizmo = true
  translate.add(mesh, twin, line)
  gizmo.add(translate, new Group(), new Group(), picker, new Group(), new Group())
  helper.add(gizmo, plane)

  return { helper, mesh, twin, line, picker, plane, original }
}

/**
 * Reads the material of a mesh of the tests.
 *
 * @param mesh The mesh to read.
 *
 * @returns The material, which the tests give as one material.
 */
function materialOf(mesh: Mesh): MeshBasicMaterial {
  const { material } = mesh

  assert.ok(material instanceof MeshBasicMaterial)

  return material
}

void describe('makeGizmoOpaque', () => {
  void it('keeps the color of the gizmo and makes every state opaque', () => {
    const { helper, mesh, line } = helperOf()

    makeGizmoOpaque(helper)

    const material = materialOf(mesh)

    // the handle keeps the color it has, and nothing of the picture under it changes that. It stays in the transparent
    // pass: that is the pass of the signs and the markers, and the gizmo has to be drawn after them
    assert.equal(material.color.getHex(), 0xff_00_00)
    assert.equal(material.transparent, true)
    assert.equal(material.opacity, 1)
    assert.equal(material.depthTest, false)
    assert.equal(material.depthWrite, false)
    assert.equal(mesh.renderOrder, Number.POSITIVE_INFINITY)

    const lineMaterial = line.material as LineBasicMaterial

    assert.equal(lineMaterial.transparent, true)
    assert.equal(lineMaterial.opacity, 1)
  })

  void it('takes the custom blend of a material back to the normal one', () => {
    const { helper, mesh } = helperOf()

    materialOf(mesh).blending = CustomBlending
    materialOf(mesh).blendSrc = OneMinusDstColorFactor
    materialOf(mesh).blendDst = OneMinusSrcColorFactor

    makeGizmoOpaque(helper)

    assert.equal(materialOf(mesh).blending, NormalBlending)
    assert.equal(materialOf(mesh).opacity, 1)
  })

  void it('changes the shared material in place, once', () => {
    const { helper, mesh, twin, original } = helperOf()

    makeGizmoOpaque(helper)

    assert.equal(materialOf(mesh), original)
    assert.equal(materialOf(twin), original)
    assert.equal(materialOf(mesh).opacity, 1)
  })

  void it('leaves the plane of the drag and a helper without a gizmo out', () => {
    const withPlane = helperOf()

    makeGizmoOpaque(withPlane.helper)

    // the plane of the drag is not the gizmo: its material is left as the controls built it
    assert.equal(materialOf(withPlane.plane).transparent, true)
    assert.equal(materialOf(withPlane.plane).opacity, 0.1)

    const withoutGizmo = helperOf()

    withoutGizmo.helper.children = []

    makeGizmoOpaque(withoutGizmo.helper)

    assert.equal(materialOf(withoutGizmo.mesh).transparent, true)
  })
})
