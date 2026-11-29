import type { ArxDLF } from 'arx-convert/types'

/**
 * Rebuilds the description of a level.
 *
 * @remarks
 * The description is the one that was loaded, with the **places** the entity editor wrote in it (they live in the DLF the
 * editor holds, see `ArxMap.setEntityPositions`); only the count of the polygons of the scene it names follows the
 * export (the header carries it).
 *
 * @param dlf The description as it was loaded.
 * @param polygonCount The number of polygons the exported scene has.
 * @param levelIndex The index the level takes, when the user gave one.
 *
 * @returns The description of the file to write.
 */
export function buildExportDlf(dlf: ArxDLF, polygonCount: number, levelIndex?: number): ArxDLF {
  if (levelIndex === undefined) {
    return { ...dlf, header: { ...dlf.header, numberOfPolygonsInFTS: polygonCount } }
  }

  return { ...dlf, header: { ...dlf.header, numberOfPolygonsInFTS: polygonCount, levelIdx: levelIndex } }
}

/**
 * Builds the three packed files of a level, from the map of the screen.
 *
 * @remarks
 * This is the whole point of the export: the files are **generated from the map in the memory** (the polygons of the
 * editor and the scene, the lighting and the description it was opened with), so the loaded bytes of the original
 * level are not needed. The bodies are compressed the way the game's files are (`packLevelFile` / `packWholeFile`).
 *
 * The header of the scene is **not** a fixed size: it carries the unique headers, so where the body starts is read
 * from the file itself (`getHeaderSize`), the same call the loader makes. The description has a fixed header, and the
 * lighting has none: the whole file is compressed.
 *
 * The palette of the lighting is **baked again** from the scene the files hold ({@link freshPaletteOf}): a step that
 * moved faces and did not bake their colors leaves the palette at the light of the old place, and the game would light
 * the copied block with it. The palette of the editor is not touched.
 *
 * @param map The map to write.
 * @param options The values of the dialog, when the caller has them.
 *
 * @returns The three files, ready to be zipped.
 *
 * @throws When the level has no polygon left (`buildExportFts` throws).
 */
