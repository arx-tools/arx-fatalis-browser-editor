import {
  ArxLightFlags,
  type ArxColor,
  type ArxFTS,
  type ArxLLF,
  type ArxLight,
  type ArxPolygon,
} from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { bakeLlfColors, bakeLlfColorsInChunks } from '../../../../generator/lighting.ts'
import { paletteBakeOptionsOf } from '../../level/edit/lightingProfile.ts'
import { litLlfOf } from '../../level/edit/lightingLights.ts'
import type { ExportLights } from './options.ts'

/**
 * The white a vertex takes when the level's palette has no color for it.
 *
 * @remarks
 * A palette is a list the polygons point into: a vertex whose base is past the end of it has no light, and the game
 * draws such a vertex black. The editor writes white instead, so a missing color reads as a lit face and not as a
 * black hole (the same value the archived editor used).
 */
const MISSING_COLOR: ArxColor = { r: 255, g: 255, b: 255, a: 255 }

/**
 * The black a corner takes when the static light is switched off: the game draws the level dark, as the editor does.
 */
const DARK_COLOR: ArxColor = { r: 0, g: 0, b: 0, a: 255 }

/**
 * The number of colors a polygon owns in the palette of the LLF.
 *
 * @param polygon The polygon to read.
 *
 * @returns Three for a triangle, four for a quad: the fourth corner is a color too.
 */
function colorCountOf(polygon: ArxPolygon): number {
  if (isQuad(polygon)) {
    return 4
  }

  return 3
}

/**
 * Tells whether a light of the layer takes part in the export.
 *
 * @param light The light of the LLF.
 * @param withStaticLights Whether the static layer is on.
 * @param withDynamicLights Whether the dynamic layer is on.
 *
 * @returns True when the file keeps the light.
 */
function isExportedLight(light: ArxLight, withStaticLights: boolean, withDynamicLights: boolean): boolean {
  if ((light.flags & ArxLightFlags.SemiDynamic) !== 0) {
    return withDynamicLights
  }

  return withStaticLights
}

/**
 * Rebuilds the lighting of a level from the palette it was loaded with.
 *
 * @remarks
 * The palette of the LLF is a flat list **in the order of the polygons of the file**: a polygon owns three colors (one
 * per corner) or four (the fourth corner of a quad). The FTS does **not** store the index of the first color:
 * `FTS.load` gives every polygon its `llfColorIdx` as it reads the polygons, in the order `FTS.save` wrote them (the
 * cells of the grid, see {@link cellOrderedPolygonsOf}). The list is rebuilt in that same order from the colors the
 * vertices already point at — the **light** of a face is kept, it is not baked again.
 *
 * The switches of the light layer decide what the file keeps: the lights of a layer that is off are left out, and a level
 * without its static light gets a black palette, so the game draws what the editor showed. The palette keeps its length
 * in every case: the corners point into it by their index.
 *
 * @param llf The lighting as it was loaded.
 * @param polygons The polygons of the file, in the order `FTS.save` writes them (see {@link cellOrderedPolygonsOf}).
 * @param lights Which layers of the light take part in the export; both are on when it is left out.
 *
 * @returns The lighting of the file to write.
 */
export function buildExportLlf(llf: ArxLLF, polygons: readonly ArxPolygon[], lights: ExportLights = {}): ArxLLF {
  const header = { ...llf.header, numberOfPolygonsInFTS: polygons.length }
  const withStaticLights = lights.staticLights ?? true
  const withDynamicLights = lights.dynamicLights ?? true
  const exportedLights = llf.lights.filter((light) => {
    return isExportedLight(light, withStaticLights, withDynamicLights)
  })

  // a level without a palette (a blank one, or one of the generator) has no color to follow: the file keeps none
  if (llf.colors.length === 0) {
    return { ...llf, header, lights: exportedLights, colors: [] }
  }

  const colors: ArxColor[] = []

  for (const polygon of polygons) {
    const base = polygon.vertices[0]?.llfColorIdx ?? 0
    const count = colorCountOf(polygon)

    for (let vertex = 0; vertex < count; vertex = vertex + 1) {
      if (withStaticLights) {
        colors.push(llf.colors[base + vertex] ?? MISSING_COLOR)
      } else {
        colors.push(DARK_COLOR)
      }
    }
  }

  return { ...llf, header, lights: exportedLights, colors }
}

/**
 * Bakes the palette of the files from the final scene of the level.
 *
 * @remarks
 * The palette of the editor is the light of the level, and a geometry step bakes the corners it moved. A step that
 * moved faces without baking them (a drag that ended in another path, or a step the replay of the history could not
 * follow) leaves the palette of those faces at the light of the place they came from: the game then lights a copied
 * block brightly in a dark room, or darkly in a lit one. The export is the last look at the level, so the palette is
 * baked again from the scene the files hold — the same bake the editor runs when the level is opened.
 *
 * The bake reads the profile of the widget, so the file shows the light the editor showed. The palette is a copy: the
 * level of the editor keeps its own.
 *
 * @param map The level to bake.
 * @param polygons The polygons of the scene, in the order the export writes them.
 * @param options Which layers of the light the export writes.
 *
 * @returns The colors of the palette, by the index of the level.
 */
export function freshPaletteOf(map: ArxMap, polygons: readonly ArxPolygon[], options: ExportLights): ArxColor[] {
  // a level without its static light gets a black palette from `buildExportLlf`, so the bake would be thrown away
  if (options.staticLights === false) {
    return map.llf.colors
  }

  // the bake reads the polygons of the scene and the scene position, not the room lists: the level's own header is
  // enough, and the polygons are the ones of the screen
  const scene: ArxFTS = { ...map.fts, polygons: [...polygons] }

  return bakeLlfColors(scene, litLlfOf(map), paletteBakeOptionsOf(map))
}

/**
 * The same bake as {@link freshPaletteOf}, in chunks, so the page can paint while the export runs.
 *
 * @param map The level to bake.
 * @param polygons The polygons of the scene, in the order the export writes them.
 * @param options Which layers of the light the export writes.
 *
 * @returns The colors of the palette, when the bake is done.
 */
export async function freshPaletteInChunksOf(
  map: ArxMap,
  polygons: readonly ArxPolygon[],
  options: ExportLights,
): Promise<ArxColor[]> {
  // a level without its static light gets a black palette from `buildExportLlf`, so the bake would be thrown away
  if (options.staticLights === false) {
    return map.llf.colors
  }

  const scene: ArxFTS = { ...map.fts, polygons: [...polygons] }

  return await bakeLlfColorsInChunks(scene, litLlfOf(map), paletteBakeOptionsOf(map))
}

/**
 * The values the export dialog lets the user change before the archive is written.
 */
