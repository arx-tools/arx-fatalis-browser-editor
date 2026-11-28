import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BoxGeometry, Color, DataTexture, Group, Mesh, MeshBasicMaterial, ShaderMaterial, Texture } from 'three'
import {
  createMaskPaint,
  entityInstanceIndex,
  maskMeshesOf,
  type MaskPaint,
} from '../../../../../src/editor/components/widgets/View3DWidget/entityOutline.ts'

/**
 * Builds the model of an entity: a group with a box in it.
 *
 * @param index The index of the entity in the DLF list, or `undefined` for a child of the group that is not one.
 *
 * @returns The group of the model.
 */
function instanceOf(index?: number): Group {
  const instance = new Group()

  if (index !== undefined) {
    instance.userData.entityIndex = index
  }

  instance.add(new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial()))

  return instance
}

void describe('entityInstanceIndex', () => {
  void it('reads the model of every entity of the level', () => {
    const first = instanceOf(4)
    const second = instanceOf(5)
    const models = new Group()

    models.add(first, second)

    const instances = entityInstanceIndex(models)

    assert.equal(instances.size, 2)
    assert.equal(instances.get(4), first)
    assert.equal(instances.get(5), second)
  })

  void it('leaves a child of the group without an index out', () => {
    const models = new Group()

    models.add(instanceOf(1), instanceOf())

    assert.equal(entityInstanceIndex(models).size, 1)
  })

  void it('reads no instance of a level without models', () => {
    assert.equal(entityInstanceIndex(new Group()).size, 0)
  })
})

/**
 * The paint of a mask of the tests: the white channel of the crosshair.
 *
 * @returns The paint of the state.
 */
function paintOf(): MaskPaint {
  return createMaskPaint(new Color(1, 1, 1))
}

void describe('maskMeshesOf', () => {
  void it('draws a clone of every visible mesh of the model', () => {
    const paint = paintOf()
    const instance = instanceOf(0)

    instance.add(new Mesh(new BoxGeometry(4, 4, 4), new MeshBasicMaterial()))

    const pairs = maskMeshesOf(instance, paint)
    const materials = pairs.map((pair) => {
      return pair.mesh.material
    })

    assert.equal(pairs.length, 2)
    assert.ok(
      materials.every((material) => {
        return material instanceof ShaderMaterial
      }),
    )
    assert.notEqual(materials[0], materials[1])
  })

  void it('draws the texture of the model to keep the cutout of it', () => {
    const paint = paintOf()
    const texture = new Texture()
    const source = new MeshBasicMaterial({ map: texture, alphaTest: 0.5 })
    const instance = new Group()

    instance.add(new Mesh(new BoxGeometry(4, 4, 4), source))

    const [pair] = maskMeshesOf(instance, paint)

    assert.ok(pair?.mesh.material instanceof ShaderMaterial)

    const { uniforms } = pair.mesh.material

    assert.equal(uniforms.map?.value, texture)
    assert.equal(uniforms.alphaTest?.value, 0.5)
    // the color of the mask is the state, not the texture: a dark texture would fade the line
    assert.ok(uniforms.color?.value instanceof Color)
    assert.equal(uniforms.color.value.getHex(), 0xff_ff_ff)
  })

  void it('draws a model without a texture with a white pixel, and nothing is cut', () => {
    const paint = paintOf()
    const instance = new Group()

    instance.add(new Mesh(new BoxGeometry(4, 4, 4), new MeshBasicMaterial()))

    const [pair] = maskMeshesOf(instance, paint)

    assert.ok(pair?.mesh.material instanceof ShaderMaterial)

    const { uniforms } = pair.mesh.material

    assert.ok(uniforms.map?.value instanceof DataTexture)
    assert.equal(uniforms.alphaTest?.value, 0)
  })

  void it('draws one material of the mask for each material of the model', () => {
    const paint = paintOf()
    const texture = new Texture()
    const first = new MeshBasicMaterial({ map: texture, alphaTest: 0.5 })
    const second = new MeshBasicMaterial()
    const instance = new Group()

    instance.add(new Mesh(new BoxGeometry(4, 4, 4), [first, second]))

    const [pair] = maskMeshesOf(instance, paint)
    const material = pair?.mesh.material

    assert.ok(Array.isArray(material))
    assert.equal(material.length, 2)

    // a material of a model is one material of the mask, wherever the model uses it
    const other = new Group()

    other.add(new Mesh(new BoxGeometry(2, 2, 2), first))

    const [again] = maskMeshesOf(other, paint)

    assert.equal(again?.mesh.material, material[0])
  })

  void it('draws the geometry of the model without a copy of it', () => {
    const instance = instanceOf(0)
    const source = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial())

    instance.add(source)

    const pair = maskMeshesOf(instance, paintOf()).at(1)

    assert.equal(pair?.mesh.geometry, source.geometry)
    assert.equal(pair?.source, source)
  })

  void it('leaves a mesh the scene does not draw out', () => {
    const instance = instanceOf(0)
    const hidden = new Mesh(new BoxGeometry(4, 4, 4), new MeshBasicMaterial())

    hidden.visible = false
    instance.add(hidden)

    assert.equal(maskMeshesOf(instance, paintOf()).length, 1)
  })

  void it('leaves the meshes of a model under a hidden part out', () => {
    const instance = instanceOf(0)
    const part = new Group()

    part.visible = false
    part.add(new Mesh(new BoxGeometry(4, 4, 4), new MeshBasicMaterial()))
    instance.add(part)

    assert.equal(maskMeshesOf(instance, paintOf()).length, 1)
  })

  void it('keeps the place of the clone to the render that reads it', () => {
    const [pair] = maskMeshesOf(instanceOf(0), paintOf())

    assert.equal(pair?.mesh.matrixAutoUpdate, false)
  })
})
