import type { ArxLLF } from 'arx-convert/types'
import type { ArxMap } from '../../../../generator/ArxMap.ts'

/**
 * The lighting of a level with the lights of its hidden groups left out.
 *
 * @remarks
 * A group that is switched off is not only out of the view: its lights do not light the palette and the dynamic layer,
 * and the export leaves them out. The palette bake and the export read the same filtered lighting, so the editor and
 * the game see the same light (2026-12-17, the owner). A level without hidden lights keeps its own lighting object.
 *
 * @param map The level to read.
 *
 * @returns The lighting with the hidden lights filtered out.
 */
export function litLlfOf(map: ArxMap): ArxLLF {
  let hidden = false

  for (const light of map.llf.lights) {
    if (map.isHiddenLight(light)) {
      hidden = true

      break
    }
  }

  if (!hidden) {
    return map.llf
  }

  return {
    ...map.llf,
    lights: map.llf.lights.filter((light) => {
      return !map.isHiddenLight(light)
    }),
  }
}
