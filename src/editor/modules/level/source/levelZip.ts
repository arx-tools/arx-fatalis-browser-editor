import { shallowRef } from 'vue'

/**
 * The bytes of the zip the level on the screen came from, or `undefined` when it is one of the game's own.
 *
 * @remarks
 * The zip of a custom level carries the models the level uses as well as its textures and its sounds: the editor reads
 * the files of the level from it, and the assets of the level (the models of the entities, the textures they draw with)
 * are read from it too, before the data directory of the game. The bytes are kept here because the load of a level puts
 * them aside: the entity models arrive after the level, from the view, and a repaint reads them again (2026-11-30, the
 * owner: a custom FTL of a zip stayed a missing model).
 *
 * The value is written by the paint of a level ({@link ../edit/levelTextures.ts} `paintLevel`): a level of the game
 * clears it, a zip sets it.
 */
export const levelZipData = shallowRef<ArrayBuffer | undefined>(undefined)
