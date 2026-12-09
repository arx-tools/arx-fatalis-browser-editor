import type { ArxLight } from 'arx-convert/types'

/**
 * How far two lights may stand from each other and still be the light of the same line of a source.
 *
 * @remarks
 * The source places a light on the middle of a room, and a rebuild computes that place from the same numbers, so the
 * two are equal up to the float of the coordinates. A light the level moved with its gizmo stands farther away, and
 * pairs with the light of its own place in the list.
 */
const SAME_PLACE_DISTANCE = 0.5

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
 * Merges the lights a source builds with the lights a level already has.
 *
 * @remarks
 * The `with light` of a source creates a light, and the level owns it after that: a color, an intensity or a falloff
 * the author changed on the light of the level stays when the source is built again (TODO 392). A light of the level
 * pairs with the source light that stands on its place; a light the author moved pairs with the source light of its own
 * place in the list, so its values follow it. A source light without a pair is new, and a light of the level without
 * one goes away with the line that made it.
 *
 * @param source The lights of the source, in the order of its lines.
 * @param existing The lights of the level, in the order of its list.
 *
 * @returns The lights of the level after the build, in the order of the source.
 */
export function mergeLightsOf(source: readonly ArxLight[], existing: readonly ArxLight[]): ArxLight[] {
  const taken = new Set<number>()
  const kept = new Map<number, ArxLight>()

  for (const [at, light] of source.entries()) {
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

  for (const at of source.keys()) {
    const other = existing[at]

    if (other !== undefined && !kept.has(at) && !taken.has(at)) {
      taken.add(at)
      kept.set(at, other)
    }
  }

  return source.map((light, at) => {
    return kept.get(at) ?? light
  })
}
