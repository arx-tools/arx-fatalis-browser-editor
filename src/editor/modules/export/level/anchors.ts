import type { ArxFTS } from 'arx-convert/types'
import type { GeneratedAnchorGraph } from '../../anchors/generatorClient.ts'

/**
 * Writes a generated anchor graph into the scene of an exported level.
 *
 * @remarks
 * The FTS keeps the anchors in two places: the `anchors` list (the index space the links point into) and the `anchors`
 * array of every cell (the game walks the cells). The generator indexes its cells as `cellY * 160 + cellX`, the same
 * order the FTS cells are in. The original graph stays in the scene when the caller does not call this function.
 *
 * @param fts The scene of the export, before the anchors are replaced.
 * @param graph The output of the generator.
 *
 * @returns The scene with the generated anchors and cell indices.
 */
export function applyGeneratedAnchors(fts: ArxFTS, graph: GeneratedAnchorGraph): ArxFTS {
  const anchors: ArxFTS['anchors'] = graph.anchors.map((anchor) => {
    return {
      data: { position: anchor.position },
      linkedAnchors: [...anchor.linkedAnchors],
    }
  })

  const cells = fts.cells.map((cell, cellIndex) => {
    const anchorIndices = graph.cellAnchors.get(cellIndex)

    if (anchorIndices === undefined) {
      return { ...cell, anchors: undefined }
    }

    return { ...cell, anchors: anchorIndices }
  })

  return { ...fts, anchors, cells }
}
