import type { ArxPolygon } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import { ANCHOR_GENERATOR_VERSION, type AnchorGeneratorOptions } from '../../../generator/anchor-generator.js'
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
    throw new Error(`The anchor mode ${mode} has no generator settings.`)
  }

  return options
}

/**
 * The generated graphs of the session, from least to most recently used.
 */
const cachedGraphs = new Map<string, GeneratedAnchorGraph>()

/**
 * The generations that are still running, so a second request for the same key waits for the first.
 */
const pendingGraphs = new Map<string, Promise<GeneratedAnchorGraph>>()

/**
 * The key of a graph: the generator version, the mode and the geometry of the mesh.
 *
 * @param polygons The polygons the graph is generated for.
 * @param mode The generated anchor mode.
 *
 * @returns The key of the cache entry.
 */
function cacheKeyOf(polygons: readonly ArxPolygon[], mode: GeneratedAnchorMode): string {
  return `${ANCHOR_GENERATOR_VERSION}:${mode}:${anchorGeometryFingerprintOf(polygons)}`
}

/**
 * Looks a graph up and marks it as the most recently used.
 *
 * @param key The cache entry to look for.
 *
 * @returns The cached graph, or `undefined` when it is not cached.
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
 * Puts a graph into the cache and drops the oldest entry when it is full.
 *
 * @param key The cache entry the graph belongs to.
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
 * Generates the graph of a mesh on the calling thread, or returns the cached one.
 *
 * @remarks
 * The synchronous export builder and the tests run without a worker, so they use this path. The user-facing export and
 * the overlay use {@link anchorGraphOf}, which goes through the worker in the browser. Both paths share the same cache,
 * so a graph the overlay already made is reused by the export and the other way around.
 *
 * @param polygons The polygons the graph is generated for.
 * @param mode The generated anchor mode.
 *
 * @returns The generated graph.
 */
export function anchorGraphOfNow(polygons: readonly ArxPolygon[], mode: GeneratedAnchorMode): GeneratedAnchorGraph {
  const key = cacheKeyOf(polygons, mode)
  const cached = cachedGraphOf(key)

  if (cached !== undefined) {
    return cached
  }

  const graph = generateAnchorGraphNow(polygons, generatorOptionsOf(mode))

  rememberGraph(key, graph)

  return graph
}

/**
 * Generates the graph of a mesh in a worker, or returns the cached one.
 *
 * @remarks
 * The overlay and the archive export share this path. A second request for the same geometry and mode joins the
 * generation that is already running instead of starting another worker. The fingerprint makes a cache hit purely a
 * decision of the mesh: the overlay switch and the export dialog can call it as often as they like.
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
  const key = cacheKeyOf(polygons, mode)
  const cached = cachedGraphOf(key)

  if (cached !== undefined) {
    return cached
  }

  const pending = pendingGraphs.get(key)

  if (pending !== undefined) {
    return await pending
  }

  const generation = generateAnchorGraph(polygons, generatorOptionsOf(mode))

  pendingGraphs.set(key, generation)

  try {
    const graph = await generation

    rememberGraph(key, graph)

    return graph
  } finally {
    pendingGraphs.delete(key)
  }
}

/**
 * Drops every cached graph.
 *
 * @remarks
 * The tests use it to start from an empty cache. A level switch does not need it: the fingerprint and the version are
 * part of every key, and the cache limit drops the oldest graphs of the session.
 */
export function clearAnchorGraphCache(): void {
  cachedGraphs.clear()
  pendingGraphs.clear()
}
