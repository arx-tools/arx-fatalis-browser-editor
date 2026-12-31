import type { ArxPolygon } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import {
  ANCHOR_DEFAULTS,
  ANCHOR_GENERATOR_VERSION,
  cellAnchorsOf,
  filterAnchorGraph,
  validateAnchors,
  type AnchorGeneratorOptions,
  type GeneratedAnchor,
} from '../../../generator/anchor-generator.js'
import { t as tr } from '../i18n/i18n.ts'
import { anchorModeOptionOf, type AnchorMode } from './anchorMode.ts'
import { generateAnchorGraph, generateAnchorGraphNow, type GeneratedAnchorGraph } from './generatorClient.ts'

/**
 * A generated anchor mode: every mode but the one that keeps the loaded graph.
 */
export type GeneratedAnchorMode = Exclude<AnchorMode, 'original'>

/**
 * The FNV-1a prime the fingerprint mixes with.
 */
const FNV_PRIME = 0x01_00_01_93

/**
 * The start of the FNV-1a hash.
 */
const FNV_OFFSET_BASIS = 0x81_1c_9d_c5

/**
 * How many hex digits the fingerprint of the geometry takes.
 */
const HASH_HEX_WIDTH = 8

/**
 * How many generated graphs the cache keeps.
 *
 * @remarks
 * The owner asked for a cache, so switching the overlay off and on, changing mode, or exporting the same mesh again
 * must not run the generator a second time. A level has five modes and an export can have its own prepared geometry;
 * eight entries keep those around without holding every graph of every level of a long session.
 */
const CACHE_LIMIT = 8

/**
 * How many raw graphs the cache keeps. A raw graph carries the anchors before the component filters, so the mode
 * views can be derived from it and the next local edit can rebuild only its window.
 */
const RAW_CACHE_LIMIT = 4

/**
 * The radius around the changed polygons that is regenerated. It covers the link distance (200), the precise cell
 * membership (up to 200), the support footprint and the coverage radius.
 */
const PARTIAL_CORE_MARGIN = 300

/**
 * Extra context around the core window for the anchor generation. The window keeps this margin so the anchors of its
 * core do not see a different neighbourhood than the full generation does.
 */
const PARTIAL_WINDOW_MARGIN = 400

/**
 * The part of a level the partial rebuild still handles as a window. Above this fraction the full generation is
 * cheaper than a large window plus the merge.
 */
const PARTIAL_MAX_WINDOW_FRACTION = 0.75

/**
 * The part of the polygons that may change for a partial rebuild. A global edit falls back to the full generation.
 */
const PARTIAL_MAX_CHANGED_FRACTION = 0.25

/**
 * The shared buffer of the number scratch: eight bytes for one float64.
 */
const SCALAR_BUFFER = new ArrayBuffer(8)

/**
 * One number as its float64 representation: the hash stays precise enough to tell a moved corner.
 */
const SCALAR_SCRATCH = new Float64Array(SCALAR_BUFFER)

/**
 * The two 32-bit words of {@link SCALAR_SCRATCH}.
 */
const SCALAR_WORDS = new Uint32Array(SCALAR_BUFFER)

/**
 * Mixes one 32-bit word into the hash.
 *
 * @param hash The current hash.
 * @param word The word to mix.
 *
 * @returns The next hash.
 */
function mixHash(hash: number, word: number): number {
  return Math.imul(hash ^ word, FNV_PRIME)
}

/**
 * Mixes one number into the hash by its exact float64 bits.
 *
 * @param hash The current hash.
 * @param value The number to mix.
 *
 * @returns The next hash.
 */
function hashNumber(hash: number, value: number): number {
  SCALAR_SCRATCH[0] = value

  const low = mixHash(hash, SCALAR_WORDS[0] ?? 0)

  return mixHash(low, SCALAR_WORDS[1] ?? 0)
}

/**
 * Reads the fingerprint of the geometry the generator would see.
 *
 * @remarks
 * The fingerprint includes everything the anchor generator reads from the mesh: the flags, the normals, the area and
 * the used vertices of every visible polygon, in the order of the list. Textures, uvs, rooms, lights and entities do
 * not enter the generator, so they do not change the fingerprint either. The model of the exported level has its own
 * polygons (the guards, the clip and the tile under the spawn), so an export gets a fingerprint of its own and the
 * generator still runs when that really changes.
 *
 * @param polygons The visible polygons, in the order the generator reads them.
 *
 * @returns The key that identifies the mesh that was read.
 */
export function anchorGeometryFingerprintOf(polygons: readonly ArxPolygon[]): string {
  let hash = FNV_OFFSET_BASIS
  let vertexCount = 0

  for (const polygon of polygons) {
    hash = mixHash(hash, polygon.flags)
    hash = hashNumber(hash, polygon.norm.x)
    hash = hashNumber(hash, polygon.norm.y)
    hash = hashNumber(hash, polygon.norm.z)
    hash = hashNumber(hash, polygon.area ?? 0)

    let usedVertices = 3

    if (isQuad(polygon)) {
      usedVertices = 4
    }

    for (let index = 0; index < usedVertices; index++) {
      const vertex = polygon.vertices[index]

      hash = hashNumber(hash, vertex.x)
      hash = hashNumber(hash, vertex.y)
      hash = hashNumber(hash, vertex.z)
    }

    vertexCount = vertexCount + usedVertices
  }

  return `${polygons.length}:${vertexCount}:${(hash >>> 0).toString(16).padStart(HASH_HEX_WIDTH, '0')}`
}

/**
 * The generator settings of a generated mode.
 *
 * @param mode The generated mode.
 *
 * @returns The settings the mode runs with.
 *
 * @throws When the mode has no generator settings.
 */
function generatorOptionsOf(mode: GeneratedAnchorMode): AnchorGeneratorOptions {
  const options = anchorModeOptionOf(mode).generatorOptions

  if (options === undefined) {
    throw new Error(tr('ui.modules.anchors.anchorGraphCache.theAnchorModeP0HasNoGeneratorSettings', { p0: mode }))
  }

  return options
}

/**
 * The generator settings of a mode including the defaults the filter reads.
 *
 * @param mode The generated mode.
 *
 * @returns The full settings of the mode.
 */
function filterOptionsOf(mode: GeneratedAnchorMode): AnchorGeneratorOptions {
  return { ...ANCHOR_DEFAULTS, ...generatorOptionsOf(mode) }
}

/**
 * The settings of the raw graph: all component filters are off, because the mode filters are applied to the merged
 * graph afterwards. The raw graph keeps every anchor and link the generator found.
 *
 * @param mode The generated mode.
 *
 * @returns The generator settings of the raw graph.
 */
function rawOptionsOf(mode: GeneratedAnchorMode): AnchorGeneratorOptions {
  return {
    ...filterOptionsOf(mode),
    audit: false,
    dropIsolated: false,
    dropSupportOnlyComponents: false,
    dropUnreachableComponents: false,
    minComponentSize: 1,
    repairConnectivity: false,
    gapFill: false,
  }
}

/**
 * A stable key of the settings: the cache key must change when the settings do.
 *
 * @param options The generator options.
 *
 * @returns The settings key.
 */
function optionSignatureOf(options: AnchorGeneratorOptions): string {
  return JSON.stringify(options)
}

/**
 * One rectangle of the level in the XZ plane.
 */
type Bounds = {
  readonly minX: number
  readonly maxX: number
  readonly minZ: number
  readonly maxZ: number
}

/**
 * The geometry of one polygon the partial rebuild compares: its signature and its XZ box.
 */
type PolygonSnapshot = Bounds & {
  readonly signature: string
}

/**
 * The geometry of a complete polygon list.
 */
type GeometrySnapshot = {
  readonly fingerprint: string
  readonly polygons: readonly PolygonSnapshot[]
  readonly bounds: Bounds
}

/**
 * A raw graph stored with the polygon snapshots it was made for.
 */
type RawCacheEntry = {
  readonly optionsKey: string
  readonly fingerprint: string
  readonly polygons: readonly PolygonSnapshot[]
  readonly bounds: Bounds
  readonly anchors: readonly GeneratedAnchor[]
}

/**
 * The plan of a local rebuild: the old raw graph, the core window to replace and the wider window to generate.
 */
type PartialPlan = {
  readonly base: RawCacheEntry
  readonly core: Bounds
  readonly window: Bounds
  readonly windowOptions: AnchorGeneratorOptions
}

/**
 * The generated mode graphs of the session, from least to most recently used.
 */
const cachedGraphs = new Map<string, GeneratedAnchorGraph>()

/**
 * The generations that are still running, so a second request for the same key waits for the first.
 */
const pendingGraphs = new Map<string, Promise<GeneratedAnchorGraph>>()

/**
 * The raw graphs of the session, from least to most recently used.
 */
const cachedRawGraphs = new Map<string, RawCacheEntry>()

/**
 * The raw generations that are still running.
 */
const pendingRawGraphs = new Map<string, Promise<GeneratedAnchor[]>>()

/**
 * How many raw graphs were made from scratch and how many were rebuilt locally.
 */
const buildStatistics = { full: 0, partial: 0 }

/**
 * Reads the current build statistics. The tests and the performance work use it to tell whether a local rebuild
 * really ran.
 *
 * @returns The number of full and partial raw generations since the last cache clear.
 */
export function anchorGraphBuildStatistics(): { full: number; partial: number } {
  return { ...buildStatistics }
}

/**
 * The XZ signature of one polygon, the same fields the geometry fingerprint reads.
 *
 * @param polygon The polygon whose signature and XZ box are read.
 *
 * @returns The signature and the XZ box of the polygon.
 */
function polygonSnapshotOf(polygon: ArxPolygon): PolygonSnapshot {
  let hash = FNV_OFFSET_BASIS
  hash = mixHash(hash, polygon.flags)
  hash = hashNumber(hash, polygon.norm.x)
  hash = hashNumber(hash, polygon.norm.y)
  hash = hashNumber(hash, polygon.norm.z)
  hash = hashNumber(hash, polygon.area ?? 0)

  let usedVertices = 3

  if (isQuad(polygon)) {
    usedVertices = 4
  }

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY

  for (let index = 0; index < usedVertices; index++) {
    const vertex = polygon.vertices[index]

    hash = hashNumber(hash, vertex.x)
    hash = hashNumber(hash, vertex.y)
    hash = hashNumber(hash, vertex.z)
    minX = Math.min(minX, vertex.x)
    maxX = Math.max(maxX, vertex.x)
    minZ = Math.min(minZ, vertex.z)
    maxZ = Math.max(maxZ, vertex.z)
  }

  return {
    signature: (hash >>> 0).toString(16).padStart(HASH_HEX_WIDTH, '0'),
    minX,
    maxX,
    minZ,
    maxZ,
  }
}

/**
 * Reads the fingerprint, the per-polygon signatures and the XZ bounds of the geometry.
 *
 * @param polygons The visible polygons, in the order the generator reads them.
 *
 * @returns The fingerprint, the per-polygon signatures and the XZ bounds.
 */
function anchorGeometrySnapshotOf(polygons: readonly ArxPolygon[]): GeometrySnapshot {
  const snapshots = polygons.map((polygon) => {
    return polygonSnapshotOf(polygon)
  })
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY

  for (const snapshot of snapshots) {
    minX = Math.min(minX, snapshot.minX)
    maxX = Math.max(maxX, snapshot.maxX)
    minZ = Math.min(minZ, snapshot.minZ)
    maxZ = Math.max(maxZ, snapshot.maxZ)
  }

  let bounds = { minX, maxX, minZ, maxZ }

  if (snapshots.length === 0) {
    bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }
  }

  return {
    fingerprint: anchorGeometryFingerprintOf(polygons),
    polygons: snapshots,
    bounds,
  }
}

/**
 * The key of one anchor by its position. Two anchors of the generator are much farther apart than the rounding.
 *
 * @param position The anchor position.
 * @param position.x The x coordinate of the anchor.
 * @param position.y The y coordinate of the anchor.
 * @param position.z The z coordinate of the anchor.
 * @returns The key the merge uses to match the anchor.
 */
function positionKeyOf(position: { readonly x: number; readonly y: number; readonly z: number }): string {
  return `${position.x.toFixed(3)},${position.y.toFixed(3)},${position.z.toFixed(3)}`
}

/**
 * Whether a position lies in a rectangle in the XZ plane.
 *
 * @param position The position to test.
 * @param position.x The x coordinate of the position.
 * @param position.z The z coordinate of the position.
 * @param bounds The rectangle.
 *
 * @returns True when the position is inside or on the border.
 */
function inBounds(position: { readonly x: number; readonly z: number }, bounds: Bounds): boolean {
  return (
    position.x >= bounds.minX && position.x <= bounds.maxX && position.z >= bounds.minZ && position.z <= bounds.maxZ
  )
}

/**
 * Grows a rectangle by a margin and clamps it to the level.
 *
 * @param bounds The rectangle.
 * @param margin The margin around it.
 * @param limit The level bounds.
 *
 * @returns The expanded rectangle.
 */
function expandedBoundsOf(bounds: Bounds, margin: number, limit: Bounds): Bounds {
  return {
    minX: Math.max(limit.minX, bounds.minX - margin),
    maxX: Math.min(limit.maxX, bounds.maxX + margin),
    minZ: Math.max(limit.minZ, bounds.minZ - margin),
    maxZ: Math.min(limit.maxZ, bounds.maxZ + margin),
  }
}

/**
 * The smallest rectangle that contains both rectangles.
 *
 * @param one One rectangle.
 * @param other The other rectangle.
 *
 * @returns The union of the two rectangles.
 */
function unionBoundsOf(one: Bounds, other: Bounds): Bounds {
  return {
    minX: Math.min(one.minX, other.minX),
    maxX: Math.max(one.maxX, other.maxX),
    minZ: Math.min(one.minZ, other.minZ),
    maxZ: Math.max(one.maxZ, other.maxZ),
  }
}

/**
 * The area of a rectangle.
 *
 * @param bounds The rectangle.
 *
 * @returns The XZ area of the rectangle.
 */
function areaOfBounds(bounds: Bounds): number {
  return Math.max(0, bounds.maxX - bounds.minX) * Math.max(0, bounds.maxZ - bounds.minZ)
}

/**
 * The key of the raw graph of a geometry.
 *
 * @param snapshot The geometry snapshot.
 * @param optionsKey The settings key.
 *
 * @returns The key of the raw graph of this geometry.
 */
function rawCacheKeyOf(snapshot: GeometrySnapshot, optionsKey: string): string {
  return `${ANCHOR_GENERATOR_VERSION}:raw:${optionsKey}:${snapshot.fingerprint}`
}

/**
 * The key of the mode graph of a geometry.
 *
 * @param snapshot The geometry snapshot.
 * @param mode The generated mode.
 *
 * @returns The key of this mode graph.
 */
function modeCacheKeyOf(snapshot: GeometrySnapshot, mode: GeneratedAnchorMode): string {
  return `${ANCHOR_GENERATOR_VERSION}:${mode}:${optionSignatureOf(filterOptionsOf(mode))}:${snapshot.fingerprint}`
}

/**
 * Looks a raw graph up and marks it as the most recently used.
 *
 * @param key The raw cache key.
 *
 * @returns The raw entry, or `undefined` when it is not cached.
 */
function cachedRawGraphOf(key: string): RawCacheEntry | undefined {
  const entry = cachedRawGraphs.get(key)

  if (entry === undefined) {
    return undefined
  }

  cachedRawGraphs.delete(key)
  cachedRawGraphs.set(key, entry)

  return entry
}

/**
 * Puts a raw graph into the cache and drops the oldest entry when it is full.
 *
 * @param key The raw cache key.
 * @param entry The raw entry to remember.
 */
function rememberRawGraph(key: string, entry: RawCacheEntry): void {
  cachedRawGraphs.delete(key)
  cachedRawGraphs.set(key, entry)

  while (cachedRawGraphs.size > RAW_CACHE_LIMIT) {
    const oldest = cachedRawGraphs.keys().next().value

    if (oldest === undefined) {
      break
    }

    cachedRawGraphs.delete(oldest)
  }
}

/**
 * Looks a mode graph up and marks it as the most recently used.
 *
 * @param key The mode cache key.
 *
 * @returns The graph, or `undefined` when it is not cached.
 */
function cachedGraphOf(key: string): GeneratedAnchorGraph | undefined {
  const graph = cachedGraphs.get(key)

  if (graph === undefined) {
    return undefined
  }

  cachedGraphs.delete(key)
  cachedGraphs.set(key, graph)

  return graph
}

/**
 * Puts a mode graph into the cache and drops the oldest entry when it is full.
 *
 * @param key The mode cache key.
 * @param graph The generated graph.
 */
function rememberGraph(key: string, graph: GeneratedAnchorGraph): void {
  cachedGraphs.delete(key)
  cachedGraphs.set(key, graph)

  while (cachedGraphs.size > CACHE_LIMIT) {
    const oldest = cachedGraphs.keys().next().value

    if (oldest === undefined) {
      break
    }

    cachedGraphs.delete(oldest)
  }
}

/**
 * Checks a graph against the FTS format rules.
 *
 * @param anchors The anchors to check against the FTS format rules.
 *
 * @throws When the graph has a broken link or a cell that points outside the anchor list.
 */
function assertValidAnchorGraph(anchors: readonly GeneratedAnchor[]): void {
  const problems = validateAnchors({ anchors: [...anchors], cellAnchors: cellAnchorsOf(anchors) })

  if (problems.length > 0) {
    throw new Error(
      tr('ui.modules.anchors.anchorGraphCache.theGeneratedAnchorGraphIsInvalidP0', {
        p0: problems.slice(0, 3).join(', '),
      }),
    )
  }
}

/**
 * The graph of one mode from the raw anchors.
 *
 * @param anchors The raw anchors.
 * @param mode The generated mode.
 *
 * @returns The filtered graph with its cell map.
 */
function modeGraphOf(anchors: readonly GeneratedAnchor[], mode: GeneratedAnchorMode): GeneratedAnchorGraph {
  const filtered = filterAnchorGraph(anchors, filterOptionsOf(mode))
  const graph: GeneratedAnchorGraph = {
    anchors: filtered.anchors,
    cellAnchors: cellAnchorsOf(filtered.anchors),
  }

  assertValidAnchorGraph(graph.anchors)

  return graph
}

/**
 * Builds the plan of a local rebuild from one old raw graph.
 *
 * @param base The old raw entry.
 * @param snapshot The new geometry.
 * @param rawOptions The raw settings of the new graph.
 *
 * @returns The plan, or `null` when the edit is not local enough.
 */
function partialPlanWithBase(
  base: RawCacheEntry,
  snapshot: GeometrySnapshot,
  rawOptions: AnchorGeneratorOptions,
): PartialPlan | null {
  if (base.fingerprint === snapshot.fingerprint) {
    return null
  }

  const oldCount = base.polygons.length
  const newCount = snapshot.polygons.length
  const changedLimit = Math.max(32, Math.max(oldCount, newCount) * PARTIAL_MAX_CHANGED_FRACTION)
  const oldChanged = []
  const newChanged = []

  if (oldCount === newCount) {
    for (let index = 0; index < oldCount; index++) {
      if (base.polygons[index].signature !== snapshot.polygons[index].signature) {
        oldChanged.push(index)
        newChanged.push(index)
      }
    }
  } else {
    let prefix = 0

    while (
      prefix < oldCount &&
      prefix < newCount &&
      base.polygons[prefix].signature === snapshot.polygons[prefix].signature
    ) {
      prefix++
    }

    let oldSuffix = oldCount
    let newSuffix = newCount

    while (
      oldSuffix > prefix &&
      newSuffix > prefix &&
      base.polygons[oldSuffix - 1].signature === snapshot.polygons[newSuffix - 1].signature
    ) {
      oldSuffix--
      newSuffix--
    }

    for (let index = prefix; index < oldSuffix; index++) {
      oldChanged.push(index)
    }

    for (let index = prefix; index < newSuffix; index++) {
      newChanged.push(index)
    }
  }

  if (
    (oldChanged.length === 0 && newChanged.length === 0) ||
    Math.max(oldChanged.length, newChanged.length) > changedLimit
  ) {
    return null
  }

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY

  for (const index of oldChanged) {
    const box = base.polygons[index]
    minX = Math.min(minX, box.minX)
    maxX = Math.max(maxX, box.maxX)
    minZ = Math.min(minZ, box.minZ)
    maxZ = Math.max(maxZ, box.maxZ)
  }

  for (const index of newChanged) {
    const box = snapshot.polygons[index]
    minX = Math.min(minX, box.minX)
    maxX = Math.max(maxX, box.maxX)
    minZ = Math.min(minZ, box.minZ)
    maxZ = Math.max(maxZ, box.maxZ)
  }

  const dirty = { minX, maxX, minZ, maxZ }
  const levelBounds = unionBoundsOf(base.bounds, snapshot.bounds)
  const core = expandedBoundsOf(dirty, PARTIAL_CORE_MARGIN, levelBounds)
  const window = expandedBoundsOf(core, PARTIAL_WINDOW_MARGIN, levelBounds)
  const levelArea = areaOfBounds(levelBounds)
  const windowArea = areaOfBounds(window)

  if (levelArea <= 0 || windowArea / levelArea > PARTIAL_MAX_WINDOW_FRACTION) {
    return null
  }

  return {
    base,
    core,
    window,
    windowOptions: {
      ...rawOptions,
      minX: window.minX,
      maxX: window.maxX,
      minZ: window.minZ,
      maxZ: window.maxZ,
    },
  }
}

/**
 * Finds a raw graph the new geometry can be rebuilt from.
 *
 * @param snapshot The new geometry.
 * @param optionsKey The raw settings key.
 * @param rawOptions The raw settings.
 *
 * @returns The plan, or `null` when no old graph is close enough.
 */
function partialPlanOf(
  snapshot: GeometrySnapshot,
  optionsKey: string,
  rawOptions: AnchorGeneratorOptions,
): PartialPlan | null {
  for (const base of cachedRawGraphs.values().toArray().toReversed()) {
    if (base.optionsKey !== optionsKey) {
      continue
    }

    const plan = partialPlanWithBase(base, snapshot, rawOptions)

    if (plan !== null) {
      return plan
    }
  }

  return null
}

/**
 * Merges a regenerated window into an old raw graph.
 *
 * @remarks
 * All anchors of the core are replaced. The anchors of the untouched margin keep their links. A link that touches a
 * core anchor is rebuilt from the window, whose margin is wider than the link distance (200), so the window contains
 * every possible partner of a core anchor. A link whose two endpoints are outside the core is kept: the changed
 * geometry is at least the core margin away from it, so its line cannot have changed.
 *
 * @param baseAnchors The old raw anchors.
 * @param windowAnchors The anchors of the new window.
 * @param core The core rectangle to replace.
 *
 * @returns The merged raw anchors.
 */
function mergePartialRawAnchors(
  baseAnchors: readonly GeneratedAnchor[],
  windowAnchors: readonly GeneratedAnchor[],
  core: Bounds,
): GeneratedAnchor[] {
  const retained = baseAnchors.filter((anchor) => {
    return !inBounds(anchor.position, core)
  })
  const newCore = windowAnchors.filter((anchor) => {
    return inBounds(anchor.position, core)
  })
  const newCoreKeys = new Set(
    newCore.map((anchor) => {
      return positionKeyOf(anchor.position)
    }),
  )
  const merged: GeneratedAnchor[] = []
  const indexByKey = new Map<string, number>()

  for (const anchor of [...retained, ...newCore]) {
    const key = positionKeyOf(anchor.position)

    if (indexByKey.has(key)) {
      continue
    }

    indexByKey.set(key, merged.length)
    merged.push(anchor)
  }

  const edges = new Set<string>()
  function addEdge(one: string, other: string): void {
    if (one === other) {
      return
    }

    if (one < other) {
      edges.add(`${one}|${other}`)
    } else {
      edges.add(`${other}|${one}`)
    }
  }

  for (const [index, anchor] of baseAnchors.entries()) {
    if (inBounds(anchor.position, core)) {
      continue
    }

    for (const linkedIndex of anchor.linkedAnchors) {
      if (linkedIndex <= index) {
        continue
      }

      const other = baseAnchors[linkedIndex]

      if (inBounds(other.position, core)) {
        continue
      }

      addEdge(positionKeyOf(anchor.position), positionKeyOf(other.position))
    }
  }

  for (const [index, anchor] of windowAnchors.entries()) {
    const key = positionKeyOf(anchor.position)

    for (const linkedIndex of anchor.linkedAnchors) {
      if (linkedIndex <= index) {
        continue
      }

      const otherKey = positionKeyOf(windowAnchors[linkedIndex].position)

      if (!newCoreKeys.has(key) && !newCoreKeys.has(otherKey)) {
        continue
      }

      if (!indexByKey.has(key) || !indexByKey.has(otherKey)) {
        continue
      }

      addEdge(key, otherKey)
    }
  }

  const linkedAnchors = merged.map(() => {
    return [] as number[]
  })

  for (const edge of edges) {
    const [one, other] = edge.split('|', 2)
    const oneIndex = indexByKey.get(one)
    const otherIndex = indexByKey.get(other)

    if (oneIndex === undefined || otherIndex === undefined) {
      continue
    }

    linkedAnchors[oneIndex].push(otherIndex)
    linkedAnchors[otherIndex].push(oneIndex)
  }

  return merged.map((anchor, index) => {
    return {
      ...anchor,
      linkedAnchors: linkedAnchors[index].toSorted((a, b) => {
        return a - b
      }),
    }
  })
}

/**
 * Builds the raw graph of a geometry synchronously.
 *
 * @param polygons The polygons of the level.
 * @param snapshot The geometry snapshot.
 * @param mode The requested mode.
 *
 * @returns The raw anchors before the component filters.
 */
function rawAnchorsOfNow(
  polygons: readonly ArxPolygon[],
  snapshot: GeometrySnapshot,
  mode: GeneratedAnchorMode,
): readonly GeneratedAnchor[] {
  const rawOptions = rawOptionsOf(mode)
  const optionsKey = optionSignatureOf(rawOptions)
  const rawKey = rawCacheKeyOf(snapshot, optionsKey)
  const cached = cachedRawGraphOf(rawKey)

  if (cached !== undefined) {
    return cached.anchors
  }

  const plan = partialPlanOf(snapshot, optionsKey, rawOptions)
  let anchors: GeneratedAnchor[] | undefined

  if (plan !== null) {
    try {
      const windowGraph = generateAnchorGraphNow(polygons, plan.windowOptions)
      anchors = mergePartialRawAnchors(plan.base.anchors, windowGraph.anchors, plan.core)
      assertValidAnchorGraph(anchors)
      buildStatistics.partial++
    } catch {
      anchors = undefined
    }
  }

  if (anchors === undefined) {
    anchors = generateAnchorGraphNow(polygons, rawOptions).anchors
    buildStatistics.full++
  }

  rememberRawGraph(rawKey, {
    optionsKey,
    fingerprint: snapshot.fingerprint,
    polygons: snapshot.polygons,
    bounds: snapshot.bounds,
    anchors,
  })

  return anchors
}

/**
 * Builds the raw graph of a geometry in a worker.
 *
 * @param polygons The polygons of the level.
 * @param snapshot The geometry snapshot.
 * @param mode The requested mode.
 *
 * @returns The raw anchors before the component filters.
 */
async function rawAnchorsOf(
  polygons: readonly ArxPolygon[],
  snapshot: GeometrySnapshot,
  mode: GeneratedAnchorMode,
): Promise<readonly GeneratedAnchor[]> {
  const rawOptions = rawOptionsOf(mode)
  const optionsKey = optionSignatureOf(rawOptions)
  const rawKey = rawCacheKeyOf(snapshot, optionsKey)
  const cached = cachedRawGraphOf(rawKey)

  if (cached !== undefined) {
    return cached.anchors
  }

  const pending = pendingRawGraphs.get(rawKey)

  if (pending !== undefined) {
    return await pending
  }

  const generation = (async (): Promise<GeneratedAnchor[]> => {
    const plan = partialPlanOf(snapshot, optionsKey, rawOptions)
    let anchors: GeneratedAnchor[] | undefined

    if (plan !== null) {
      try {
        const windowGraph = await generateAnchorGraph(polygons, plan.windowOptions)
        anchors = mergePartialRawAnchors(plan.base.anchors, windowGraph.anchors, plan.core)
        assertValidAnchorGraph(anchors)
        buildStatistics.partial++
      } catch {
        anchors = undefined
      }
    }

    if (anchors === undefined) {
      const fullGraph = await generateAnchorGraph(polygons, rawOptions)
      anchors = fullGraph.anchors
      buildStatistics.full++
    }

    rememberRawGraph(rawKey, {
      optionsKey,
      fingerprint: snapshot.fingerprint,
      polygons: snapshot.polygons,
      bounds: snapshot.bounds,
      anchors,
    })

    return anchors
  })()

  pendingRawGraphs.set(rawKey, generation)

  try {
    return await generation
  } finally {
    pendingRawGraphs.delete(rawKey)
  }
}

/**
 * Generates the graph of a mesh on the calling thread, or returns the cached one.
 *
 * @param polygons The polygons the graph is generated for.
 * @param mode The generated anchor mode.
 *
 * @returns The generated graph.
 */
export function anchorGraphOfNow(polygons: readonly ArxPolygon[], mode: GeneratedAnchorMode): GeneratedAnchorGraph {
  const snapshot = anchorGeometrySnapshotOf(polygons)
  const key = modeCacheKeyOf(snapshot, mode)
  const cached = cachedGraphOf(key)

  if (cached !== undefined) {
    return cached
  }

  const rawAnchors = rawAnchorsOfNow(polygons, snapshot, mode)
  const graph = modeGraphOf(rawAnchors, mode)

  rememberGraph(key, graph)

  return graph
}

/**
 * Generates the graph of a mesh in a worker, or returns the cached one.
 *
 * @param polygons The polygons the graph is generated for.
 * @param mode The generated anchor mode.
 *
 * @returns The generated graph.
 */
export async function anchorGraphOf(
  polygons: readonly ArxPolygon[],
  mode: GeneratedAnchorMode,
): Promise<GeneratedAnchorGraph> {
  const snapshot = anchorGeometrySnapshotOf(polygons)
  const key = modeCacheKeyOf(snapshot, mode)
  const cached = cachedGraphOf(key)

  if (cached !== undefined) {
    return cached
  }

  const pending = pendingGraphs.get(key)

  if (pending !== undefined) {
    return await pending
  }

  const generation = (async (): Promise<GeneratedAnchorGraph> => {
    const rawAnchors = await rawAnchorsOf(polygons, snapshot, mode)
    const graph = modeGraphOf(rawAnchors, mode)
    rememberGraph(key, graph)
    return graph
  })()

  pendingGraphs.set(key, generation)

  try {
    return await generation
  } finally {
    pendingGraphs.delete(key)
  }
}

/**
 * Drops every cached graph and resets the build statistics.
 */
export function clearAnchorGraphCache(): void {
  cachedGraphs.clear()
  pendingGraphs.clear()
  cachedRawGraphs.clear()
  pendingRawGraphs.clear()
  buildStatistics.full = 0
  buildStatistics.partial = 0
}
