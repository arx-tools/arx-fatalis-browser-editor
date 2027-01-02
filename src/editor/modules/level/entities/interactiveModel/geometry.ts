import { ArxFaceType, type ArxFace, type ArxFTL } from 'arx-convert/types'
import { Box3, BufferGeometry, Float32BufferAttribute, type Vector3 } from 'three'
import { arxVector3toVector3 } from '../../../../../generator/meshes.ts'
import { blendModeOf, blendTransOf, type PolygonBlendMode } from '../../../../../generator/polygons.ts'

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
 * Tells whether a face of a model has a texture the editor can draw it with.
 *
 * @remarks
 * The entities of the game are drawn by the animation renderer (`DrawEERIEInter_Render` in `AnimationRender.cpp`), and
 * it skips a face only when it has no texture (`texid < 0`) or its container is missing: the **flags** of the face (its
 * `faceType`) do not take the texture away. The `Draw3DObject` of `Mesh.cpp` has a `facetype == 0` rule, but that draws
 * the effects of the spells, not the entities (2026-11-30, the owner: the trash bag of a custom level has every face 0
 * with the `garbage_bag` texture, and the editor drew the placeholder on all of them).
 *
 * The data of the game carries faces with no texture at all (`textureIdx -1`): 171 of the 239 faces of the guard helm,
 * and 3 of the 1344 of a goblin (measured 2026-11-28 over the 803 FTLs of the game, 55 of them have a face like this).
 *
 * @param ftl The model the face belongs to.
 * @param face The face to read.
 *
 * @returns True when the face draws with the material of a texture container of the model.
 */
export function isTexturedFace(ftl: Pick<ArxFTL, 'textureContainers'>, face: ArxFace): boolean {
  return face.textureIdx >= 0 && face.textureIdx < ftl.textureContainers.length
}

/**
 * Tells whether the game draws a face from both sides.
 *
 * @remarks
 * The entity renderer culls a face that has no `DoubleSided` bit (`CullFace` in `AnimationRender.cpp`); the flag is the
 * second bit of the face type, the same the game calls `POLY_DOUBLESIDED`. The format also carries the flag in faces
 * with other bits (a face type of `3` is the text face and the double-sided one together).
 *
 * @param face The face to read.
 *
 * @returns True when the game draws the face from both sides.
 */
function isDoubleSidedFaceOf(face: Pick<ArxFace, 'faceType'>): boolean {
  return (face.faceType & ArxFaceType.DoubleSided) !== 0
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
  /**
   * Whether the game draws the faces of the slot from both sides.
   */
  readonly doubleSided: boolean
}

/**
 * The key a slot of a model is told apart with.
 *
 * @param slot The texture, the blend mode, the brightness and the side the faces of the slot draw with.
 *
 * @returns The key, like `1|subtractive|1.95|single`.
 */
export function slotKeyOf(slot: ModelMaterialSlot): string {
  let side = 'single'

  if (slot.doubleSided) {
    side = 'double'
  }

  return `${slot.textureIdx}|${slot.blend}|${slot.trans.toFixed(2)}|${side}`
}

/**
 * Reads the slot of a face: what its material is made of.
 *
 * @remarks
 * The game sorts the faces of a model into batches by their blend mode and their brightness (`GetNewVertexList` in
 * `AnimationRender.cpp`): a **blood decal** is a `POLY_TRANS` face with a negative `transval`, which the engine puts into
 * the **subtractive** batch, so it takes its color away from the wall it lies on instead of drawing its own (the texture
 * of a decal says what it takes away). The face type of an FTL is the flag set of the engine (`PolyType`), so the rule of
 * the level's faces (`blendModeOf`, `blendTransOf`) reads the same numbers here (2026-11-28, the owner). The side is a
 * slot of its own, because the game culls a face without the `DoubleSided` bit (`CullFace` in the renderer).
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
    doubleSided: isDoubleSidedFaceOf(face),
  }
}

/**
 * Reads the slots of a model, in the order its materials are built: one for every texture, blend mode and side it uses.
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
  const normals: number[] = []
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
    const cornerNormals: Vector3[] = []

    for (const index of face.vertexIdx) {
      const vertex = ftl.vertices[index]

      if (vertex === undefined) {
        corners.length = 0
        break
      }

      corners.push(arxVector3toVector3(vertex.vector))
      cornerNormals.push(arxVector3toVector3(vertex.norm))
    }

    if (corners.length !== 3) {
      continue
    }

    for (const corner of corners) {
      positions.push(corner.x, corner.y, corner.z)
    }

    for (const normal of cornerNormals) {
      normals.push(normal.x, normal.y, normal.z)
    }

    for (let corner = 0; corner < 3; corner++) {
      uvs.push(face.u[corner], face.v[corner])
    }

    const slot = slotOfFace(ftl, face)

    materialIndices.push(slots.get(slotKeyOf(slot)) ?? 0)
  }

  const geometry = new BufferGeometry()

  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))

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
export function boundsOfSelection(ftl: ArxFTL, selected: readonly number[]): Box3 {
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
