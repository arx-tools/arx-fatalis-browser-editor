import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  AddEquation,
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
import { drawGizmoAsDifference } from '../../../../../../src/editor/components/widgets/View3DWidget/gizmo/difference.ts'

/**
 * A helper of the tests: the root of the controls, with its gizmo first, then the plane of the drag, the way three
 * builds it. The gizmo holds the three visible modes first, then the invisible pickers and the helper lines.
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
  const original = new MeshBasicMaterial({ color: 0xff_00_00 })
  const mesh = new Mesh(new BoxGeometry(), original)
  const twin = new Mesh(new BoxGeometry(), original)
  const line = new Line(new BufferGeometry(), new LineBasicMaterial())
  const picker = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
  const plane = new Mesh(new BoxGeometry(), new MeshBasicMaterial())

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

void describe('drawGizmoAsDifference', () => {
  void it('draws the visible gizmo as the difference of its color and the picture under it', () => {
    const { helper, mesh, line } = helperOf()

    drawGizmoAsDifference(helper)

    const material = materialOf(mesh)

    // the color of the arrow stays: the difference turns it into the inverse only where the picture under it is bright
    assert.equal(material.color.getHex(), 0xff_00_00)
    assert.equal(material.blending, CustomBlending)
    assert.equal(material.blendEquation, AddEquation)
    assert.equal(material.blendSrc, OneMinusDstColorFactor)
    assert.equal(material.blendDst, OneMinusSrcColorFactor)
    assert.equal(material.transparent, true)

    // the lines of the gizmo are drawn the same way
    const lineMaterial = line.material as LineBasicMaterial

    assert.equal(lineMaterial.blending, CustomBlending)
    assert.equal(lineMaterial.blendSrc, OneMinusDstColorFactor)
  })

  void it('leaves the picker of the gizmo out', () => {
    const { helper, picker } = helperOf()

    drawGizmoAsDifference(helper)

    // the picker of a mode paints nothing: a difference blend would make it a ghost handle
    assert.equal(materialOf(picker).blending, NormalBlending)
  })

  void it('copies a material once, wherever the gizmo uses it', () => {
    const { helper, mesh, twin, original } = helperOf()

    drawGizmoAsDifference(helper)

    assert.equal(materialOf(mesh), materialOf(twin))
    assert.notEqual(materialOf(mesh), original)
  })

  void it('draws a material of an array the same way', () => {
    const helper = new Object3D()
    const gizmo: Object3D & { isTransformControlsGizmo?: boolean } = new Object3D()
    const group = new Group()
    const first = new MeshBasicMaterial()
    const second = new MeshBasicMaterial()
    const mesh = new Mesh(new BoxGeometry(), [first, second])

    gizmo.isTransformControlsGizmo = true
    group.add(mesh)
    gizmo.add(group)
    helper.add(gizmo)

    drawGizmoAsDifference(helper)

    assert.ok(Array.isArray(mesh.material))
    assert.equal(mesh.material.length, 2)
    assert.equal(mesh.material[0]?.blending, CustomBlending)
    assert.equal(mesh.material[1]?.blending, CustomBlending)
    assert.notEqual(mesh.material[0], first)
    assert.notEqual(mesh.material[1], second)
  })

  void it('keeps the plane of the drag and a helper without a gizmo out', () => {
    const withPlane = helperOf()
    const withoutGizmo = helperOf()

    drawGizmoAsDifference(withPlane.helper)
    drawGizmoAsDifference(new Object3D())

    // the plane of the drag is not the gizmo: it paints nothing, and the difference blend would make it a picture
    assert.equal(materialOf(withPlane.plane).blending, NormalBlending)

    // a helper that names no gizmo has nothing to paint, and the call is harmless
    withoutGizmo.helper.children = []

    drawGizmoAsDifference(withoutGizmo.helper)

    assert.equal(materialOf(withoutGizmo.mesh).blending, NormalBlending)
  })
})
