import type { ArxVector3 } from 'arx-convert/types'
import { shallowRef, type ShallowRef } from 'vue'
import { PLAYER_EYE_HEIGHT, type SpawnOwner } from '../../../../generator/Player.ts'

/**
 * Where the player of a level stands and where it faces.
 *
 * @remarks
 * The spawn is the **feet** of the player: the author puts it on the floor, and the eye is {@link PLAYER_EYE_HEIGHT}
 * above it. The DLF keeps the eye, so the two conversions live in this module ({@link playerSpawnOf} and
 * {@link setPlayerSpawn}); the position is in the **local space of the level** (the mesh is shifted by the scene
 * position, the spawn is not), and the yaw is an angle of the game, in degrees. The game turns the player to the yaw on
 * a load and zeroes the pitch (`src/core/Core.cpp`), so the editor edits the yaw only: a pitch written here would not
 * survive the game.
 */
export type PlayerSpawn = {
  /**
   * Where the player stands, in the game's coordinates.
   */
  readonly position: { readonly x: number; readonly y: number; readonly z: number }
  /**
   * The way the player faces, in degrees, around the Y axis of the game.
   */
  readonly yaw: number
}

/**
 * The revision of the spawn: a number that grows every time the pose of the player is written.
 *
 * @remarks
 * The views read the pose through the player of the map, which is not a reactive value: the revision is the signal a
 * watcher follows (the model of the player, the gizmo), the way the level revision tells the mesh that it changed.
 */
export const spawnRevision: ShallowRef<number> = shallowRef(0)

/**
 * Whether the model of the player is under the crosshair.
 *
 * @remarks
 * The hover is the pick of the view, not the selection: the outline of the model draws the white of a hover and the
 * yellow of a selection, the way the models of the entities do (2026-11-30, the owner). The two are separate so a
 * selected player that the crosshair leaves keeps its yellow line.
 */
export const isPlayerHovered: ShallowRef<boolean> = shallowRef(false)

/**
 * Whether the crosshair hovers the player, without the clear-and-set of the pick.
 *
 * @remarks
 * The pick writes the legacy {@link isPlayerHovered} in two steps to keep its original timing; the widgets read this
 * stable value instead, so a crosshair that rests on the model does not wake them on every frame.
 */
export const isPlayerViewHovered: ShallowRef<boolean> = shallowRef(false)

/**
 * Whether the player row of the Entity List is under the pointer.
 *
 * @remarks
 * The row hover is apart from {@link isPlayerHovered}: the view writes its crosshair state on every pick, and the list
 * has to keep its own hover while the pointer rests on the row.
 */
export const isPlayerInspectorHovered: ShallowRef<boolean> = shallowRef(false)

/**
 * Reads the hover of the player from the view and from the list together.
 *
 * @returns True while either the crosshair or the player row hovers the spawn.
 */
export function hoveredPlayerOf(): boolean {
  return isPlayerViewHovered.value || isPlayerInspectorHovered.value
}

/**
 * Reads the spawn of a level.
 *
 * @param map The map to read.
 *
 * @returns The pose of the player of the level, with the feet at the spawn.
 */
export function playerSpawnOf(map: SpawnOwner): PlayerSpawn {
  const { position, orientation } = map.player

  // the game's Y points down, so the feet are the eye plus the height of the player
  return {
    position: { x: position.x, y: position.y + PLAYER_EYE_HEIGHT, z: position.z },
    yaw: orientation.b,
  }
}

/**
 * The eye of the player of a level, in the game's coordinates.
 *
 * @remarks
 * The camera of the walkable view stands here, at the spawn of the level: the DLF keeps this point, and the spawn the
 * author edits is the feet under it.
 *
 * @param map The map to read.
 *
 * @returns The eye of the player, the way the DLF stores it.
 */
export function playerEyeOf(map: SpawnOwner): { readonly x: number; readonly y: number; readonly z: number } {
  const { position } = map.player

  return { x: position.x, y: position.y, z: position.z }
}

/**
 * The spawn under the camera: where it stands, and the way it looks.
 *
 * @remarks
 * The camera of the walkable view stands on the eye of the player, so the author takes its pose and the spawn is under
 * it. The pitch and the roll of the camera are left out, because the game zeroes the pitch on a load (see
 * {@link PlayerSpawn}).
 *
 * @param eye The position of the camera, in the game's coordinates.
 * @param yaw The yaw of the camera, in degrees.
 *
 * @returns The spawn the camera makes.
 */
export function spawnFromCameraOf(eye: ArxVector3, yaw: number): PlayerSpawn {
  return {
    position: { x: eye.x, y: eye.y + PLAYER_EYE_HEIGHT, z: eye.z },
    yaw,
  }
}

/**
 * Writes the spawn of a level.
 *
 * @remarks
 * The player of the map is the player of the **DLF header** (the same objects, see {@link Player}), so a write here is
 * what the export of the level writes: there is no second copy to keep in step.
 *
 * @param map The map to write.
 * @param spawn The pose the player should stand in, with the feet at the spawn.
 */
export function setPlayerSpawn(map: SpawnOwner, spawn: PlayerSpawn): void {
  const { position, orientation } = map.player

  position.x = spawn.position.x
  // the DLF keeps the eye: the feet the author placed are the height of the player below it
  position.y = spawn.position.y - PLAYER_EYE_HEIGHT
  position.z = spawn.position.z
  orientation.b = spawn.yaw
  spawnRevision.value = spawnRevision.value + 1
}
