import {
  Color as ThreeColor,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer,
} from 'three'

/**
 * The vertex shader of every contour: a pair of triangles that covers the canvas, with its texture coordinates.
 */
export const CONTOUR_VERTEX_SHADER = `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

/**
 * The fragment shader of a contour of one color: a line where the mask changes.
 *
 * @remarks
 * The mask is white where the outlined thing is and black where it is not, and the texture of the target is filtered,
 * so the edge of the mask is a band of a few pixels. The difference of the neighbors is high on that band and zero
 * inside and outside it, which is the line: the author sees the outline of the thing, a few pixels of the picture wide.
 */
export const CONTOUR_FRAGMENT_SHADER = `
uniform sampler2D mask;
uniform vec2 texel;
uniform vec3 color;
varying vec2 vUv;

void main() {
  float left = texture2D(mask, vUv - vec2(texel.x, 0.0)).r;
  float right = texture2D(mask, vUv + vec2(texel.x, 0.0)).r;
  float bottom = texture2D(mask, vUv - vec2(0.0, texel.y)).r;
  float top = texture2D(mask, vUv + vec2(0.0, texel.y)).r;
  float edge = abs(left - right) + abs(bottom - top);
  float alpha = smoothstep(0.05, 0.3, edge);

  gl_FragColor = vec4(color, alpha);
}
`

/**
 * A screen-space contour: a mask of what is outlined, and a shader that draws the edge of the mask over the canvas.
 *
 * @remarks
 * The outline of a thing is a screen-space question: the edge of the model is not the edge the author sees (a raised
 * face covers the part of it that runs behind), and a line built from the model shows through what hides it (2026-11-18,
 * the owner: the phantom of a group crossed a fold of the bed). The contour is drawn the way an image is outlined: the
 * thing goes into a mask, and a shader puts a line where the mask changes, so the line is the edge of what the camera
 * sees, from any angle.
 *
 * The mask is a render target of the canvas, and the shader is a quad over the scene. The **caller fills the mask**: it
 * puts its meshes into {@link ContourPass.scene}, white where the line goes, and marks the mask changed when the picture
 * is another one. The pass draws the mask only when it changed or the camera moved, and it covers the scene with the
 * contour on every frame it is asked for.
 */
export type ContourPass = {
  /**
   * The scene of the mask: the caller puts the things it outlines into it, white on black.
   */
  readonly scene: Scene
  /**
   * The material of the quad: the colors and the other uniforms of the contour are the caller's.
   */
  readonly material: ShaderMaterial
  /**
   * Marks the mask as changed: the next render draws it again.
   */
  readonly markDirty: () => void
  /**
   * Draws the mask when it changed, and the contour over the scene of the view.
   */
  readonly render: (camera: Camera) => void
  /**
   * Frees the target, the geometry of the quad and its material.
   */
  readonly dispose: () => void
}

/**
 * Builds a screen-space contour with its own mask.
 *
 * @param renderer The renderer of the view: the size of the mask follows the canvas.
 * @param fragmentShader The shader that draws the line from the mask, see {@link CONTOUR_FRAGMENT_SHADER}.
 * @param uniforms The uniforms of that shader, beside the `mask` and the `texel` the pass keeps.
 *
 * @returns The contour, with an empty mask.
 */
export function createContourPass(
  renderer: WebGLRenderer,
  fragmentShader: string,
  uniforms: Readonly<Record<string, { value: unknown }>> = {},
): ContourPass {
  const target = new WebGLRenderTarget(1, 1, { depthBuffer: true })
  const scene = new Scene()

  // the mask is white on black: the contour shader only reads where the things the caller draws are
  scene.background = new ThreeColor(0x00_00_00)

  const material = new ShaderMaterial({
    uniforms: {
      mask: { value: target.texture },
      texel: { value: new Vector2(1, 1) },
      ...uniforms,
    },
    vertexShader: CONTOUR_VERTEX_SHADER,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  })
  const screen = new Scene()
  const quad = new Mesh(new PlaneGeometry(2, 2), material)

  quad.frustumCulled = false
  screen.add(quad)

  const screenCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  /**
   * Whether the mask holds the picture of what it has to outline.
   */
  let dirty = true
  /**
   * The matrices the mask was drawn through: the world and the projection of the camera.
   *
   * @remarks
   * They are kept in doubles: the elements of a three matrix are plain numbers, and a float copy would round the
   * projection (1.3032253728412058 becomes 1.3032253980636597), so the comparison would never see the same camera
   * twice and the mask would be drawn on every frame of a still camera.
   */
  const maskCamera = new Float64Array(32)
  let maskCameraKnown = false

  /**
   * Follows the size of the canvas: the target and the step of the shader read the same pixels as the scene.
   *
   * @remarks
   * The size is read here and not passed in, so a view does not have to remember the contour when it is resized: the
   * renderer knows the size of the canvas it draws, and the check is a comparison of two numbers.
   */
  function followCanvasSize(): void {
    const size = renderer.getDrawingBufferSize(new Vector2())

    if (target.width === size.x && target.height === size.y) {
      return
    }

    target.setSize(size.x, size.y)
    material.uniforms.texel = { value: new Vector2(1 / size.x, 1 / size.y) }
    // the picture of the mask is the size of the canvas: a new size is a new picture
    dirty = true
  }

  /**
   * Reads the camera the mask was drawn through.
   *
   * @param camera The camera of the frame.
   */
  function rememberMaskCamera(camera: Camera): void {
    maskCamera.set(camera.matrixWorld.elements, 0)
    maskCamera.set(camera.projectionMatrix.elements, 16)
    maskCameraKnown = true
  }

  /**
   * Tells whether the camera of the frame sees the mask from another place than the one it was drawn from.
   *
   * @param camera The camera of the frame.
   *
   * @returns True when the mask has to be drawn again.
   */
  function maskCameraMoved(camera: Camera): boolean {
    if (!maskCameraKnown) {
      return true
    }

    const world = camera.matrixWorld.elements
    const projection = camera.projectionMatrix.elements

    for (let index = 0; index < 16; index = index + 1) {
      if (maskCamera[index] !== world[index] || maskCamera[index + 16] !== projection[index]) {
        return true
      }
    }

    return false
  }

  return {
    scene,
    material,
    markDirty: (): void => {
      dirty = true
    },
    render: (camera: Camera): void => {
      followCanvasSize()

      // the mask is a picture of the outlined things from the camera: it is drawn again only when one of them moved
      // (2026-11-26, the owner: the mask was drawn on every frame of a still camera too)
      if (dirty || maskCameraMoved(camera)) {
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        renderer.setRenderTarget(null)

        dirty = false
        rememberMaskCamera(camera)
      }

      // the contour is painted over the scene that is already on the canvas
      const previousAutoClear = renderer.autoClear

      renderer.autoClear = false
      renderer.render(screen, screenCamera)
      renderer.autoClear = previousAutoClear
    },
    dispose: (): void => {
      target.dispose()
      quad.geometry.dispose()
      material.dispose()
    },
  }
}
