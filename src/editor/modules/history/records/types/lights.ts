/**
 * The record types of the light steps.
 */

import type { ArxLight } from 'arx-convert/types'

/**
 * One light of a step: the light before the edit and the light after it.
 *
 * @remarks
 * The light editor writes the fields of a light on the draft as the author drags, so the step that goes on the stack
 * holds the two **snapshots** of the light, not the movement: the same shape replays on the load, and the undo puts the
 * file's light back. A light is a plain object of numbers and three vectors, so the two are JSON.
 */
export type SetLightEdit = {
  /**
   * The light, by its index in the LLF.
   */
  readonly index: number
  /**
   * The light before the step.
   */
  readonly before: ArxLight
  /**
   * The light after it.
   */
  readonly after: ArxLight
}

/**
 * The step that writes one or more lights of the level.
 *
 * @remarks
 * The selection of the light editor may hold more than one light, and they are edited together in one step (only when
 * every editable field matches, see `lightSelectionOf`). The three lists are aligned: the index, the light before it and
 * the light after it at the same place. The fields are the whole light, so the step does not have to know which of them
 * the author touched.
 */
export type SetLightRecord = {
  readonly version: number
  readonly kind: 'setLight'
  /**
   * The lights, by their index in the LLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The lights before the step, in the order of {@link indices}.
   */
  readonly before: readonly ArxLight[]
  /**
   * The lights after it, in the same order.
   */
  readonly after: readonly ArxLight[]
}

/**
 * A change of a light the step writes, as the command and the level speak it.
 */
export type LightChange = {
  /**
   * The light, by its index in the LLF.
   */
  readonly index: number
  /**
   * The light it takes.
   */
  readonly light: ArxLight
}

/**
 * A light the level puts back into the LLF, at the place it was taken from.
 */
export type LightInsertion = {
  /**
   * The index the light takes in the LLF.
   */
  readonly index: number
  /**
   * The light itself, as it was before it was taken out.
   */
  readonly light: ArxLight
}

/**
 * The step that takes lights out of the level.
 *
 * @remarks
 * A light has no identifier of its own, so its place in the LLF is its name: the record keeps the indices together with
 * the **lights themselves**, because the undo has to put the same light back at the same place, and the light after the
 * removal is no longer in the list. The two lists are aligned, and the indices are sorted, so the same selection gives
 * the same record whatever order the store held it in.
 */
export type DeleteLightsRecord = {
  readonly version: number
  readonly kind: 'deleteLights'
  /**
   * The indices of the lights in the LLF, sorted.
   */
  readonly indices: readonly number[]
  /**
   * The lights the step takes out, in the order of {@link indices}.
   */
  readonly lights: readonly ArxLight[]
}

/**
 * The step that adds lights to the end of the LLF.
 *
 * @remarks
 * The new lights are appended, so the indices of the level do not move: the undo takes them out by the same indices,
 * and the redo puts them back at the end. The record carries the complete lights, the way the delete does, because the
 * level has no other copy of them.
 */
export type InsertLightsRecord = {
  readonly version: number
  readonly kind: 'insertLights'
  /**
   * The indices the new lights take in the LLF, in order.
   */
  readonly indices: readonly number[]
  /**
   * The new lights, in the order of {@link indices}.
   */
  readonly lights: readonly ArxLight[]
}
