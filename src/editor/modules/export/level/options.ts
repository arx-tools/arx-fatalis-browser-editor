import type { LevelManifest, ManifestAuthor, ManifestProject } from '../../../../generator/manifest.ts'
import type { EditorGroup } from '../../editorFiles.ts'
import type { HistorySnapshot } from '../../history/mapHistory.ts'
import type { RoomsSourceMode } from '../../level/source/editorSettings.ts'
import type { StoredPose } from '../../level/source/maps/mapPoses.ts'
import type { ExportTexture } from '../exportTextures.ts'

/**
 * Which light layers the export writes.
 *
 * @remarks
 * The switches of the light layer are the author's: a layer that is off is not in the level, so its lights are not in the
 * file, and the palette of a level without its static light is black. The defaults are both on: a level exported from a
 * fresh editor keeps every light.
 */
export type ExportLights = {
  /**
   * Whether the baked (static) light of the level goes into the file.
   */
  readonly staticLights?: boolean
  /**
   * Whether the semi-dynamic lights of the level go into the file.
   */
  readonly dynamicLights?: boolean
}

/**
 * Reads the bytes of the texture a copy of the split is made of.
 *
 * @remarks
 * The extension is the one of the **file** the bytes came from (`[stone]_wall1.bmp` may be a `.jpg` on the disk), and
 * the archive writes the copy with it: the game looks a texture up by its stem and tries the image extensions, so the
 * name the FTS carries and the file of the archive may differ in the extension, and the file is the one that decides.
 *
 * @param from The name of the texture the copy is made of, as the level has it.
 *
 * @returns The bytes and the extension of the file, or `undefined` when no source of the editor has it.
 */
export type TextureCopyReader = (
  from: string,
) => Promise<{ readonly bytes: ArrayBuffer; readonly extension: string } | undefined>

/**
 * The minimap the export writes beside the level.
 *
 * @remarks
 * The export either writes the bytes the caller read, or generates the map from the exported mesh. A generated map
 * starts at the bounds of the exported mesh; `blank` writes the black bitmap that hides the minimap, with the size of
 * the generated map.
 */
export type ExportMinimap =
  | {
      /**
       * The bytes of `map.bmp`: the selected map when the minimap is on, or an empty black bitmap when it is off.
       */
      readonly bytes: ArrayBuffer
    }
  | {
      /**
       * Build the map from the exported mesh.
       */
      readonly generated: true
      /**
       * Write a black bitmap of the generated map's size instead of the map.
       */
      readonly blank?: boolean
    }

export type ExportOptions = ExportLights & {
  /**
   * The index the level gets: the paths inside the archive, and the header of the description.
   *
   * @remarks
   * A level is `levelN` in the data directory, and the game reads the number from the files; the editor opens a level
   * with its own index (`map.dlf.header.levelIdx`), and a mod that replaces another level is written with the number the
   * user gives. Without it the loaded index stays.
   */
  readonly levelIndex?: number
  /**
   * The minimap the export writes.
   *
   * @remarks
   * The archive writes it to the map of the **real** level (`graph/levels/level<real>/map.bmp`), because that is the
   * file the game loads; a sublevel such as level 8 uses the map of level 0. Without this option the export leaves the
   * minimap of the game untouched.
   */
  readonly minimap?: ExportMinimap
  /**
   * A full `mini_offsets.ini` the export writes beside the minimap.
   *
   * @remarks
   * A generated map starts at the bounds of the exported mesh, so its natural offset is zero. When the game would use a
   * different offset for the exported level, the export writes the whole 29 line file with that level set to zero,
   * keeping the lines of the other levels. The levels the engine fixes cannot be moved this way.
   */
  readonly minimapOffsets?: ArrayBuffer
  /**
   * The seed the manifest of the archive carries, the way the url carries it.
   */
  readonly seed?: string
  /**
   * The manifest of the zip the level was opened from, when it was opened from one.
   *
   * @remarks
   * The generator issues the base of a manifest, and the editor writes its own block over it: a level that came out of a
   * zip keeps the name, the version, the description, the author and the url the archive said, so a mod stays the same
   * mod through an editor round.
   */
  readonly manifest?: LevelManifest
  /**
   * The bytes of the archive the level was opened from, when it came from one.
   *
   * @remarks
   * The archive of a mod carries more than the three files of its level: custom models, scripts, sounds, localisation
   * and interface files. The export keeps every file of the source archive the editor does not write itself, so an
   * imported level goes back out as complete as it came in (TODO 510). The manifest and the `editor/` folder are never
   * kept: the export writes its own.
   */
  readonly sourceArchive?: ArrayBuffer
  /**
   * The paths of the three files of the level the source archive was opened as.
   *
   * @remarks
   * The export writes the level under the index of the dialog, so the old copies of its three files must not be kept
   * beside the result. The paths come from `sourceLevelPathsOf` of the source archive.
   */
  readonly sourceLevelPaths?: readonly string[]
  /**
   * The pose of the camera on the level when the archive is written.
   *
   * @remarks
   * It is the view of the editor, not the spawn of the player: the spawn is the level's own, and a later round may let it
   * be set on the map. The archive carries the pose so the same level opens on the same view on another machine; it goes
   * into the settings of the editor, not into the manifest.
   */
  readonly camera?: StoredPose
  /**
   * The moment the archive is written, as an ISO timestamp, for the block of the editor.
   *
   * @remarks
   * The tests pass a fixed moment, so the bytes of an archive are the same on every run.
   */
  readonly exportedAt?: string
  /**
   * Whether the archive centers the map in the game's world.
   *
   * @remarks
   * The game places the arrow of the player on its map from the lowest corner of the level on the X axis and the highest
   * one on the Z (`MiniMap.cpp`, `computePlayerPos`), so a level of a few hundred units stands in the corner of the map
   * sheet whatever its origin is. This option adds the two small quads that put the level in the middle, at the last
   * minute: the level of the editor stays the way the author left it, and the archive carries the corners a level of the
   * game has (2026-11-27, the owner). Off by default, and not for the levels of the game.
   */
  readonly centerMap?: boolean
  /**
   * The author of the level, as the dialog read it.
   *
   * @remarks
   * An empty field of the dialog says nothing: the author of the zip the level came from is kept then, so a mod that is
   * exported again does not lose the one who made it.
   */
  readonly author?: ManifestAuthor
  /**
   * The page of the level, as the dialog read it.
   *
   * @remarks
   * The empty field keeps the project of the zip the level came from, the same way the author does.
   */
  readonly project?: ManifestProject
  /**
   * The names the author gave the rooms.
   *
   * @remarks
   * They are the editor's state of the level, so they come from the panel and not from the zip: a level that is exported
   * again keeps the names the author typed, and the ones the manifest of the zip had are read into the panel when the
   * level is opened.
   */
  readonly roomNames?: Readonly<Record<string, string>>
  /**
   * The groups of the faces, as the Group Inspector made them.
   *
   * @remarks
   * The archive keeps them in `editor/groups.json`, with the indices of the level the archive writes: opening the zip
   * again finds the groups, and the faces they hold.
   */
  readonly groups?: readonly EditorGroup[]
  /**
   * The steps of the level, when it has some.
   *
   * @remarks
   * The steps are indices of the level the editor loaded (the file the map was built from), so the archive keeps that
   * level too, under `editor/source/`, and the steps in a `history.json` beside the manifest: an editor that opens the
   * archive replays the steps onto the source and gets the result back **with** its undo chain. Without steps the
   * archive is only the result, as it always was.
   */
  readonly history?: HistorySnapshot
  /**
   * The `.rooms` source of the level, written to `editor/source.rooms`.
   *
   * @remarks
   * The archive carries the source of the level whatever the history option says: the source is how the level was
   * authored, and a zip of it can be opened and edited again on another machine (TODO 451, 2026-12-17, the owner).
   */
  readonly roomsSource?: string
  /**
   * How the `.rooms` source of the level stands to the level of its files, when the archive carries one.
   *
   * @remarks
   * The archive records it, so the editor that opens the zip builds the source the same way: the source of a blank
   * level replaces the level, the source of a level of the files adds to it.
   */
  readonly roomsSourceMode?: RoomsSourceMode
  /**
   * The texts of the scripts the author edited, by their path inside the data directory.
   *
   * @remarks
   * The archive writes each edited script at its path, as ISO 8859-15 with the line ends of the game. A script the level
   * does not have yet is created by the export.
   */
  readonly scriptEdits?: ReadonlyMap<string, string>
  /**
   * The textures the archive carries beside the level files.
   *
   * @remarks
   * They are the ones the game does not have (the pictures of the level's zip and the placeholder of the generator), and
   * the dialog reads them with `exportTexturesFor` before it calls this (TODO 324): the drawing and the reading of a
   * build asset belong to the page, the bytes are what the archive writes.
   */
  readonly textures?: readonly ExportTexture[]
  /**
   * The names the level shows with the placeholder of the generator, because no source of the editor has their file.
   *
   * @remarks
   * The dialog reads them with `exportTexturesFor` (the `missing` list), and the level takes the name of
   * `jorge-[stone].jpg` for their containers: the game draws the placeholder instead of an untextured face, and the report
   * of the export names the textures the author has to give (2026-12-09, the owner).
   */
  readonly placeholderNames?: ReadonlySet<string>
  /**
   * Reads the file of a texture the split of the batches copied.
   *
   * @remarks
   * A level that is too big for the game (a batch of a room holds more than 65 535 indices) gets a copy of its texture
   * for the faces that do not fit (TODO 104), and the copy is a file of the archive of its own: the dialog reads the
   * bytes here, where the page can reach the data directory and the assets of the build, and the archive writes them
   * under the name the copy carries. A texture whose bytes can not be read is named in the result, and the faces of its
   * batch will not draw in the game.
   */
  readonly readTextureFile?: TextureCopyReader
}
