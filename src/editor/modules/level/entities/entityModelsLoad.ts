import { shallowRef } from 'vue'

/**
 * The progress of the load of the entity models of a level.
 */
export type EntityModelsLoad = {
  /**
   * How many models of the list of the entities are in.
   */
  readonly done: number
  /**
   * How many entities the level has.
   */
  readonly total: number
}

/**
 * The load that owns the progress on the screen.
 */
type ActiveLoad = {
  readonly token: symbol
  done: number
  total: number
}

let active: ActiveLoad | undefined

/**
 * The progress of the load of the entity models, while it runs.
 *
 * @remarks
 * The models are a second pass after the mesh of the level: the level is already on the screen, but its entities are
 * not until the FTLs and their scripts arrive. The cover of the editor follows this value, so the author sees what
 * the machine is doing in that gap instead of an empty scene (2026-12-29, the owner).
 */
export const entityModelsLoad = shallowRef<EntityModelsLoad | undefined>(undefined)

/**
 * Starts a full load of the entity models.
 *
 * @param total How many entities the level has.
 *
 * @returns The token of this load, for its progress reports and its finish.
 */
export function startEntityModelsLoad(total: number): symbol {
  const token = Symbol('entity models load')

  active = { token, done: 0, total }
  entityModelsLoad.value = { done: 0, total }

  return token
}

/**
 * Reports how many models of a load are in.
 *
 * @param token The token returned by `startEntityModelsLoad`.
 * @param done How many models are in.
 * @param total How many entities the level has.
 */
export function reportEntityModelsLoad(token: symbol, done: number, total: number): void {
  if (active?.token !== token) {
    return
  }

  active.done = done
  active.total = total
  entityModelsLoad.value = { done, total }
}

/**
 * Finishes a load, and takes its progress off the screen.
 *
 * @param token The token returned by `startEntityModelsLoad`.
 */
export function finishEntityModelsLoad(token: symbol): void {
  if (active?.token !== token) {
    return
  }

  active = undefined
  entityModelsLoad.value = undefined
}
