import type { ArxDLF, ArxRotation, ArxVector3 } from 'arx-convert/types'

/**
 * How high the eye of the player is above its feet, in the game's units.
 *
 * @remarks
 * The `player` of the DLF stores the **eye** of the player, not its feet: the engine keeps the collision of the player
 * from `basePosition()` (the position minus `baseHeight()`), and `baseHeight()` is `-170` in the source of Arx
 * Libertatis (Y points down, so the feet are 170 below the eye). The old generator used 180 (a value found by trial and
 * error); the engine's 170 is the one the game puts on the floor (2026-11-25, the owner: the player of the minigame
 * stands on the ground).
 */
export const PLAYER_EYE_HEIGHT = 170

/**
 * The radius of the player's collision cylinder, in the game's units.
 *
 * @remarks
 * The engine's `Player::baseRadius()` is 52. The player collision is a vertical cylinder of this radius and the
 * {@link PLAYER_COLLISION_HEIGHT} below; the collision probe uses both when it checks a face.
 */
export const PLAYER_COLLISION_RADIUS = 52

/**
 * The height of the player's collision cylinder, in the game's units.
 *
 * @remarks
 * The game's Y axis points down, so the cylinder height is negative: it reaches 170 units up from the base. This is
 * the same 170 as {@link PLAYER_EYE_HEIGHT} and the engine's `Player::baseHeight()`.
 */
export const PLAYER_COLLISION_HEIGHT = -PLAYER_EYE_HEIGHT

/**
 * How tall the model of the player is, in the game's units.
 *
 * @remarks
 * The game draws the player with the `human_base` model: its feet are at 0 and the top of its head at 180, while the eye
 * is at {@link PLAYER_EYE_HEIGHT} of it. The editor puts the gizmo of the spawn in the **middle** of that model, the way
 * the gizmo of a light stands at the light, so the spawn is edited where the player is on the screen.
 */
export const PLAYER_MODEL_HEIGHT = 180

/**
 * What the spawn of a level is read from, and written to: the player of the map, which is the player of the DLF header.
 *
 * @remarks
 * The shape is the one of the map's `player` (the `ArxMap` satisfies it), so a step of the history can write the spawn
 * against a level it holds without knowing the rest of the map.
 */
export type SpawnOwner = {
  /**
   * The player of the level: the eye of the spawn, and the way it faces.
   */
  readonly player: {
    readonly position: ArxVector3
    readonly orientation: ArxRotation
  }
}

/**
 * The player of a map: where it stands and where it faces.
 *
 * @remarks
 * - the values come from the DLF header: `posEdit` and `angleEdit`
 * - `position` is **relative to the scene position** of the level (`mScenePosition`): the game puts the
 * player to `posEdit + mScenePosition` when it loads a level
 * - `orientation` is an `a`/`b`/`g` angle (pitch, yaw, roll); the game turns the player to it and then
 * zeroes the pitch, so only the yaw survives a load
 * - a teleport does not use these: the game overwrites both with the target entity (or carries the
 * previous pose over), which is why a level's own spawn does not apply on a level change
 *
 * @example
 * ```ts
 * const map = new ArxMap(dlf, fts, llf)
 * const { x, y, z } = map.player.position
 * const yaw = map.player.orientation.b
 * ```
 */
export class Player {
  /**
   * Where the player stands, in the game's coordinate system, relative to the scene position.
   */
  readonly position: ArxVector3
  /**
   * The way the player faces: `a` is the pitch, `b` the yaw, `g` the roll.
   */
  readonly orientation: ArxRotation

  /**
   * Reads the spawn of a level out of its DLF.
   *
   * @param dlf The parsed DLF file of the level.
   */
  constructor(dlf: ArxDLF) {
    this.position = dlf.header.player.position
    this.orientation = dlf.header.player.orientation
  }
}
