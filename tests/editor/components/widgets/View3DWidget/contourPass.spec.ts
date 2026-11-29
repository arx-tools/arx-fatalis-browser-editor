import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  Color,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Vector2,
  type Camera,
  type Scene,
  type WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'
import {
  CONTOUR_FRAGMENT_SHADER,
  CONTOUR_VERTEX_SHADER,
  createContourPass,
} from '../../../../../src/editor/components/widgets/View3DWidget/contourPass.ts'

/**
 * The calls a fake renderer took.
 */
type RendererCalls = {
  /**
   * The scenes it was asked to draw, in order.
   */
  scenes: Scene[]
  /**
   * The cameras it was asked to draw them through.
   */
  cameras: Camera[]
  /**
   * The render target of each draw: `null` is the canvas.
   */
  targets: Array<WebGLRenderTarget | null>
  /**
   * The value of `autoClear` at the moment of each draw.
   */
  clears: boolean[]
}

/**
 * A renderer that records the calls instead of drawing them.
 */
type FakeRenderer = {
  autoClear: boolean
  getDrawingBufferSize: (target: Vector2) => Vector2
  setRenderTarget: (target: WebGLRenderTarget | null) => void
  render: (scene: Scene, camera: Camera) => void
}

/**
 * Builds a renderer that records the calls instead of drawing them.
 *
 * @param width The width of its canvas.
 * @param height The height of its canvas.
 *
 * @returns The renderer, the calls and the canvas size the test can change.
 */
function rendererOf(
  width: number,
  height: number,
): {
  renderer: WebGLRenderer
  calls: RendererCalls
  canvas: Vector2
} {
  const calls: RendererCalls = { scenes: [], cameras: [], targets: [], clears: [] }
  const canvas = new Vector2(width, height)
  const renderer: FakeRenderer = {
    autoClear: true,
    getDrawingBufferSize: (target: Vector2): Vector2 => {
      return target.copy(canvas)
    },
    setRenderTarget: (target: WebGLRenderTarget | null): void => {
      calls.targets.push(target)
    },
    render: (scene: Scene, camera: Camera): void => {
      calls.scenes.push(scene)
      calls.cameras.push(camera)
      calls.clears.push(renderer.autoClear)
    },
  }

  return { renderer: renderer as unknown as WebGLRenderer, calls, canvas }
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
 * Counts the times a mask was drawn: every draw into a render target starts with `setRenderTarget`.
 *
 * @param calls The calls of the fake renderer.
 *
 * @returns The number of draws into a render target.
 */
function maskDrawsOf(calls: RendererCalls): number {
  let draws = 0

  for (const target of calls.targets) {
    if (target !== null) {
      draws = draws + 1
    }
  }

  return draws
}

/**
 * Reads the contour quad the pass drew over the canvas.
 *
 * @param calls The calls of the fake renderer.
 *
 * @returns The quad, or `undefined` when the pass did not draw it yet.
 */
function drawnQuadOf(calls: RendererCalls): Mesh | undefined {
  const [quad] = calls.scenes.at(-1)?.children ?? []

  if (quad instanceof Mesh) {
    return quad
  }

  return undefined
}

void describe('createContourPass', () => {
  void it('builds a black mask, and the material of the contour over it', () => {
    const { renderer } = rendererOf(800, 400)
    const pass = createContourPass(renderer, CONTOUR_FRAGMENT_SHADER, { highlight: { value: 2 } })
    const { background } = pass.scene
    const texel = pass.material.uniforms.texel?.value as Vector2

    // the mask is white where the outlined thing is: the rest of it is black
    assert.ok(background instanceof Color)
    assert.equal(background.getHex(), 0)

    assert.equal(pass.material.vertexShader, CONTOUR_VERTEX_SHADER)
    assert.equal(pass.material.fragmentShader, CONTOUR_FRAGMENT_SHADER)

    // the mask is a picture over the scene, not a thing in it: the quad neither tests nor writes depth
    assert.equal(pass.material.depthTest, false)
    assert.equal(pass.material.depthWrite, false)
    assert.equal(pass.material.transparent, true)

    assert.deepEqual([texel.x, texel.y], [1, 1])
    // the uniforms of the caller come along, beside the ones the pass keeps
    assert.equal(pass.material.uniforms.highlight?.value, 2)
  })

  void it('draws the mask into its own target, then the contour over the canvas', () => {
    const { renderer, calls } = rendererOf(800, 400)
    const pass = createContourPass(renderer, CONTOUR_FRAGMENT_SHADER)
    const camera = cameraOf()

    pass.render(camera)

    // the mask is drawn into the target and the canvas gets the scene again: two draws, one target
    assert.equal(calls.targets.length, 2)
    assert.equal(calls.targets[1], null)
    assert.equal(pass.material.uniforms.mask?.value, calls.targets[0]?.texture)

    // the mask through the camera of the caller, the quad through its own one
    assert.equal(calls.scenes[0], pass.scene)
    assert.equal(calls.cameras[0], camera)
    assert.ok(calls.cameras[1] instanceof OrthographicCamera)

    const quad = drawnQuadOf(calls)

    assert.ok(quad instanceof Mesh)
    assert.equal(quad.material, pass.material)
    assert.equal(quad.frustumCulled, false)
  })

  void it('follows the size of the canvas, and draws the mask again when it changed', () => {
    const { renderer, calls, canvas } = rendererOf(800, 400)
    const pass = createContourPass(renderer, CONTOUR_FRAGMENT_SHADER)
    const camera = cameraOf()

    pass.render(camera)

    const texel = pass.material.uniforms.texel?.value as Vector2

    assert.deepEqual([texel.x, texel.y], [1 / 800, 1 / 400])
    assert.equal(calls.targets[0]?.width, 800)
    assert.equal(calls.targets[0]?.height, 400)

    // the same canvas is the same mask: a still camera does not draw it again
    pass.render(camera)

    assert.equal(maskDrawsOf(calls), 1)

    // a resized canvas is another picture, so the mask is drawn again at the new size
    canvas.set(1024, 768)
    pass.render(camera)

    const resizedTexel = pass.material.uniforms.texel?.value as Vector2

    assert.equal(maskDrawsOf(calls), 2)
    assert.deepEqual([resizedTexel.x, resizedTexel.y], [1 / 1024, 1 / 768])
  })

  void it('draws the mask again only when the camera sees it from another place', () => {
    const { renderer, calls } = rendererOf(800, 400)
    const pass = createContourPass(renderer, CONTOUR_FRAGMENT_SHADER)
    const camera = cameraOf()

    pass.render(camera)
    pass.render(camera)

    // a standing camera sees the same mask: it is not drawn twice
    assert.equal(maskDrawsOf(calls), 1)

    camera.position.set(10, 0, 0)
    camera.updateMatrixWorld()
    pass.render(camera)

    assert.equal(maskDrawsOf(calls), 2)

    // the new place is the one the mask was drawn from: the next frame is still again
    pass.render(camera)

    assert.equal(maskDrawsOf(calls), 2)
  })

  void it('draws the mask again when the caller marks it dirty', () => {
    const { renderer, calls } = rendererOf(800, 400)
    const pass = createContourPass(renderer, CONTOUR_FRAGMENT_SHADER)
    const camera = cameraOf()

    pass.render(camera)
    pass.render(camera)

    assert.equal(maskDrawsOf(calls), 1)

    // the caller put other things into the scene of the mask
    pass.markDirty()
    pass.render(camera)

    assert.equal(maskDrawsOf(calls), 2)
  })

  void it('draws the contour over the scene, and gives the clearing of the caller back', () => {
    const { renderer, calls } = rendererOf(800, 400)
    const pass = createContourPass(renderer, CONTOUR_FRAGMENT_SHADER)

    pass.render(cameraOf())

    // the second draw is the quad: the scene under it is the level, it has to stay
    assert.equal(calls.clears[1], false)
    assert.equal(renderer.autoClear, true)

    // a caller that draws without clearing gets its setting back too
    renderer.autoClear = false

    pass.render(cameraOf())

    assert.equal(calls.clears.at(-1), false)
    assert.equal(renderer.autoClear, false)
  })

  void it('frees the mask, the quad and its material', () => {
    const { renderer, calls } = rendererOf(800, 400)
    const pass = createContourPass(renderer, CONTOUR_FRAGMENT_SHADER)

    pass.render(cameraOf())

    const target = calls.targets[0]
    const quad = drawnQuadOf(calls)
    const freed = { target: 0, geometry: 0, material: 0 }

    assert.ok(target)
    assert.ok(quad)

    target.addEventListener('dispose', () => {
      freed.target = freed.target + 1
    })
    quad.geometry.addEventListener('dispose', () => {
      freed.geometry = freed.geometry + 1
    })
    pass.material.addEventListener('dispose', () => {
      freed.material = freed.material + 1
    })

    pass.dispose()

    assert.deepEqual(freed, { target: 1, geometry: 1, material: 1 })
  })
})
