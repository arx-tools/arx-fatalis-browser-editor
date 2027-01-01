/**
 * The record types of the mesh, paste, CSG and texture steps.
 */

import type { ArxColor, ArxInteractiveObject, ArxLight, ArxPolygon } from 'arx-convert/types'
import type { CsgOperation } from '../../../../../generator/csg/csg.ts'

/**
 * The step that replaces two closed volumes of the level with the result of a CSG operation.
 *
 * @remarks
 * The step takes the source faces out and appends the result at the end of the level, the way a paste or an import
 * does. The polygons and colors of the result travel in the record, because they are new: the CSG library builds
 * them when the step is made, and no index of the level names them before they are appended. The operation is kept for
 * the caption of the step, and the source faces are the ones the step removes.
 */
export type CsgFacesRecord = {
  readonly version: number
  readonly kind: 'csgFaces'
  /**
   * The operation that made the result.
   */
  readonly operation: CsgOperation
  /**
   * The faces of the two volumes that the step takes out, by their index in the level.
   */
  readonly faces: readonly number[]
  /**
   * The faces the operation appends to the end of the level.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The colors of the corners of the new faces, three or four per face.
   */
  readonly colors: readonly ArxColor[]
}

/**
 * A large model face that a paste carries with its baked faces.
 *
 * @remarks
 * A copy of a whole model face keeps the large face of its source, so the pasted tiles are counted as one face again in
 * the large face view. `faceIndices` are the positions of the baked faces of this model face in the polygons of the
 * record (and of the clipboard), in the order they were copied.
 */
export type PasteModelFace = {
  /**
   * The model face of the source, in the coordinates of the level it came from.
   */
  readonly polygon: ArxPolygon
  /**
   * The positions of the baked faces of this model face in the polygons of the paste.
   */
  readonly faceIndices: readonly number[]
}

/**
 * The step that pastes the faces of the clipboard into the level.
 */
export type PasteFacesRecord = {
  readonly version: number
  readonly kind: 'pasteFaces'
  /**
   * The faces to put at the end of the level, as the clipboard holds them.
   *
   * @remarks
   * The polygons are in the record, unlike the delete, which writes only the indices: the clipboard may hold faces of
   * another level, and then no index of this level names them. The command copies them again before it puts them in,
   * so a later edit of the pasted faces does not reach the record (or the clipboard).
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The large model faces of the copy, when the copy took whole model faces.
   *
   * @remarks
   * The paste adds them to the model faces of the level and maps the pasted tiles to them, so the large face view, the
   * inspectors and the statistics count the copies as the faces they were copied from. A copy of a part of a model face
   * carries no model face: its tiles are separate faces. The field is optional: a record written before the model faces
   * travelled in it holds no model face.
   */
  readonly modelFaces?: readonly PasteModelFace[]
  /**
   * The colors of the corners, in the order of the polygons: three or four per face.
   *
   * @remarks
   * The pasted faces get their own colors (a block appended to the palette), so a light rebake can move them with the
   * faces. The field is optional: a record written before the colors existed reads its colors from the palette of the
   * level, at the indices the polygons name.
   */
  readonly colors?: readonly ArxColor[]
  /**
   * The lights the paste puts at the end of the LLF, as the clipboard holds them.
   *
   * @remarks
   * The clipboard is one for the whole editor: a copy takes the faces, the lights and the entities of the selection, and
   * a paste puts all of them in, in **one** step, so a `Ctrl+V` is one undo (TODO 372). The field is optional: a record
   * written before the lights travelled in it holds no light.
   */
  readonly lights?: readonly ArxLight[]
  /**
   * The entities the paste puts at the end of the DLF list, in the order of the clipboard.
   */
  readonly entities?: readonly ArxInteractiveObject[]
  /**
   * The texture containers the paste adds to the level.
   *
   * @remarks
   * A cross-level paste maps the textures of the clipboard by name: the ones the level has are used by their own id, and
   * the missing ones are added with a new id. The polygons already name those ids; this list holds the containers to
   * add, so the undo can take them out and the redo can put them back. A same-level paste holds none.
   */
  readonly textures?: readonly TextureReference[]
  /**
   * The files the paste adds to the assets of the level.
   *
   * @remarks
   * A copied entity brings its model, its main and instance scripts and the textures of its model when they are not in
   * the target level (TODO 463). The record holds their bytes in base64, so the undo can take them out and a reload can
   * replay the step with the files again.
   */
  readonly assets?: readonly PasteAsset[]
}

/**
 * A file the paste adds to the assets of the level.
 */
export type PasteAsset = {
  /**
   * The path of the file inside the data directory, in lower case.
   */
  readonly path: string
  /**
   * The bytes of the file, in base64.
   */
  readonly base64: string
}

/**
 * The texture a face draws with after a step of {@link SetTextureRecord}.
 */
export type TextureReference = {
  readonly id: number
  /**
   * The name of the texture, relative to `graph/obj3d/textures`.
   *
   * @remarks
   * The record carries it, so a replay can add the container with the name the step used: an id alone would say nothing
   * about what the face draws with, and the level a step is replayed on may not have it.
   */
  readonly name: string
}

/**
 * The step that paints faces with a texture.
 */
export type SetTextureRecord = {
  readonly version: number
  readonly kind: 'setTexture'
  /**
   * The faces the step paints, by their index in the level, sorted.
   */
  readonly faces: readonly number[]
  /**
   * The container every face had before the step, in the order of {@link SetTextureRecord.faces}.
   */
  readonly from: readonly number[]
  /**
   * The container the faces take.
   */
  readonly to: TextureReference
  /**
   * Whether the step added the container of {@link SetTextureRecord.to} to the level.
   *
   * @remarks
   * The undo takes it out again, so a texture painted on a level that did not have it leaves nothing behind. A step
   * whose container the level already had does not touch the list.
   */
  readonly added: boolean
}

/**
 * The step that puts a mesh of the generator into the level.
 *
 * @remarks
 * An imported mesh is a list of polygons of its own (see `modules/level/import/objPolygons.ts`), and the step holds them
 * the way a paste does: the polygons travel in the record, because nothing of the level names them. The texture is the
 * one container the faces draw with (the missing one of the level, unless the level already has it), and the step adds
 * it when it was not there: the undo takes the container, the colors and the faces away together.
 *
 * The `room` of a face is on the polygon itself: an import makes a room of its own (see `ImportObj.vue`), and the export
 * writes it like any other.
 */
export type ImportMeshRecord = {
  readonly version: number
  readonly kind: 'importMesh'
  /**
   * The faces to put at the end of the level, with their room and their container.
   */
  readonly polygons: readonly ArxPolygon[]
  /**
   * The colors of the corners, in the order of the polygons: three or four per face.
   */
  readonly colors?: readonly ArxColor[]
  /**
   * The container the faces draw with.
   */
  readonly texture: TextureReference
  /**
   * Whether the step adds the container to the level (the level had no container with that name).
   */
  readonly addedTexture: boolean
  /**
   * The containers the materials of the imported file use, when it brought more than one.
   *
   * @remarks
   * The old field of the single container stays for the records written before the MTL import: a record with this list
   * adds every container of it that was not in the level, and takes them away on the undo.
   */
  readonly textures?: readonly ImportMeshTexture[]
}

/**
 * A texture container an import uses.
 */
export type ImportMeshTexture = {
  /**
   * The container the face of the material draws with.
   */
  readonly texture: TextureReference
  /**
   * Whether the step adds the container to the level.
   */
  readonly addedTexture: boolean
}

/**
 * The face and the container it has before a paint, the way a step writes it down.
 */
export type FaceTextureChange = {
  readonly index: number
  /**
   * The id of the container the face draws with now.
   */
  readonly from: number
}
