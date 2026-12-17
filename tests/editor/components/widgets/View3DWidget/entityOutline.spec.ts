import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  ShaderMaterial,
  Texture,
  Vector2,
  type Object3D,
  type Scene,
  type WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'
import {
  ENTITY_OUTLINE_FRAGMENT_SHADER,
  createEntityOutline,
  createMaskPaint,
  entityInstanceIndex,
  maskMeshesOf,
  type MaskPaint,
} from '../../../../../src/editor/components/widgets/View3DWidget/entityOutline.ts'

/**
 * The scenes and the targets a fake renderer was asked to draw, in order.
 */
type RendererCalls = {
  /**
   * The scenes it was asked to draw.
   */
  scenes: Scene[]
  /**
   * The render target of each draw: `null` is the canvas.
   */
  targets: Array<WebGLRenderTarget | null>
}

/**
 * Builds a renderer that records the calls instead of drawing them.
 *
 * @returns The renderer and the calls it took.
 */
function rendererOf(): { renderer: WebGLRenderer; calls: RendererCalls } {
  const calls: RendererCalls = { scenes: [], targets: [] }
  const size = new Vector2(800, 400)
  const renderer = {
    autoClear: true,
    getDrawingBufferSize: (target: Vector2): Vector2 => {
      return target.copy(size)
    },
    setRenderTarget: (target: WebGLRenderTarget | null): void => {
      calls.targets.push(target)
    },
    render: (scene: Scene): void => {
      // the fake renderer draws nothing, and the scene is what the test reads: the camera of the draw is not
      calls.scenes.push(scene)
    },
  }

  return { renderer: renderer as unknown as WebGLRenderer, calls }
}

/**
 * Builds a camera of the tests.
 *
 * @returns A perspective camera at the origin, with its matrices up to date.
 */
function cameraOf(): PerspectiveCamera {
  const camera = new PerspectiveCamera(75, 1, 0.1, 10_000)

  camera.updateMatrixWorld()

  return camera
}

/**
 * Reads the groups of the mask of an outline, in the order they were added.
 *
 * @param calls The calls of the fake renderer.
 *
 * @returns The groups of the mask scene, as they were drawn last.
 */
function maskGroupsOf(calls: RendererCalls): readonly Object3D[] {
  const [mask] = calls.scenes

  return (mask?.children ?? []).filter((child) => {
    return child instanceof Group
  })
}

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

  void it('keeps the meshes of a hidden model root for the outline of a hidden group member', () => {
    const instance = instanceOf(0)

    instance.visible = false

    assert.equal(maskMeshesOf(instance, paintOf()).length, 0)
    assert.equal(maskMeshesOf(instance, paintOf(), true).length, 1)
  })

  void it('keeps the place of the clone to the render that reads it', () => {
    const [pair] = maskMeshesOf(instanceOf(0), paintOf())

    assert.equal(pair?.mesh.matrixAutoUpdate, false)
  })
})

void describe('createMaskPaint', () => {
  void it('draws a state as a coverage: no depth, and the two states add up', () => {
    const paint = paintOf()
    const material = paint.materialOf(new MeshBasicMaterial())

    // the mask is a picture of the two states together: a nearer state may not cut the one behind it
    assert.equal(material.depthTest, false)
    assert.equal(material.depthWrite, false)
    assert.equal(material.blending, AdditiveBlending)
    assert.equal(material.transparent, true)
  })
})

void describe('createEntityOutline', () => {
  void it('skips the mask without a state to draw', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)

    outline.render(cameraOf())

    // the mask of nothing is not drawn, and neither is the quad over it: there is no line to put on the picture
    assert.equal(calls.targets.length, 0)
    assert.equal(calls.scenes.length, 0)
  })

  void it('holds the two states of the mask alone, without the level as an occluder', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const first = instanceOf(4)
    const second = instanceOf(5)
    const models = new Group()

    models.add(first, second)

    outline.set({ models, selected: [4], hover: 5 })
    outline.render(cameraOf())

    const groups = maskGroupsOf(calls)

    // the hover and the focus: nothing else is in the mask, so a line goes around the model behind anything
    assert.equal(groups.length, 3)
    assert.equal(groups[0]?.children.length, 1)
    assert.equal(groups[1]?.children.length, 1)
    assert.equal(groups[2]?.children.length, 0)

    const [hoverClone] = groups[0]?.children ?? []

    assert.ok(hoverClone instanceof Mesh)
    assert.ok(hoverClone.material instanceof ShaderMaterial)
    assert.equal(hoverClone.material.depthTest, false)
  })

  void it('outlines every selected entity', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const models = new Group()

    models.add(instanceOf(4), instanceOf(5), instanceOf(6))

    outline.set({ models, selected: [4, 6], hover: undefined })
    outline.render(cameraOf())

    const groups = maskGroupsOf(calls)

    // the hover is empty, and the focus holds the clones of both selected models
    assert.equal(groups.length, 3)
    assert.equal(groups[0]?.children.length, 0)
    assert.equal(groups[1]?.children.length, 2)
    assert.equal(groups[2]?.children.length, 0)
  })

  void it('draws the mask again when a model moves, even when the states are the same', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const camera = cameraOf()
    const models = new Group()
    const model = instanceOf(4)

    models.add(model)

    outline.set({ models, selected: [4], hover: undefined })
    outline.render(camera)

    const drawn = calls.scenes.length

    // a still model draws the quad over the mask alone: the mask itself did not change
    outline.render(camera)

    assert.equal(calls.scenes.length, drawn + 1)

    model.position.x = 10
    model.updateMatrixWorld(true)

    // a moved model is a new mask, even when the states did not ask for it
    outline.render(camera)

    assert.equal(calls.scenes.length, drawn + 3)
  })

  void it('draws the hover of a state that is both picked and under the crosshair as the selection', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const models = new Group()

    models.add(instanceOf(4))

    outline.set({ models, selected: [4], hover: 4 })
    outline.render(cameraOf())

    const groups = maskGroupsOf(calls)

    // the selection is the one the author sees: the hover line of the same thing would only repeat it
    assert.equal(groups.length, 3)
    assert.equal(groups[0]?.children.length, 0)
    assert.equal(groups[1]?.children.length, 1)
    assert.equal(groups[2]?.children.length, 0)
  })

  void it('draws the selected member of a group in the group state', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const models = new Group()

    models.add(instanceOf(4), instanceOf(5))

    outline.set({ models, selected: [4, 5], selectedGroup: [4], hover: undefined })
    outline.render(cameraOf())

    const groups = maskGroupsOf(calls)

    // the free entity keeps the yellow focus, the member of the group goes to the red one
    assert.equal(groups[1]?.children.length, 1)
    assert.equal(groups[2]?.children.length, 1)
  })

  void it('draws the group under the crosshair around every member', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const models = new Group()

    models.add(instanceOf(4), instanceOf(5))

    outline.set({ models, selected: [], hover: undefined, hoverGroup: [4, 5] })
    outline.render(cameraOf())

    const groups = maskGroupsOf(calls)

    assert.equal(groups[0]?.children.length, 2)
    assert.equal(groups[1]?.children.length, 0)
    assert.equal(groups[2]?.children.length, 0)
  })

  void it('draws the group hover even around a selected member', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const models = new Group()

    models.add(instanceOf(4))

    outline.set({ models, selected: [4], selectedGroup: [4], hover: undefined, hoverGroup: [4] })
    outline.render(cameraOf())

    const groups = maskGroupsOf(calls)

    assert.equal(groups[0]?.children.length, 1)
    assert.equal(groups[2]?.children.length, 1)
  })

  void it('draws the selected and hovered members of a hidden group', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const models = new Group()
    const hidden = instanceOf(4)

    hidden.visible = false
    models.add(hidden)

    outline.set({ models, selected: [4], selectedGroup: [4], hover: undefined, hoverGroup: [4] })
    outline.render(cameraOf())

    const groups = maskGroupsOf(calls)

    assert.equal(groups[0]?.children.length, 1)
    assert.equal(groups[2]?.children.length, 1)
  })

  void it('draws the player in the focus and in the hover', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const player = new Group()

    player.add(new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial()))

    outline.set({
      models: new Group(),
      selected: [],
      hover: undefined,
      player: { group: player, selected: true, hover: false },
    })
    outline.render(cameraOf())

    const selected = maskGroupsOf(calls)

    assert.equal(selected[1]?.children.length, 1)
    assert.equal(selected[2]?.children.length, 0)

    outline.set({
      models: new Group(),
      selected: [],
      hover: undefined,
      player: { group: player, selected: false, hover: true },
    })
    outline.render(cameraOf())

    const hovered = maskGroupsOf(calls)

    assert.equal(hovered[0]?.children.length, 1)
  })

  void it('draws the line of the hover over the line of the selection', () => {
    // the two lines meet where the entities do: the priority of the colors is a rule of the shader, and the shader is
    // the string of the pass (2026-12-01, the owner: the white of the crosshair wins)
    assert.ok(ENTITY_OUTLINE_FRAGMENT_SHADER.includes('mix(selectedColor, hover, step(0.5, hoverLine))'))
    assert.ok(ENTITY_OUTLINE_FRAGMENT_SHADER.includes('mix(focus, groupFocus, step(0.5, groupLine))'))
  })

  void it('draws a model the data directory had nothing for as no clone', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)

    outline.set({ models: new Group(), selected: [4], hover: undefined })
    outline.render(cameraOf())

    // the mask is not drawn at all: no state has a model
    assert.equal(calls.targets.length, 0)
  })

  void it('frees the mask and the contour of the outline', () => {
    const { renderer, calls } = rendererOf()
    const outline = createEntityOutline(renderer)
    const models = new Group()

    models.add(instanceOf(4))

    outline.set({ models, selected: [4], hover: undefined })
    outline.render(cameraOf())

    const target = calls.targets[0]
    let freed = 0

    target?.addEventListener('dispose', () => {
      freed = freed + 1
    })

    outline.dispose()

    assert.equal(freed, 1)
  })
})
