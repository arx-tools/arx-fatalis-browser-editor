import {
  BackSide,
  BoxGeometry,
  EdgesGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
  type Material,
} from 'three'
import { parseRooms } from '../../../generator/roomsDsl/parse.ts'
import { ROOMS_FACES, type RoomsFace, type RoomsTexture } from '../../../generator/roomsDsl/types.ts'
import { bitmapOf, entryOfName, loadBitmap } from '../textures/textureCatalog.ts'
import { createLevelTexture } from '../level/edit/levelTextures/load.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The index of every face of the cube in the materials of the box geometry: the order of the geometry is right, left,
 * top, bottom, front and back.
 *
 * @remarks
 * The box of the preview is the room seen from the inside, in the coordinates the three of the editor draws with: the
 * floor is below, the ceiling above, the north is the back wall and the south the front one (the normals of the builder
 * of a room, see `faceFramesOf`).
 */
const MATERIAL_INDEX: Readonly<Record<RoomsFace, number>> = {
  west: 0,
  east: 1,
  ceiling: 2,
  floor: 3,
  south: 4,
  north: 5,
}

/**
 * The side of the box of the preview, in pixels.
 */
const PREVIEW_SIZE = 220

/**
 * How much closer to the middle of the box the outline of its edges sits, so the white lines draw over the faces instead
 * of fighting with them for the same pixels.
 */
const OUTLINE_INSET = 0.995

/**
 * The color of the outline of the edges: the white the owner asked for.
 */
const OUTLINE_COLOR = 0xff_ff_ff

/**
 * How fast the cube turns, in radians per second: slow enough to read the faces of the room.
 */
const TURN_SPEED = 0.45

/**
 * The wait before the preview opens, so a pointer that only crosses the icon does not flash a cube.
 */
const PREVIEW_DELAY = 250

/**
 * The color a face the preview has no file of is painted with: the placeholder of the level.
 */
const MISSING_TEXTURE_NAME = 'jorge-[stone].jpg'

/**
 * The box of the preview of a definition, while it is on the screen.
 */
type OpenPreview = {
  readonly panel: HTMLElement
  readonly renderer: WebGLRenderer
  readonly geometry: BoxGeometry
  readonly materials: readonly Material[]
  readonly mesh: Mesh
  /**
   * The white outline of the edges of the box.
   */
  readonly outline: LineSegments
  /**
   * The geometry of the outline, and the material of it, which the box does not own.
   */
  readonly outlineGeometry: EdgesGeometry
  readonly outlineMaterial: LineBasicMaterial
  /**
   * The frame of the loop of the turning, so the hide of the preview stops it.
   */
  frame: number
}

/**
 * The box of the preview of a definition, while it is on the screen.
 */
let preview: OpenPreview | undefined

/**
 * The timeout of the preview, while the pointer stands on an icon.
 */
let timer: ReturnType<typeof setTimeout> | undefined

/**
 * The number of the preview the pointer asked for: a cube that arrives after the pointer left is dropped.
 */
let generation = 0

/**
 * The face of a definition, with the file the face draws with.
 */
type PreviewFace = {
  readonly face: RoomsFace
  readonly texture: RoomsTexture | undefined
}

/**
 * Reads the six faces of a definition of a source.
 *
 * @remarks
 * The parser gives the faces of the definition with the texture of each: a face the source does not name is the default
 * texture of the generator (the jorge), and a face the source writes with `off` is not in the map at all (2026-12-12, the
 * owner: the `off` sides are not drawn, the missing ones are the jorge).
 *
 * @param source The text the definition is read from.
 * @param name The name the `define` line of the source carries.
 *
 * @returns The faces of the definition, in the order of the format, or `undefined` when the source has no such
 * definition (the built-in `default`, a definition the parser dropped).
 */
function facesOfDefinition(source: string, name: string): readonly PreviewFace[] | undefined {
  const definition = parseRooms(source).document.definitions.get(name)

  if (definition === undefined) {
    return undefined
  }

  return ROOMS_FACES.map((face) => {
    return { face, texture: definition.faces.get(face) }
  })
}

/**
 * The bitmap of a texture of a face, or the placeholder when the editor has no file of it.
 *
 * @param texture The texture the face draws with, the way the source names it.
 *
 * @returns The picture of the face, or `undefined` when the editor has neither the texture nor the placeholder.
 */
async function bitmapOfTexture(texture: RoomsTexture | undefined): Promise<ImageBitmap | undefined> {
  const name = texture?.filename ?? MISSING_TEXTURE_NAME
  const entry = entryOfName(name) ?? entryOfName(MISSING_TEXTURE_NAME)

  if (entry === undefined) {
    return undefined
  }

  await loadBitmap(entry)

  return bitmapOf(entry).value
}

/**
 * Builds the materials of the six sides of the cube.
 *
 * @param faces The faces of the definition.
 *
 * @returns The materials of the geometry, in the order of its sides, and the textures they hold.
 */
async function materialsOfFacesOf(faces: readonly PreviewFace[]): Promise<Material[]> {
  const materials: Material[] = []

  for (const face of ROOMS_FACES) {
    const known = faces.find((candidate) => {
      return candidate.face === face
    })
    const index = MATERIAL_INDEX[face]

    // the face is `off`: the source leaves it out of the level, and the cube does not draw it either
    if (known?.texture === undefined) {
      materials[index] = new MeshBasicMaterial({ visible: false })

      continue
    }

    const bitmap = await bitmapOfTexture(known.texture)

    if (bitmap === undefined) {
      materials[index] = new MeshBasicMaterial({ color: 0x40_40_40, side: BackSide })

      continue
    }

    const texture = createLevelTexture(bitmap)

    texture.colorSpace = SRGBColorSpace
    materials[index] = new MeshBasicMaterial({ map: texture, side: BackSide })
  }

  return materials
}

/**
 * Frees the materials of a cube, and the textures they hold.
 *
 * @param materials The materials of the six sides.
 */
function disposeMaterials(materials: readonly Material[]): void {
  for (const material of materials) {
    if (material instanceof MeshBasicMaterial && material.map !== null) {
      material.map.dispose()
    }

    material.dispose()
  }
}

/**
 * Builds the canvas of the turning room.
 *
 * @param materials The materials of the six sides.
 *
 * @returns The canvas, with the loop of its turning, and the number of the edges of the outline.
 */
function buildCanvas(materials: readonly Material[]): {
  readonly canvas: HTMLCanvasElement
  readonly preview: OpenPreview
  readonly edgeCount: number
} {
  const canvas = document.createElement('canvas')
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const scene = new Scene()
  const camera = new PerspectiveCamera(78, 1, 0.1, 20)
  const geometry = new BoxGeometry(2, 2, 2)
  const mesh = new Mesh(geometry, [...materials])
  const outlineGeometry = new EdgesGeometry(geometry)
  const outlineMaterial = new LineBasicMaterial({
    color: OUTLINE_COLOR,
    transparent: true,
    opacity: 0.9,
    depthTest: true,
  })
  const outline = new LineSegments(outlineGeometry, outlineMaterial)

  // the lines sit a hair inside the faces: from the inside of the box they are the nearer ones, so they draw over the
  // texture of the sides without fighting with them
  outline.scale.setScalar(OUTLINE_INSET)
  outline.renderOrder = 1
  mesh.add(outline)

  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio, 2))
  renderer.setSize(PREVIEW_SIZE, PREVIEW_SIZE, false)
  camera.aspect = 1
  camera.position.set(0, 0, 0)
  scene.add(mesh)

  const state: OpenPreview = {
    panel: document.createElement('div'),
    renderer,
    geometry,
    materials,
    mesh,
    outline,
    outlineGeometry,
    outlineMaterial,
    frame: 0,
  }

  let previous = performance.now()

  function turn(now: number): void {
    const seconds = Math.min((now - previous) / 1000, 0.1)
    const step = TURN_SPEED * seconds

    previous = now
    mesh.rotation.y = mesh.rotation.y + step
    mesh.rotation.x = 0.12
    renderer.render(scene, camera)
    state.frame = requestAnimationFrame(turn)
  }

  state.frame = requestAnimationFrame(turn)

  return { canvas, preview: state, edgeCount: outlineGeometry.getAttribute('position').count / 2 }
}

/**
 * Takes the preview of a definition off the screen, and frees the renderer of it.
 */
export function hideDefinitionPreview(): void {
  generation = generation + 1

  if (timer !== undefined) {
    clearTimeout(timer)
    timer = undefined
  }

  const open = preview

  preview = undefined

  if (open === undefined) {
    return
  }

  cancelAnimationFrame(open.frame)
  open.geometry.dispose()
  open.outlineGeometry.dispose()
  open.outlineMaterial.dispose()
  disposeMaterials(open.materials)
  open.renderer.dispose()
  open.renderer.forceContextLoss()
  open.panel.remove()
}

/**
 * The words a reader of the preview hears: the name of the definition and the texture of every face.
 *
 * @param name The name of the definition.
 * @param faces The faces of the definition.
 *
 * @returns The caption of the preview.
 */
function captionOf(name: string, faces: readonly PreviewFace[]): string {
  const parts = faces.map((face) => {
    const texture = face.texture?.filename ?? 'off'

    return `${face.face}: ${texture}`
  })

  return tr('ui.modules.roomsDsl.definitionPreview.theRoomOfTheDefinitionP0WithTheFacesP1', {
    p0: name,
    p1: parts.join(', '),
  })
}

/**
 * Draws the box of the preview of a definition, once its faces are read.
 *
 * @param name The name of the definition.
 * @param faces The faces of the definition.
 * @param anchor The box of the icon the pointer stands on.
 * @param asked The number of the preview that asked for the cube.
 */
async function openPreviewOf(
  name: string,
  faces: readonly PreviewFace[],
  anchor: DOMRect,
  asked: number,
): Promise<void> {
  const materials = await materialsOfFacesOf(faces)

  if (asked !== generation) {
    disposeMaterials(materials)

    return
  }

  const { canvas, preview: open, edgeCount } = buildCanvas(materials)
  const { panel } = open
  const label = document.createElement('span')

  panel.className = 'rooms-define-preview'
  panel.setAttribute('role', 'img')
  panel.setAttribute('aria-label', captionOf(name, faces))
  // the outline of the edges: the white lines along the corners of the room (2026-12-12, the owner)
  panel.dataset.edges = edgeCount.toString()
  panel.dataset.faces = faces
    .filter((face) => {
      return face.texture !== undefined
    })
    .length.toString()
  panel.dataset.textures = faces
    .map((face) => {
      return `${face.face}=${face.texture?.filename ?? 'off'}`
    })
    .join(';')
  ;(panel as HTMLElement & { __arxPreviewTurn?: () => number }).__arxPreviewTurn = (): number => {
    return open.mesh.rotation.y
  }

  label.className = 'name'
  label.textContent = name
  panel.append(canvas, label)
  document.body.append(panel)

  const box = panel.getBoundingClientRect()
  const left = Math.max(8, Math.min(anchor.left, globalThis.innerWidth - box.width - 8))
  let top = anchor.bottom + 6

  if (!(anchor.bottom + box.height + 8 <= globalThis.innerHeight)) {
    top = Math.max(8, anchor.top - box.height - 6)
  }

  panel.style.left = `${left}px`
  panel.style.top = `${top}px`
  preview = open
}

/**
 * Shows the turning room of a definition beside the icon the pointer stands on.
 *
 * @remarks
 * The preview draws the box of the definition from the inside, with the texture of every face of it: the `off` faces are
 * not drawn and the ones the source does not name are the jorge of the generator. The cube turns slowly, so the author
 * reads all the sides of the room (2026-12-12, the owner, 444).
 *
 * @param source The text of the source.
 * @param name The name the panel shows under the cube.
 * @param anchor The box of the icon.
 */
export function showDefinitionPreviewOf(source: string, name: string, anchor: DOMRect): void {
  hideDefinitionPreview()

  const faces = facesOfDefinition(source, name)

  if (faces === undefined) {
    return
  }

  const asked = generation

  timer = setTimeout(() => {
    timer = undefined
    void openPreviewOf(name, faces, anchor, asked)
  }, PREVIEW_DELAY)
}
