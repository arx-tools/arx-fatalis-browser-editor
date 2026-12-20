/**
 * Type declarations for the dependency free anchor graph generator (`anchor-generator.js`).
 *
 * The implementation is a plain `.js` on purpose: it is the first module of the future
 * `arx-level-generator2` `src/generator`, shared with the browser editor unchanged (no three.js, no
 * DOM). The types the editor uses are declared here.
 */

export type GeneratorVector = { x: number; y: number; z: number }

/**
 * The parts of an `ArxPolygon` the generator reads.
 */
export type GeneratorPolygon = {
  vertices: GeneratorVector[]
  norm: GeneratorVector
  flags: number
  area?: number
}

/**
 * The options of the anchor graph generator.
 */
export type AnchorGeneratorOptions = {
  gridSize?: number
  subCellSampling?: boolean
  precisePathSampling?: boolean
  precisePathAnchorMinDistance?: number
  precisePathClearanceRadius?: number
  precisePathLinks?: boolean
  precisePathCellMembership?: 'centroid' | 'danae'
  preciseLinkDistance?: number
  linkDistance?: number
  maxStepHeight?: number
  maxDropHeight?: number
  minHeadroom?: number
  linkRayHeight?: number
  linkCorridorRadius?: number
  linkBodyRadius?: number
  linkBodyHeight?: number
  linkBodyBottomOffset?: number
  linkBodySampleDistance?: number
  linkBodyMargin?: number
  linkBodyStepUp?: number
  auditBodyRadii?: number[]
  coverage?: boolean
  anchorClearance?: boolean
  anchorClearanceRadius?: number
  anchorSupportRadius?: number
  anchorMinDistance?: number
  coverageMinAbsNormalY?: number
  coverageRadius?: number
  coverageHeightRadius?: number
  coverageMinArea?: number
  rayStepAllowance?: number
  repairConnectivity?: boolean
  repairConnectivityLimit?: number
  repairMinRadius?: number
  repairRadiusStep?: number
  gapFill?: boolean
  gapFillDistance?: number
  dropUnreachableComponents?: boolean
  gapFillMinRadius?: number
  audit?: boolean
  auditRayHeights?: number[]
  auditRoofDistance?: number
  minAbsNormalY?: number
  anchorMinAbsNormalY?: number
  surfaceMergeDistance?: number
  minZ?: number | null
  maxZ?: number | null
  minX?: number | null
  maxX?: number | null
  upSign?: 1 | -1 | 'auto'
  unwalkableFlags?: number
  dropIsolated?: boolean
  dropSupportOnlyComponents?: boolean
  minComponentSize?: number
  skipLinkRaycast?: boolean
}

export type GeneratedAnchor = {
  position: GeneratorVector
  linkedAnchors: number[]
  /**
   * True when the anchor came from a footprint-support candidate instead of a surface under the
   * anchor itself. The editor does not need it, but it is useful in the generator diagnostics.
   */
  support?: boolean
}

export type AnchorGeneratorResult = {
  anchors: GeneratedAnchor[]
  cellAnchors: Map<number, number[]>
  stats: Record<string, unknown>
  polygons: GeneratorPolygon[]
}

export const ANCHOR_GENERATOR_VERSION: number
export const ANCHOR_DEFAULTS: Required<AnchorGeneratorOptions>
export const UNWALKABLE_FLAGS: number

export type FilteredAnchorGraph = {
  anchors: GeneratedAnchor[]
  droppedIsolated: number
  droppedSmallComponent: number
  droppedUnreachable: number
  droppedSupportOnly: number
}

export function filterAnchorGraph(
  anchors: readonly GeneratedAnchor[],
  options?: AnchorGeneratorOptions,
): FilteredAnchorGraph

export function cellAnchorsOf(anchors: readonly GeneratedAnchor[]): Map<number, number[]>

export function generateAnchors(
  polygons: readonly GeneratorPolygon[],
  options?: AnchorGeneratorOptions,
): AnchorGeneratorResult

export function validateAnchors(
  result: Pick<AnchorGeneratorResult, 'anchors' | 'cellAnchors'>,
  options?: { minZ?: number | null; maxZ?: number | null },
): string[]
