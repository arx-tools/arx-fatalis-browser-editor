/**
 * The files the generator brings with it.
 *
 * @remarks
 * A level needs at least one texture, and a level made from nothing has no file of the game to point at: the
 * generator carries its own. The key of the map is the file name the level stores in its texture containers, and the
 * value is the url of the file in the build (a `Vite` import, so the asset is part of the output).
 *
 * The first one is the one the Arx Level Generator gives a new map's floor (`Texture.missingTexture` there): the
 * placeholder that says "a texture belongs here".
 */
/**
 * The own assets of the generator, by the name a level stores.
 *
 * @remarks
 * The url of a file is read with `new URL(..., import.meta.url)`, which `Vite` knows how to follow: the file is part
 * of the build under a hashed name, and the level stores the plain name (`jorge-[stone].jpg`) instead.
 */
export const GENERATOR_ASSETS: Readonly<Record<string, string>> = {
  'jorge-[stone].jpg': new URL('assets/jorge-[stone].jpg', import.meta.url).href,
}

/**
 * The models the generator brings with it, by the path the data directory keeps them at.
 *
 * @remarks
 * The walkable view draws the player of the level from the game's own model, and a level made from nothing has no data
 * directory to read it from: the generator carries the file, so the spawn of a blank level shows the body too (2026-11-26,
 * the owner). The textures of the model are not in the build: the model draws with its flat color, which is
 * the shape of a body and not a hole in the view.
 */
export const GENERATOR_MODELS: Readonly<Record<string, string>> = {
  'graph/obj3d/interactive/npc/human_base/human_base.ftl': new URL('assets/human_base.ftl', import.meta.url).href,
  'editor/obj3d/fog_generator.ftl': new URL('assets/fog_generator.ftl', import.meta.url).href,
}

/**
 * The textures of the model of the player, by the name the containers of the FTL store.
 *
 * @remarks
 * The model draws with its flat color when a texture of it is missing, and a body of one color is not the
 * character: the generator carries the three textures of `human_base.ftl` (the head, the naked body and the gore) next
 * to the model, so a level made from nothing shows the player the way the game does (2026-11-26, the owner). The file
 * names keep the extension of the data directory (the container of the gore and of the body names a `bmp` that the game
 * stores as a `jpg`): the loader reads the file by the name of the container, and the bytes say what they are.
 */
export const GENERATOR_MODEL_TEXTURES: Readonly<Record<string, string>> = {
  'npc_gore.bmp': new URL('assets/npc_gore.jpg', import.meta.url).href,
  'npc_human_base_hero_head.bmp': new URL('assets/npc_human_base_hero_head.bmp', import.meta.url).href,
  'npc_human_hero_naked_body.bmp': new URL('assets/npc_human_hero_naked_body.jpg', import.meta.url).href,
}

/**
 * The texture of the fog generator, by the name the containers of its FTL store.
 *
 * @remarks
 * The model of the fog generator is a debug model of the game's editor, and its texture is outside the texture folder of
 * the data directory: the FTL names `editor/obj3d/node_teo maps/node.bmp`, and the file is a `node.jpg`. The generator
 * carries the texture, so the model is red with its gradient on a level opened without a data directory too (2026-12-01,
 * the owner).
 */
export const GENERATOR_FOG_TEXTURES: Readonly<Record<string, string>> = {
  'editor\\obj3d\\node_teo maps\\node.bmp': new URL('assets/node.jpg', import.meta.url).href,
}

/**
 * The particle textures of the lights, by the file name the data directory keeps them at.
 *
 * @remarks
 * A fire or a smoke light of a level made from nothing has no data directory to read its texture from: the generator
 * carries the game's three particle files, so the fire, the smoke and the flare still show on a blank level (2026-11-30,
 * the owner). The names are the ones the particle reader asks for, the same way {@link GENERATOR_MODEL_TEXTURES} keeps
 * the names of the model containers.
 */
export const GENERATOR_PARTICLE_TEXTURES: Readonly<Record<string, string>> = {
  'fire2.bmp': new URL('assets/fire2.bmp', import.meta.url).href,
  'smoke.bmp': new URL('assets/smoke.bmp', import.meta.url).href,
  'flare.bmp': new URL('assets/flare.bmp', import.meta.url).href,
}

/**
 * The texture a level made from nothing stands on.
 *
 * @remarks
 * It is the one the Arx Level Generator puts under the feet of a new map, so a blank level of the editor and a new
 * map of the generator look the same.
 */
export const BLANK_LEVEL_TEXTURE = 'jorge-[stone].jpg'

/**
 * The icon of a copied entity that has no icon of its own.
 *
 * @remarks
 * It is the question mark icon the vanilla game uses for an item without a picture (82 of the `[icon].bmp` files of
 * the PAKs carry its bytes, for example `Bucket[Icon].bmp`). The engine places an item only when it has the
 * `<model>[icon].bmp` file beside its model (`AddItem` in `Interactive.cpp`, 1.2.1): a copied entity of a source that
 * carries no icon would be dropped from the level. The copy gives every copied entity this one when neither the source
 * nor the data directory has an icon for it.
 */
export const MISSING_ENTITY_ICON = new URL('assets/missing[icon].bmp', import.meta.url).href
