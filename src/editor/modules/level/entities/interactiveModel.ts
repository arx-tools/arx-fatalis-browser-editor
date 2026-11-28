import {
  Box3,
  Color,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type Material,
  type Texture,
} from 'three'
import { FTL } from 'arx-convert'
import type { ArxFace, ArxFTL, ArxInteractiveObject, ArxRotation } from 'arx-convert/types'
import { explode } from 'node-pkware/simple'
import { blendModeOf, blendTransOf, type PolygonBlendMode } from '../../../../generator/polygons.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { decodeTextureBitmap } from '../../textures/image.ts'
import { applyBlend, transColorOf } from '../edit/levelTextures/blend.ts'
import { createLevelTexture, loadMissingTexture } from '../edit/levelTextures/load.ts'
import { ALPHA_CUTOUT } from '../edit/levelTextures/paint.ts'
import { readDataFile } from '../source/dataDir.ts'
import { entityKindOf } from './entityRows.ts'

/**
 * The color of a face of a model whose texture the browser can not read.
 */
const MODEL_COLOR = 0x8a_7a_66

/**
 * The axes the game turns an entity around.
 */
const X_AXIS = new Vector3(1, 0, 0)
const Y_AXIS = new Vector3(0, 1, 0)
const Z_AXIS = new Vector3(0, 0, 1)

/**
 * The placeholder the faces of a model without a texture draw with, kept between the loads of the levels.
 *
 * @remarks
 * The texture is the editor's own (`jorge-[stone].jpg`, the file a new map of the generator stands on) and it is shared by
 * every model and by the paint of the level: a model frees its own maps only (see `disposeMaterial`).
 */
let placeholderTexture: Texture | undefined

/**
 * Turns the angles of a DLF entity into radians.
 *
 * @param degrees The angle of the game, in degrees.
 *
 * @returns The angle in radians.
 */
function degreesToRadians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

/**
 * Reads the two paths of an entity in the data directory: the model, and the script that may ask for another one.
 *
 * @remarks
 * The name of a DLF object is a **folder and the model inside it** (`system/marker` → `system/marker/marker.ftl`), except
 * the objects whose file name is not the name of their folder: the game writes those with the `.asl` extension kept
 * (`fix_inter/floor_bag/flour_bag.asl`), and the folder of the model is the parent, with the last part as the file
 * (`fix_inter/floor_bag/flour_bag.ftl`). The script of one instance sits in a folder of its own, named with the four
 * digit identifier (`fix_inter/light_door/light_door_0113/light_door.asl`): a file named with the identifier beside the
 * model is not the shape of the game, and the `USE_MESH` of a door then reads as a missing script (measured: the door of
 * the throne room of level 0 showed its plain model, 2026-11-28).
 *
 * @param entity The interactive object of the DLF.
 *
 * @returns The path of the model and the path of the script, inside the data directory.
 */
export function entityPathsOf(entity: Pick<ArxInteractiveObject, 'identifier' | 'name'>): {
  readonly model: string
  readonly script: string
} {
  const modelName = entityKindOf(entity.name)
  let folder = entity.name

  // the name keeps the `.asl` when the file of the object is not in a folder of its own name (see above)
  if (entity.name.endsWith('.asl')) {
    folder = entity.name.slice(0, entity.name.lastIndexOf('/'))
  }

  return {
    model: `graph/obj3d/interactive/${folder}/${modelName}.ftl`,
    script: `graph/obj3d/interactive/${folder}/${modelName}_${String(entity.identifier).padStart(4, '0')}/${modelName}.asl`,
  }
}

/**
 * Reads the mesh an entity's script asks for, or the one of the entity itself.
 *
 * @remarks
 * An entity's ASL can switch its model in the `ON LOAD` block (`USE_MESH "door_double_throne\\door_double_throne.teo"`),
 * and the scripts of the game use that a lot: the `light_door_0113` of the throne chamber draws the double throne door,
 * not the light door its name says. The path of the script is the one the game uses ({@link entityPathsOf}), and the mesh
 * of the `USE_MESH` is relative to the fixed interactive folder.
 *
 * @param entity The interactive object of the DLF.
 * @param fetchImpl The fetch to read the data directory with.
 *
 * @returns The path of the FTL to load.
 */
export async function modelPathOf(entity: ArxInteractiveObject, fetchImpl: typeof fetch): Promise<string> {
  const paths = entityPathsOf(entity)
  const script = await readDataFile(paths.script, fetchImpl)

  if (script === undefined) {
    return paths.model
  }

  const match = /use_mesh\s+"(?<mesh>[^"]+)"/iu.exec(new TextDecoder().decode(script))
  const requested = match?.groups?.mesh

  if (requested === undefined) {
    return paths.model
  }

  return `graph/obj3d/interactive/fix_inter/${requested.replaceAll('\\', '/').replace(/\.teo$/iu, '')}.ftl`
}

/**
 * Tells whether a face of a model has a texture the editor can draw it with.
 *
 * @remarks
 * The game draws a **flat** face (the face type 0), and a face whose texture container is missing, **without a
 * texture** (`src/graphics/data/Mesh.cpp`: `facetype == 0 || texturecontainer[texid] == NULL`). The data of the game
 * carries such faces: 171 of the 239 faces of the guard helm of the game, and 3 of the 1344 of a goblin (measured
 * 2026-11-28 over the 803 FTLs of the game, 55 of them have a face like this).
 *
 * @param ftl The model the face belongs to.
 * @param face The face to read.
 *
 * @returns True when the face draws with the material of a texture container of the model.
 */
export function isTexturedFace(ftl: Pick<ArxFTL, 'textureContainers'>, face: ArxFace): boolean {
  if (face.faceType === 0) {
    return false
  }

  return face.textureIdx >= 0 && face.textureIdx < ftl.textureContainers.length
}

/**
 * Tells whether a model has a face the editor draws with the placeholder of the generator.
 *
 * @remarks
 * Such a face has no texture of its own (see {@link isTexturedFace}), and the game draws it without one. The editor
 * draws it with the placeholder of the generator (`jorge-[stone].jpg`, the texture a new map of the Arx Level Generator
 * stands on), so the author sees where the model has a face without a texture. The placeholder is the **editor's**: the
 * models are the game's files, so it never goes into the archive of an export (2026-11-28, the owner).
 *
 * @param ftl The model to read.
 *
 * @returns True when a face of the model takes the placeholder.
 */
export function hasPlaceholderFace(ftl: Pick<ArxFTL, 'faces' | 'textureContainers'>): boolean {
  return ftl.faces.some((face) => {
    return !isTexturedFace(ftl, face)
  })
}

/**
 * The index of the material the faces without a texture draw with: the one after the textures of the model.
 *
 * @param ftl The model the face belongs to.
 * @param face The face to read.
 *
 * @returns The index of the texture container of the face, or the index of the placeholder.
 */
function materialIndexOf(ftl: Pick<ArxFTL, 'textureContainers'>, face: ArxFace): number {
  if (!isTexturedFace(ftl, face)) {
    return ftl.textureContainers.length
  }

  return face.textureIdx
}

/**
 * What a face of a model draws with: a texture of the model (or the placeholder), and a blend mode.
 */
export type ModelMaterialSlot = {
  /**
   * The index of the texture container the face draws with, or the index of the placeholder.
   */
  readonly textureIdx: number
  /**
   * How the game blends the face.
   */
  readonly blend: PolygonBlendMode
  /**
   * The brightness the game multiplies the texture with.
   */
  readonly trans: number
}

/**
 * The key a slot of a model is told apart with.
 *
 * @param slot The texture, the blend mode and the brightness the faces of the slot draw with.
 *
 * @returns The key, like `1|subtractive|1.95`.
 */
export function slotKeyOf(slot: ModelMaterialSlot): string {
  return `${String(slot.textureIdx)}|${slot.blend}|${slot.trans.toFixed(2)}`
}

/**
 * Reads the slot of a face: what its material is made of.
 *
 * @remarks
 * The game sorts the faces of a model into batches by their blend mode and their brightness (`GetNewVertexList` in
 * `AnimationRender.cpp`): a **blood decal** is a `POLY_TRANS` face with a negative `transval`, which the engine puts into
 * the **subtractive** batch, so it takes its color away from the wall it lies on instead of drawing its own (the texture
 * of a decal says what it takes away). The face type of an FTL is the flag set of the engine (`PolyType`), so the rule of
 * the level's faces (`blendModeOf`, `blendTransOf`) reads the same numbers here (2026-11-28, the owner).
 *
 * @param ftl The model the face belongs to.
 * @param face The face to read.
 *
 * @returns The texture, the blend mode and the brightness of the face.
 */
function slotOfFace(ftl: Pick<ArxFTL, 'textureContainers'>, face: ArxFace): ModelMaterialSlot {
  // the transval of an FTL face is optional in the format: a face without one is an opaque face
  const polygon = { flags: face.faceType, transval: face.transval ?? 0 }

  return {
    textureIdx: materialIndexOf(ftl, face),
    blend: blendModeOf(polygon),
    // the key of a run of the level holds the brightness in hundredths, and the faces of one slot have to land on the
    // same material
    trans: Math.round(blendTransOf(polygon) * 100) / 100,
  }
}

/**
 * Reads the slots of a model, in the order its materials are built: one for every texture and blend mode it uses.
 *
 * @param ftl The model to read.
 *
 * @returns The slots, without a repetition.
 */
export function modelSlotsOf(ftl: Pick<ArxFTL, 'faces' | 'textureContainers'>): readonly ModelMaterialSlot[] {
  const slots = new Map<string, ModelMaterialSlot>()

  for (const face of ftl.faces) {
    const slot = slotOfFace(ftl, face)
    const key = slotKeyOf(slot)

    if (!slots.has(key)) {
      slots.set(key, slot)
    }
  }

  return slots.values().toArray()
}

/**
 * Builds the material of a slot of a model.
 *
 * @remarks
 * The map is the texture of the container of the slot, the placeholder for the faces the model has no texture for, or no
 * map at all when the data directory has no file: then the material draws the flat color of the model at the brightness
 * of the face. The alpha cut stays on every material (the game cuts the holes of a texture whatever it does with it), and
 * the blend mode is the one of the game (see `applyBlend`).
 *
 * @param slot The texture, the blend mode and the brightness the faces of the slot draw with.
 * @param textures The texture of every container of the model, when the data directory has it.
 * @param placeholder The placeholder the faces without a texture draw with, when there is one.
 *
 * @returns The material that draws the faces of the slot, with the texture, the alpha cut and the blend of its faces.
 */
function materialOfSlot(
  slot: ModelMaterialSlot,
  textures: ReadonlyArray<Texture | undefined>,
  placeholder: Texture | undefined,
): MeshBasicMaterial {
  let map = placeholder

  if (slot.textureIdx < textures.length) {
    map = textures[slot.textureIdx]
  }

  const material = new MeshBasicMaterial({ map: map ?? null, side: DoubleSide })

  // The game cuts the holes of a texture with the alpha it has (`PopOneTriangleList` in `AnimationRender.cpp`), and a
  // BMP's black pixels are the color key of the file (`applyColorKey`): without the cut, the ring handle of the
  // door draws the black panel of its texture atlas instead of the wood behind it.
  material.alphaTest = ALPHA_CUTOUT
  applyBlend(material, slot)

  if (map === undefined) {
    material.color.copy(transColorOf(slot.trans)).multiply(new Color(MODEL_COLOR))
  }

  return material
}

/**
 * Loads the textures of the model, and builds one material for each of them.
 *
 * @remarks
 * The FTL names its textures the way the game reads them (`[wood]_palace_double_door01.bmp`), and the files themselves
 * are in the texture folder of the data directory: the face's own `textureIdx` picks the material, so the panels and
 * the metal of the door keep their own texture. A material is made for a **slot** and not for a container alone (see
 * {@link modelSlotsOf}): the faces of a model with a blend mode (a blood decal, a flame) are drawn in a material of
 * their own, the way the game batches them.
 *
 * @param ftl The model of the entity.
 * @param fetchImpl The fetch to read the data directory with.
 * @param textureUrls The urls of the files the build carries, by the name the containers store.
 *
 * @returns A material for each slot of the model, in the order of {@link modelSlotsOf}.
 */
async function materialsOf(
  ftl: ArxFTL,
  fetchImpl: typeof fetch,
  textureUrls: Readonly<Record<string, string>> = {},
): Promise<MeshBasicMaterial[]> {
  const textures: Array<Texture | undefined> = []

  for (const container of ftl.textureContainers) {
    const fromDataDir = await readDataFile(`graph/obj3d/textures/${container.filename}`, fetchImpl)
    const url = textureUrls[container.filename]
    let bytes: ArrayBuffer | undefined = fromDataDir

    if (bytes === undefined && url !== undefined) {
      const response = await fetchImpl(url)

      if (response.ok) {
        bytes = await response.arrayBuffer()
      }
    }

    let map: Texture | undefined

    if (bytes !== undefined) {
      try {
        map = createLevelTexture(await decodeTextureBitmap(container.filename, bytes))
      } catch {
        // a texture the browser can not read stays the flat color of the model
      }
    }

    textures.push(map)
  }

  // the faces the model has no texture for draw with the placeholder of the generator. The material of the slot is
  // always there, even when the file of the placeholder is not (a build without it): a group whose material index is out
  // of range has no material, and the pick of the entities reads the `side` of that nothing
  let placeholder: Texture | undefined

  if (hasPlaceholderFace(ftl)) {
    try {
      placeholderTexture = await loadMissingTexture()
      placeholder = placeholderTexture
    } catch {
      // the editor draws a flat color instead, the way it does for a texture it can not read
      placeholder = undefined
    }
  }

  return modelSlotsOf(ftl).map((slot) => {
    return materialOfSlot(slot, textures, placeholder)
  })
}

/**
 * The first three bytes of an FTL the game stores uncompressed.
 */
const FTL_MAGIC = 'FTL'

/**
 * Unpacks an FTL the way the game reads it.
 *
 * @remarks
 * The data directory of the game keeps the models as the PAK has them: an uncompressed file starts with `FTL`, and the
 * engine blasts every other stream (`ARX_FTL_Load` in `src/graphics/data/FTL.cpp`). The level files go through the
 * same unpacking (`unpackArxFile`), and a model read raw is not a mesh the parser can take.
 *
 * @param bytes The file as the data directory has it.
 *
 * @returns The bytes of the FTL, ready for the parser.
 */
function unpackedFtlOf(bytes: ArrayBuffer): ArrayBuffer {
  const head = new Uint8Array(bytes, 0, Math.min(FTL_MAGIC.length, bytes.byteLength))
  const plain = head.every((byte, index) => {
    return byte === (FTL_MAGIC.codePointAt(index) ?? 0)
  })

  if (plain) {
    return bytes
  }

  return explode(bytes)
}

/**
 * The faces a view of a model leaves out.
 */
type OmittedFaces = {
  /**
   * The vertices of a selection: a face stays out when any of its corners is one of them.
   *
   * @remarks
   * This is the rule of the game (`IsInSelection` in `src/graphics/data/MeshManipulation.cpp`), and it makes the first
   * person variant of the player.
   */
  readonly vertices?: ReadonlySet<number>
  /**
   * The textures whose faces stay out, by the index of their container.
   */
  readonly textures?: ReadonlySet<number>
}

/**
 * Reads the index of the material of every slot of a model, by the key of the slot.
 *
 * @remarks
 * The materials of a model are built in the order of {@link modelSlotsOf}, and the groups of its geometry point into
 * that list: the two walks have to read the same order, so both key the slots the same way.
 *
 * @param ftl The model to read.
 *
 * @returns The index of the material of every slot.
 */
function slotIndicesOf(ftl: Pick<ArxFTL, 'faces' | 'textureContainers'>): Map<string, number> {
  return new Map(
    modelSlotsOf(ftl).map((slot, index) => {
      return [slotKeyOf(slot), index]
    }),
  )
}

/**
 * Builds the geometry of the faces of an FTL.
 *
 * @remarks
 * A face whose any corner is in `omitted.vertices` stays out: the game hides a whole face when one of its vertices is
 * in the selection (`ARX_INTERACTIVE_Show_Hide_1st` in `src/scene/Interactive.cpp`). A face of a texture in
 * `omitted.textures` stays out as well, which is how the gore of a whole body disappears. A face the model has no
 * texture for goes into the group **after the last texture** (see {@link materialIndexOf}), where the placeholder of the
 * generator is: a face whose vertices the file does not have stays out, so the corners of the triangles and the groups
 * of the textures stay in step.
 *
 * @param ftl The model to read.
 * @param omitted The faces to leave out, or `undefined` for all of them.
 *
 * @returns The geometry of the model, with a group for every run of faces of the same texture.
 */
export function geometryOfModel(
  ftl: Pick<ArxFTL, 'faces' | 'textureContainers' | 'vertices'>,
  omitted?: OmittedFaces,
): BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const materialIndices: number[] = []
  const slots = slotIndicesOf(ftl)
  const textures = omitted?.textures
  const vertices = omitted?.vertices

  for (const face of ftl.faces) {
    const hidden =
      textures?.has(face.textureIdx) === true ||
      face.vertexIdx.some((index) => {
        return vertices?.has(index) === true
      })

    if (hidden) {
      continue
    }

    const corners: Vector3[] = []

    for (const index of face.vertexIdx) {
      const vertex = ftl.vertices[index]

      if (vertex === undefined) {
        corners.length = 0
        break
      }

      corners.push(arxVector3toVector3(vertex.vector))
    }

    if (corners.length !== 3) {
      continue
    }

    for (const corner of corners) {
      positions.push(corner.x, corner.y, corner.z)
    }

    for (let corner = 0; corner < 3; corner++) {
      uvs.push(face.u[corner], face.v[corner])
    }

    const slot = slotOfFace(ftl, face)

    materialIndices.push(slots.get(slotKeyOf(slot)) ?? 0)
  }

  const geometry = new BufferGeometry()

  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()

  let runStart = 0
  let runMaterial = materialIndices[0] ?? 0

  for (let index = 1; index <= materialIndices.length; index++) {
    if (index < materialIndices.length && materialIndices[index] === runMaterial) {
      continue
    }

    geometry.addGroup(runStart * 3, (index - runStart) * 3, runMaterial)
    runStart = index
    runMaterial = materialIndices[index] ?? runMaterial
  }

  return geometry
}

/**
 * The bounds of a selection of an FTL, in the local space of the model.
 *
 * @param ftl The model to read.
 * @param selected The vertices of the selection.
 *
 * @returns The box around the vertices, empty when the selection has none.
 */
function boundsOfSelection(ftl: ArxFTL, selected: readonly number[]): Box3 {
  const bounds = new Box3()

  for (const index of selected) {
    const vertex = ftl.vertices[index]

    if (vertex !== undefined) {
      bounds.expandByPoint(arxVector3toVector3(vertex.vector))
    }
  }

  return bounds
}

/**
 * The textures of a model that carry its gore.
 *
 * @remarks
 * The game finds the gore by the name of the texture: `ARX_INTERACTIVE_HideGore` (`src/scene/Interactive.cpp`) looks
 * for the containers whose name contains `gore`, and hides their faces while the body is whole. The player never shows
 * them, and a level load hides them on every NPC.
 *
 * @param ftl The model to read.
 *
 * @returns The indices of the gore textures, or `undefined` when the model has none.
 */
export function goreTexturesOf(ftl: Pick<ArxFTL, 'textureContainers'>): Set<number> | undefined {
  const indices = new Set<number>()

  for (const [index, container] of ftl.textureContainers.entries()) {
    if (container.filename.toLowerCase().includes('gore')) {
      indices.add(index)
    }
  }

  if (indices.size === 0) {
    return undefined
  }

  return indices
}

/**
 * What a view of a model leaves out.
 */
export type InteractiveModelOptions = {
  /**
   * Leaves the faces of the gore textures out, the way the game draws a whole body.
   *
   * @remarks
   * The player of the game never shows its gore (`ARX_INTERACTIVE_HideGore(entities.player(), 1)` on load), and an NPC
   * of the level shows it only when something opened its body. The editor draws the bodies whole, so the gore stays
   * out; a later body variant would turn it back on, the way `ARX_INTERACTIVE_HideGore(io)` does with no flag.
   */
  readonly hideGore?: boolean
  /**
   * The url of the model, for the case the data directory has no such file.
   *
   * @remarks
   * A level made from nothing has no data directory to read the player's model from, and the generator carries it: the
   * url is where the file of the build is read. A data directory that has the model wins over it, so a level of the game
   * draws the model of its own install.
   */
  readonly modelUrl?: string
  /**
   * The urls of the textures of the model, by the name its containers store.
   *
   * @remarks
   * A level made from nothing has no data directory, and the model of the generator draws with flat colors without its
   * textures: the map says where the build keeps the files, and a data directory that has one wins over it (the way the
   * model itself does).
   */
  readonly textureUrls?: Readonly<Record<string, string>>
}

/**
 * The meshes of an interactive model: the whole one, and the variant the game draws in first person.
 */
export type InteractiveModelViews = {
  /**
   * The mesh of the whole model.
   */
  readonly whole: Mesh
  /**
   * The mesh without the faces of the selection, hidden by default.
   *
   * @remarks
   * The game hides the `1st` selection of the player in first person (`ARX_INTERACTIVE_Show_Hide_1st`), so the model
   * drawn while the camera stands on the spawn has no head and no chest. It is `undefined` when the model has no such
   * selection, or the selection is empty.
   */
  readonly firstPerson: Mesh | undefined
  /**
   * The group that holds the meshes: the caller moves and turns this one.
   */
  readonly group: Group
  /**
   * The bounds of the selection in the local space of the group, or `undefined` when there is no such selection.
   */
  readonly selectionBounds: Box3 | undefined
}

/**
 * Loads the model of an interactive object: its mesh, its textures, and the variant of a first person view.
 *
 * @remarks
 * The FTL is the game's own model file, so the shape is the one the game draws. The faces of the model are grouped by
 * their texture (one material for each), and the model is put in a group at the origin: the caller moves it to the place
 * and the angle of the thing it draws (an entity, or the player of the level).
 *
 * @param modelPath The path of the FTL inside the data directory.
 * @param selectionName The name of the selection the first person variant keeps out.
 * @param fetchImpl The fetch to read the data directory with.
 * @param options What the view leaves out.
 *
 * @returns The meshes and the group of the model, or `undefined` when the data directory has no such file.
 */
export async function loadInteractiveModelViews(
  modelPath: string,
  selectionName: string,
  fetchImpl: typeof fetch = fetch,
  options: InteractiveModelOptions = {},
): Promise<InteractiveModelViews | undefined> {
  let bytes = await readDataFile(modelPath, fetchImpl)

  if (bytes === undefined && options.modelUrl !== undefined) {
    const response = await fetchImpl(options.modelUrl)

    if (!response.ok) {
      return undefined
    }

    bytes = await response.arrayBuffer()
  }

  if (bytes === undefined) {
    return undefined
  }

  const ftl = FTL.load(unpackedFtlOf(bytes))
  const materials = await materialsOf(ftl, fetchImpl, options.textureUrls)
  let gore: Set<number> | undefined

  if (options.hideGore === true) {
    gore = goreTexturesOf(ftl)
  }

  const whole = new Mesh(geometryOfModel(ftl, { textures: gore }), materials)
  const selected = ftl.selections.find((selection) => {
    return selection.name === selectionName
  })?.selected
  const hasSelection = selected !== undefined && selected.length > 0
  let firstPerson: Mesh | undefined
  let selectionBounds: Box3 | undefined

  if (hasSelection) {
    firstPerson = new Mesh(geometryOfModel(ftl, { vertices: new Set(selected), textures: gore }), materials)
    selectionBounds = boundsOfSelection(ftl, selected)
  }

  const group = new Group()

  group.name = 'interactive-model'
  group.add(whole)

  if (firstPerson !== undefined) {
    firstPerson.name = 'interactive-model-first-person'
    firstPerson.visible = false
    group.add(firstPerson)
  }

  return { whole, firstPerson, group, selectionBounds }
}

/**
 * Loads the model of an interactive object: its mesh and its textures.
 *
 * @remarks
 * The FTL is the game's own model file, so the shape is the one the game draws. The faces of the model are grouped by
 * their texture (one material for each), and the model is put in a group at the origin: the caller moves it to the place
 * and the angle of the thing it draws (an entity, or the player of the level).
 *
 * @param modelPath The path of the FTL inside the data directory.
 * @param fetchImpl The fetch to read the data directory with.
 *
 * @returns The group of the model, or `undefined` when the data directory has no such file.
 */
export async function loadInteractiveModel(
  modelPath: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Group | undefined> {
  const views = await loadInteractiveModelViews(modelPath, '', fetchImpl)

  return views?.group
}

/**
 * Turns a model the way the game turns a static entity.
 *
 * @remarks
 * The game does not turn a static entity with `toRotationMatrix`: `RenderInter` (`Interactive.cpp`) sets the yaw to
 * `270 - yaw` first, and then builds the rotation of `toQuaternion`, which is `Rz(-roll) * Rx(pitch) * Ry(yaw)`.
 * The editor's mesh is `M(x, y, z) = (-x, -y, z)`, a half turn around the z axis, and the game's scene goes through
 * the same `M`, so the rotation of the entity is `M * R * M^-1`: the roll keeps its sign, and the pitch and the yaw
 * turn to the other side. The double door of the throne room then stands in the plane of its arch, facing the stairs.
 *
 * @param group The model to turn.
 * @param orientation The orientation of the entity, in degrees.
 */
export function placeByEntityAngles(group: Group, orientation: ArxRotation): void {
  const pitch = degreesToRadians(-orientation.a)
  const yaw = degreesToRadians(orientation.b - 270)
  const roll = degreesToRadians(-orientation.g)

  group.quaternion
    .setFromAxisAngle(Z_AXIS, roll)
    .multiply(new Quaternion().setFromAxisAngle(X_AXIS, pitch))
    .multiply(new Quaternion().setFromAxisAngle(Y_AXIS, yaw))
}

/**
 * Loads the model of one interactive object, and puts it at the place and the angle of the entity.
 *
 * @remarks
 * The path is the one the entity's script asks for or its own name ({@link modelPathOf}), the FTL is the game's own
 * model file, so the shape is the one the game draws. The DLF position is the local space of the level: the scene
 * position of the FTS is the offset the camera adds at load, and the map's own polygons are drawn in this same local
 * space (`ArxMap.finalize` keeps the two together).
 *
 * @param entity The interactive object of the DLF.
 * @param fetchImpl The fetch to read the data directory with.
 *
 * @returns The group of the model, or `undefined` when the data directory has no such model.
 */
export async function loadEntityModelOf(
  entity: ArxInteractiveObject,
  fetchImpl: typeof fetch = fetch,
): Promise<Group | undefined> {
  const modelPath = await modelPathOf(entity, fetchImpl)
  const group = await loadInteractiveModel(modelPath, fetchImpl)

  if (group === undefined) {
    return undefined
  }

  group.position.copy(arxVector3toVector3(entity.position))
  placeByEntityAngles(group, entity.orientation)

  return group
}

/**
 * Disposes a material of the model, and the texture it draws with.
 *
 * @param material The material of a face of the model.
 */
function disposeMaterial(material: Material): void {
  // the placeholder of the generator is the editor's own texture, shared by every model and by the paint of the level:
  // the dispose of a model frees its own maps only
  if (material instanceof MeshBasicMaterial && material.map !== placeholderTexture) {
    material.map?.dispose()
  }

  material.dispose()
}

/**
 * Takes the meshes of a model out of the scene, and frees them.
 *
 * @remarks
 * The models of the entities are a group over the scene, one group per entity and the meshes of the FTL under it: the
 * walk takes every mesh, and frees a geometry or a material only once, because the instances of a model share them.
 *
 * @param group The group {@link loadEntityModelOf} built, or the group of a level's entities.
 */
export function disposeModelGroups(group: Group): void {
  const geometries = new Set<BufferGeometry>()
  const materials = new Set<Material>()

  group.traverse((child) => {
    if (!(child instanceof Mesh)) {
      return
    }

    geometries.add(child.geometry as BufferGeometry)

    const material = child.material as Material | Material[]

    if (Array.isArray(material)) {
      for (const entry of material) {
        materials.add(entry)
      }
    } else {
      materials.add(material)
    }
  })

  for (const geometry of geometries) {
    geometry.dispose()
  }

  for (const material of materials) {
    disposeMaterial(material)
  }

  group.clear()
}
