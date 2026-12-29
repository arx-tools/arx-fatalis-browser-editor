import { ArxLightFlags, type ArxLight, type ArxVector3 } from 'arx-convert/types'
import { commandOf } from '../../history/commands.ts'
import { createInsertLightsRecord } from '../../history/records/lights.ts'
import { lightHoverStore } from '../../selection/lightHoverStore.ts'
import { selectionStore } from '../../selection/selectionStore.ts'
import { runStep } from './editing.ts'
import { cloneLightOf } from './lightEditing.ts'
import { levelStore } from './levelStore.ts'

/**
 * The color of a new light: the warm white of the ordinary light of the editor.
 */
export const NEW_LIGHT_COLOR = { r: 255, g: 230, b: 190, a: 255 } as const

/**
 * The radius of the full light of a new light.
 */
export const NEW_LIGHT_FALL_START = 100

/**
 * The radius where a new light ends.
 */
export const NEW_LIGHT_FALL_END = 500

/**
 * The brightness of a new light.
 */
export const NEW_LIGHT_INTENSITY = 1

/**
 * Builds the light of a new light at a place.
 *
 * @param position The place of the light, relative to the scene position of the level.
 *
 * @returns The light, with warm white, a falloff and no flag.
 */
export function newLightOf(position: ArxVector3): ArxLight {
  return {
    position: { ...position },
    color: { ...NEW_LIGHT_COLOR },
    fallStart: NEW_LIGHT_FALL_START,
    fallEnd: NEW_LIGHT_FALL_END,
    intensity: NEW_LIGHT_INTENSITY,
    exFlicker: { r: 0, g: 0, b: 0, a: 255 },
    exRadius: 0,
    exFrequency: 0,
    exSize: 0,
    exSpeed: 0,
    exFlareSize: 0,
    flags: ArxLightFlags.None,
  }
}

/**
 * Copies a light to a place.
 *
 * @remarks
 * The copy keeps every field of the source, and its place is the one the crosshair gives, the same place a new light
 * takes. The author moves the copies one by one with the gizmo.
 *
 * @param light The light to copy.
 * @param position The place of the copy, relative to the scene position.
 *
 * @returns The copy, with vectors of its own.
 */
export function copiedLightOf(light: ArxLight, position: ArxVector3): ArxLight {
  const copy = cloneLightOf(light)

  copy.position = { ...position }

  return copy
}

/**
 * Adds a light at a place, through the history.
 *
 * @param position The place of the new light, relative to the scene position.
 *
 * @returns True when the light was added.
 */
export function addLightAt(position: ArxVector3): boolean {
  const map = levelStore.map.value

  if (map === undefined) {
    return false
  }

  const index = map.lights.length
  const command = commandOf(createInsertLightsRecord([{ index, light: newLightOf(position) }]), map)

  if (command === undefined) {
    return false
  }

  runStep(command)
  selectionStore.selectLights([index], 'replace')
  lightHoverStore.set(undefined)

  return true
}

/**
 * Copies lights of the level to the end of the LLF, through the history.
 *
 * @remarks
 * The copy is appended and the original stays where it was: the selection of the new lights is the result, so a
 * repeated copy steps from the lights just made.
 *
 * @param indices The indices of the lights to copy.
 * @param position The place of the copies, relative to the scene position, from the crosshair.
 *
 * @returns True when at least one light was copied.
 */
export function duplicateLightsAt(indices: readonly number[], position: ArxVector3): boolean {
  const map = levelStore.map.value

  if (map === undefined) {
    return false
  }

  const sorted = [...new Set(indices)].toSorted((one, other) => {
    return one - other
  })
  const first = map.lights.length
  const insertions: Array<{ readonly index: number; readonly light: ArxLight }> = []

  for (const index of sorted) {
    const light = map.lights[index]

    if (light !== undefined) {
      insertions.push({ index: first + insertions.length, light: copiedLightOf(light, position) })
    }
  }

  if (insertions.length === 0) {
    return false
  }

  const command = commandOf(createInsertLightsRecord(insertions), map)

  if (command === undefined) {
    return false
  }

  runStep(command)
  selectionStore.selectLights(
    insertions.map((insertion) => {
      return insertion.index
    }),
    'replace',
  )
  lightHoverStore.set(undefined)

  return true
}

/**
 * Copies one light of the level to the end of the LLF.
 *
 * @param index The index of the light to copy.
 * @param position The place of the copy, relative to the scene position, from the crosshair.
 *
 * @returns True when the light was copied.
 */
export function duplicateLightAt(index: number, position: ArxVector3): boolean {
  return duplicateLightsAt([index], position)
}
