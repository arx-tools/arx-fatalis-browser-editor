import { openArchive, type Archive } from './archive.ts'

/**
 * The files of an archive, read by a path or a name.
 *
 * @remarks
 * A custom level comes in an archive (a ZIP, or a RAR, 7z or TAR read by libarchive): the paths inside it are not the
 * paths of the data directory, so the exact path is tried first, then the suffix of it (a level may keep the game's
 * tree under a folder of its own), and last the name of the file (a flat archive, or a file the tool renamed). The match
 * is case-insensitive, the way the data directory of the game is on Windows.
 */
export type ZipFiles = Pick<Archive, 'read' | 'readByPath'>

/**
 * Opens an archive, and gives a reader of its files.
 *
 * @remarks
 * The archive is read once and its index is kept by the bytes it came from: the models of a level ask for their FTL and
 * every texture container of them, so a reader that opened the archive for each of them would parse it a hundred times.
 *
 * @param data The bytes of the archive.
 *
 * @returns The reader of the files of the archive.
 */
export async function zipFilesOf(data: ArrayBuffer): Promise<ZipFiles> {
  return await openArchive(data)
}
