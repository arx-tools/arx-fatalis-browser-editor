/**
 * What the crosshair of the walkable view points at, and which of the targets under it wins.
 *
 * @remarks
 * The view draws three kinds of things in front of the level: the markers of the lights (a screen-space sprite at the
 * place of the light), the models of the entities, and the model of the player. All three are targets of a click, and
 * more than one of them can stand under the crosshair — a light of a lamp on the model of the thing the lamp is on, or
 * a camera entity and its light at the same place. The **nearest** target wins, the way the player already decided
 * against the level (`playerIsNearest`), and the two targets within {@link PICK_TIE_DISTANCE} of each other are a tie:
 * a model is a thing the author sees, and a marker that sits on it (or a hair in front of it) does not steal the pick
 * (TODO 373, the owner: the light of a camera ate the camera).
 *
 * The module is the decision, without three: the view measures the three targets and hands them in, so a test can say
 * what a set of distances picks.
 */

/**
 * A target of the crosshair of the walkable view.
 */
export type ObjectPick =
  | {
      /**
       * How far the marker of the light stands from the camera, in the units of the level.
       */
      readonly distance: number
      /**
       * The index of the light in `map.lights`.
       */
      readonly index: number
      readonly kind: 'light'
    }
  | {
      /**
       * How far the model of the entity stands from the camera, in the units of the level.
       */
      readonly distance: number
      /**
       * The index of the entity in the DLF list.
       */
      readonly index: number
      readonly kind: 'entity'
    }
  | {
      /**
       * How far the model of the player stands from the camera, in the units of the level.
       */
      readonly distance: number
      readonly kind: 'player'
    }

/**
 * How much nearer a target has to be to win over another one, in the units of the level.
 *
 * @remarks
 * Two targets within this much of each other are a tie, and the priority of {@link KIND_PRIORITY} decides between them:
 * a marker of a light stands on the model of the thing it lights often enough that a hair of a difference would give the
 * pick to the light. The value is smaller than a face of a model is thick, so a light **in front of** an entity still
 * wins.
 */
const PICK_TIE_DISTANCE = 1

/**
 * Which target wins a tie: the models first (the things the author sees), then the marker of a light.
 */
const KIND_PRIORITY: Readonly<Record<ObjectPick['kind'], number>> = {
  entity: 0,
  player: 1,
  light: 2,
}

/**
 * Picks the target of the crosshair: the nearest one, and the model over a marker at the same place.
 *
 * @param picks The targets under the crosshair, in any order.
 *
 * @returns The target that wins, or `undefined` when nothing is under the crosshair.
 */
export function nearestPickOf(picks: readonly ObjectPick[]): ObjectPick | undefined {
  let nearest: ObjectPick | undefined

  for (const pick of picks) {
    if (nearest === undefined) {
      nearest = pick

      continue
    }

    // the tie is read both ways: a marker a hair in front of the model does not win it either
    const tied = Math.abs(pick.distance - nearest.distance) <= PICK_TIE_DISTANCE

    if (tied) {
      if (KIND_PRIORITY[pick.kind] < KIND_PRIORITY[nearest.kind]) {
        nearest = pick
      }

      continue
    }

    if (pick.distance < nearest.distance) {
      nearest = pick
    }
  }

  return nearest
}
