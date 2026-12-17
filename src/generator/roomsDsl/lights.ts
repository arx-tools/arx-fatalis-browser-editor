import type { ArxLight } from 'arx-convert/types'

/**
 * How far two lights may stand from each other and still be the light of the same line of a source.
 *
 * @remarks
 * The source places a light on the middle of a room, and a rebuild computes that place from the same numbers, so the
 * two are equal up to the float of the coordinates. A light the author moved with the gizmo stands farther away.
 */
const SAME_PLACE_DISTANCE = 0.5

/**
 * Tells whether two positions are the same point.
 *
 * @returns True when the three coordinates of the two are equal.
 */
function samePositionOf(one: ArxLight['position'], other: ArxLight['position']): boolean {
  return one.x === other.x && one.y === other.y && one.z === other.z
}

/**
 * Tells whether two colors are the same color.
 *
 * @returns True when the four channels of the two are equal.
 */
function sameColorOf(one: ArxLight['color'], other: ArxLight['color']): boolean {
  return one.r === other.r && one.g === other.g && one.b === other.b && one.a === other.a
}

/**
 * Tells whether two lights stand on the same place.
 *
 * @param one One light.
 * @param other The other light.
 *
 * @returns True when the places of the two are within the distance of the same place.
 */
function samePlaceOf(one: ArxLight, other: ArxLight): boolean {
  return (
    Math.abs(one.position.x - other.position.x) <= SAME_PLACE_DISTANCE &&
    Math.abs(one.position.y - other.position.y) <= SAME_PLACE_DISTANCE &&
    Math.abs(one.position.z - other.position.z) <= SAME_PLACE_DISTANCE
  )
}

/**
 * Tells whether two lights have the same values.
 *
 * @returns True when every value of the two lights is equal.
 */
function sameLightOf(one: ArxLight, other: ArxLight): boolean {
  return (
    samePositionOf(one.position, other.position) &&
    sameColorOf(one.color, other.color) &&
    one.fallStart === other.fallStart &&
    one.fallEnd === other.fallEnd &&
    one.intensity === other.intensity &&
    sameColorOf(one.exFlicker, other.exFlicker) &&
    one.exRadius === other.exRadius &&
    one.exFrequency === other.exFrequency &&
    one.exSize === other.exSize &&
    one.exSpeed === other.exSpeed &&
    one.exFlareSize === other.exFlareSize &&
    one.flags === other.flags
  )
}

/**
 * Merges the values of a source light with the light the level has.
 *
 * @remarks
 * A value the author changed on the level light stays (TODO 392): the light of the level owns the color, the intensity
 * and the falloff. A value the author did not touch follows the source, so the `fallEnd` of a resized room reaches the
 * light. The position is the exception the author asked for (TODO 476): a room edit moves the light, even the one the
 * author moved with the gizmo, while a manual move stays as long as the source puts the light on the same place.
 *
 * @param source The light of the source, now.
 * @param existing The light of the level, as the build before left it.
 * @param previousSource The light of the source, as the build before made it.
 *
 * @returns The existing light with the values of the source where the author did not set them; the same object when
 * nothing changed.
 */
function mergedLightOf(source: ArxLight, existing: ArxLight, previousSource: ArxLight): ArxLight {
  let { position } = existing

  if (!samePositionOf(source.position, previousSource.position)) {
    position = source.position
  }

  let { color } = existing

  if (sameColorOf(existing.color, previousSource.color)) {
    color = source.color
  }

  let { fallStart } = existing

  if (existing.fallStart === previousSource.fallStart) {
    fallStart = source.fallStart
  }

  let { fallEnd } = existing

  if (existing.fallEnd === previousSource.fallEnd) {
    fallEnd = source.fallEnd
  }

  let { intensity } = existing

  if (existing.intensity === previousSource.intensity) {
    intensity = source.intensity
  }

  let { exFlicker } = existing

  if (sameColorOf(existing.exFlicker, previousSource.exFlicker)) {
    exFlicker = source.exFlicker
  }

  let { exRadius } = existing

  if (existing.exRadius === previousSource.exRadius) {
    exRadius = source.exRadius
  }

  let { exFrequency } = existing

  if (existing.exFrequency === previousSource.exFrequency) {
    exFrequency = source.exFrequency
  }

  let { exSize } = existing

  if (existing.exSize === previousSource.exSize) {
    exSize = source.exSize
  }

  let { exSpeed } = existing

  if (existing.exSpeed === previousSource.exSpeed) {
    exSpeed = source.exSpeed
  }

  let { exFlareSize } = existing

  if (existing.exFlareSize === previousSource.exFlareSize) {
    exFlareSize = source.exFlareSize
  }

  let { flags } = existing

  if (existing.flags === previousSource.flags) {
    flags = source.flags
  }

  const merged: ArxLight = {
    ...existing,
    position,
    color,
    fallStart,
    fallEnd,
    intensity,
    exFlicker,
    exRadius,
    exFrequency,
    exSize,
    exSpeed,
    exFlareSize,
    flags,
  }

  if (sameLightOf(merged, existing)) {
    return existing
  }

  return merged
}

/**
 * Pairs the lights of the source with the lights of the previous source.
 *
 * @remarks
 * A light that did not move pairs by its place, so a source that reorders its lines keeps its lights. A light whose
 * room moved does not stand on its old place any more: it pairs by its place in the list, the fallback the author's
 * decision needs to move a light the author moved too (TODO 476). A light the source did not have before has no pair.
 *
 * @param source The lights of the source, now.
 * @param previousSource The lights of the source, as the build before made them.
 *
 * @returns The index of the previous source light of every source light that has one, by the index of the source light.
 */
function previousIndicesOf(source: readonly ArxLight[], previousSource: readonly ArxLight[]): Map<number, number> {
  const indices = new Map<number, number>()
  const taken = new Set<number>()

  for (const [at, light] of source.entries()) {
    const index = previousSource.findIndex((other, candidate) => {
      return !taken.has(candidate) && samePlaceOf(light, other)
    })

    if (index !== -1) {
      taken.add(index)
      indices.set(at, index)
    }
  }

  for (const at of source.keys()) {
    const previous = previousSource[at]

    if (previous !== undefined && !indices.has(at) && !taken.has(at)) {
      taken.add(at)
      indices.set(at, at)
    }
  }

  return indices
}

/**
 * Merges the lights a source builds with the lights a level already has.
 *
 * @remarks
 * The `with light` of a source creates a light, and the level owns it after that: a color, an intensity or a falloff
 * the author changed on the light of the level stays when the source is built again (TODO 392). A light of the level
 * pairs with the source light that stands on its place; a light the author moved pairs with the source light of its own
 * place in the list, so its values follow it. A room edit moves the source light (TODO 476): the light of the level
 * follows it to the new place, even when the author moved the light before, and the values the author did not touch
 * come from the source. A source light without a pair is new, and a light of the level without one goes away with the
 * line that made it.
 *
 * @param source The lights of the source, in the order of its lines.
 * @param existing The lights of the level, in the order of its list.
 * @param previousSource The lights of the source as the build before made them, in the order of its lines; empty when
 * there is no build before or that build had no light.
 *
 * @returns The lights of the level after the build, in the order of the source.
 */
export function mergeLightsOf(
  source: readonly ArxLight[],
  existing: readonly ArxLight[],
  previousSource: readonly ArxLight[] = [],
): ArxLight[] {
  const taken = new Set<number>()
  const kept = new Map<number, ArxLight>()

  if (previousSource.length > 0) {
    for (const [at, previousIndex] of previousIndicesOf(source, previousSource)) {
      const light = source[at]
      const existingLight = existing[previousIndex]
      const previous = previousSource[previousIndex]

      if (light !== undefined && existingLight !== undefined && previous !== undefined) {
        taken.add(previousIndex)
        kept.set(at, mergedLightOf(light, existingLight, previous))
      }
    }
  }

  for (const [at, light] of source.entries()) {
    if (kept.has(at)) {
      continue
    }

    const index = existing.findIndex((other, candidate) => {
      return !taken.has(candidate) && samePlaceOf(light, other)
    })

    if (index !== -1) {
      const match = existing[index]

      if (match !== undefined) {
        taken.add(index)
        kept.set(at, match)
      }
    }
  }

  if (previousSource.length === 0) {
    for (const at of source.keys()) {
      const other = existing[at]

      if (other !== undefined && !kept.has(at) && !taken.has(at)) {
        taken.add(at)
        kept.set(at, other)
      }
    }
  }

  return source.map((light, at) => {
    return kept.get(at) ?? light
  })
}
