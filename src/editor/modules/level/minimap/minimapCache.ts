import type { ArxPolygon } from 'arx-convert/types'
import { activeVertexCountOf, boundsOfPolygonsOf, type MinimapBounds } from './minimap.ts'
import { generatedMinimapOf, type GeneratedMinimap, type GeneratedMinimapOptions } from './minimapGenerate.ts'

/**
 * The largest number of generated maps the cache keeps.
 *
 * @remarks
 * One map per mesh state is enough for the usual comparison of the sources; the spare slots keep the bitmap of a few
 * undos, so stepping back to an earlier mesh does not draw it again. A big level is a few megabytes of bitmap, so the
 * cache is kept small.
 */
const CACHE_LIMIT = 4

/**
 * The first hash seed of the mesh fingerprint.
 */
const HASH_FIRST = 2_166_136_261

/**
 * The second hash seed of the mesh fingerprint.
 */
const HASH_SECOND = 2_654_435_769

/**
 * The multipliers of the two hashes.
 */
const HASH_PRIME_FIRST = 16_777_619
const HASH_PRIME_SECOND = 2_246_822_519
const HASH_PRIME_THIRD = 3_266_489_917

/**
 * Formats a 32 bit hash as eight hexadecimal digits.
 *
 * @param value The hash to format.
 *
 * @returns The fixed width hexadecimal text.
 */
function hexOf(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0')
}

/**
 * Hashes the numbers that describe a mesh.
 *
 * @remarks
 * Two independent 32 bit hashes run side by side, and the numbers go in through their exact 64 bit floating point
 * bits: the mesh state is compared without a tolerance. A key is 64 bits wide, so a collision is not a practical risk
 * in a session; and the cache only holds bitmaps, so it can never change the level itself.
 */
class MeshHasher {
  /**
   * The first running hash.
   */
  private first = HASH_FIRST

  /**
   * The second running hash.
   */
  private second = HASH_SECOND

  /**
   * The bits of the last number.
   */
  private readonly floats: Float64Array

  /**
   * The two 32 bit words of {@link floats}.
   */
  private readonly words: Uint32Array

  /**
   * Builds a hasher over the numbers of a mesh.
   */
  constructor() {
    const buffer = new ArrayBuffer(8)

    this.floats = new Float64Array(buffer)
    this.words = new Uint32Array(buffer)
  }

  /**
   * Mixes one number into both hashes.
   *
   * @param value The number to mix.
   */
  mix(value: number): void {
    this.floats[0] = value
    const low = this.words[0] ?? 0
    const high = this.words[1] ?? 0

    this.first = Math.imul(this.first ^ low, HASH_PRIME_FIRST)
    this.first = Math.imul(this.first ^ high, HASH_PRIME_FIRST)
    this.second = Math.imul(this.second ^ high, HASH_PRIME_SECOND)
    this.second = Math.imul(this.second ^ low, HASH_PRIME_THIRD)
  }

  /**
   * Reads the fingerprint of the numbers mixed so far.
   *
   * @returns The two hashes as a key.
   */
  read(): string {
    return `${hexOf(this.first)}-${hexOf(this.second)}`
  }
}

/**
 * Computes the fingerprint of a mesh the minimap is drawn from.
 *
 * @remarks
 * Only what the drawing reads goes in: the active vertex positions, the normals and the quad flags of every polygon,
 * in the order of the mesh, plus the bounds of the mesh the bitmap is anchored to. The padding slot of a triangle is
 * not read, so it stays out too. Textures, rooms, lights and the rest of the level stay out, except that a face which
 * changes to or from a texture the map hides leaves or joins the list, so an edit that changes none of the shapes keeps
 * the cached bitmap.
 *
 * @param polygons The polygons of the mesh, in the order of the mesh.
 * @param bounds The world bounds the bitmap covers.
 *
 * @returns The fingerprint of the drawing inputs.
 */
function meshKeyOf(polygons: readonly ArxPolygon[], bounds: MinimapBounds): string {
  const hasher = new MeshHasher()

  hasher.mix(polygons.length)
  hasher.mix(bounds.minX)
  hasher.mix(bounds.maxX)
  hasher.mix(bounds.minZ)
  hasher.mix(bounds.maxZ)

  for (const polygon of polygons) {
    const count = activeVertexCountOf(polygon)

    hasher.mix(polygon.flags)
    hasher.mix(count)

    for (let index = 0; index < count; index = index + 1) {
      const vertex = polygon.vertices[index]

      if (vertex !== undefined) {
        hasher.mix(vertex.x)
        hasher.mix(vertex.y)
        hasher.mix(vertex.z)
      }
    }

    hasher.mix(polygon.norm.x)
    hasher.mix(polygon.norm.y)
    hasher.mix(polygon.norm.z)
  }

  return hasher.read()
}

/**
 * The generated maps of the session, by the fingerprint of their mesh.
 */
const cache = new Map<string, GeneratedMinimap>()

/**
 * Drops the oldest map when the cache grew past its limit.
 */
function trimCache(): void {
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value

    if (oldest === undefined) {
      return
    }

    cache.delete(oldest)
  }
}

/**
 * Reads a generated minimap, drawing it only when the mesh changed.
 *
 * @remarks
 * The result is the same immutable bitmap for the same drawing inputs: the source switch of the widget (Game map,
 * Level map, Generated map), the export, and stepping back to an earlier mesh all reuse the cached bytes. The key is
 * the geometry itself and not the history counter, so an edit of a texture, a light, a room or an entity leaves the
 * bitmap alone; a moved, added, removed, re-hidden or re-shaped face makes a new one. The cache lies in the module, so
 * the widget and the export share it.
 *
 * @param polygons The polygons of the mesh, in the order of the mesh.
 * @param options The bounds of the mesh the bitmap is anchored to, when the caller has them.
 *
 * @returns The bitmap and its size, or `undefined` when the mesh has no polygon.
 */
export function cachedGeneratedMinimapOf(
  polygons: readonly ArxPolygon[],
  options: GeneratedMinimapOptions = {},
): GeneratedMinimap | undefined {
  if (polygons.length === 0) {
    return undefined
  }

  let bounds: MinimapBounds | undefined

  if (options.bounds === undefined) {
    bounds = boundsOfPolygonsOf(polygons)
  } else {
    bounds = { ...options.bounds }
  }

  if (bounds === undefined) {
    return undefined
  }

  const key = meshKeyOf(polygons, bounds)
  const cached = cache.get(key)

  if (cached !== undefined) {
    cache.delete(key)
    cache.set(key, cached)

    return cached
  }

  const minimap = generatedMinimapOf(polygons, { bounds })

  if (minimap === undefined) {
    return undefined
  }

  cache.set(key, minimap)
  trimCache()

  return minimap
}
