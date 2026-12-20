import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  anchorGeometryFingerprintOf,
  anchorGraphBuildStatistics,
  anchorGraphOf,
  anchorGraphOfNow,
  clearAnchorGraphCache,
} from '../../../../src/editor/modules/anchors/anchorGraphCache.ts'
import {
  createBlankLevelFiles,
  FLAT_PRESET,
  FLAT_ROOMS_SOURCE,
} from '../../../../src/editor/modules/level/blankLevel.ts'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../src/generator/Settings.ts'

/**
 * Builds the Flat level (an 11×11 floor) as a map.
 *
 * @returns The map, ready to be cached.
 */
function flatMap(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

/**
 * Builds a large flat level, so a local edit leaves most of the graph outside the rebuilt window.
 *
 * @returns The map of the large floor.
 */
function largeMap(): ArxMap {
  const source = FLAT_ROOMS_SOURCE.replace('1100 500 1100', '3000 500 3000')
  const files = createBlankLevelFiles({ name: 'Large', source })

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

/**
 * The positions and links of a generated graph, independent of the anchor order.
 */
type GraphShape = {
  readonly positions: Set<string>
  readonly edges: Set<string>
}

/**
 * The key of an anchor position for the graph comparison.
 *
 * @param position The anchor position.
 * @param position.x The x coordinate of the anchor.
 * @param position.y The y coordinate of the anchor.
 * @param position.z The z coordinate of the anchor.
 * @returns The key the graph comparison uses for the anchor.
 */
function positionKeyOf(position: { readonly x: number; readonly y: number; readonly z: number }): string {
  return `${position.x.toFixed(3)},${position.y.toFixed(3)},${position.z.toFixed(3)}`
}

/**
 * Reads the shape of a generated graph for a comparison that does not depend on the anchor order.
 *
 * @param graph The generated graph.
 *
 * @returns The position and edge sets of the graph.
 */
function graphShapeOf(graph: ReturnType<typeof anchorGraphOfNow>): GraphShape {
  const positions = new Set(
    graph.anchors.map((anchor) => {
      return positionKeyOf(anchor.position)
    }),
  )
  const edges = new Set<string>()

  for (const [index, anchor] of graph.anchors.entries()) {
    for (const linkedIndex of anchor.linkedAnchors) {
      if (linkedIndex <= index) {
        continue
      }

      const one = positionKeyOf(anchor.position)
      const other = positionKeyOf(graph.anchors[linkedIndex].position)

      if (one < other) {
        edges.add(`${one}|${other}`)
      } else {
        edges.add(`${other}|${one}`)
      }
    }
  }

  return { positions, edges }
}

/**
 * Tells whether two graph shapes have the same anchors and links.
 *
 * @param one The first shape.
 * @param other The second shape.
 *
 * @returns True when both sets are equal.
 */
function sameShapeOf(one: GraphShape, other: GraphShape): boolean {
  return (
    one.positions.size === other.positions.size &&
    [...one.positions].every((key) => {
      return other.positions.has(key)
    }) &&
    one.edges.size === other.edges.size &&
    [...one.edges].every((key) => {
      return other.edges.has(key)
    })
  )
}

beforeEach(() => {
  clearAnchorGraphCache()
})

void describe('the geometry fingerprint', () => {
  void it('ignores the fields the generator does not read, and follows the mesh fields it does', () => {
    const map = flatMap()
    const polygons = map.visiblePolygons
    const polygon = polygons[0]
    const vertex = polygon?.vertices[0]

    if (polygon === undefined || vertex === undefined) {
      throw new Error('The flat level has no face.')
    }

    const before = anchorGeometryFingerprintOf(polygons)

    polygon.room = polygon.room + 1

    assert.equal(anchorGeometryFingerprintOf(polygons), before)

    vertex.x = vertex.x + 10

    assert.notEqual(anchorGeometryFingerprintOf(polygons), before)

    polygon.flags = polygon.flags + 1

    assert.notEqual(anchorGeometryFingerprintOf(polygons), before)
  })
})

void describe('the anchor graph cache', () => {
  void it('reuses the graph of a mode and keeps the modes apart', () => {
    const polygons = flatMap().visiblePolygons
    const keepAll = anchorGraphOfNow(polygons, 'keep-all')
    const connected = anchorGraphOfNow(polygons, 'keep-connected')

    assert.notEqual(connected, keepAll)
    assert.equal(anchorGraphOfNow(polygons, 'keep-all'), keepAll)
    assert.equal(anchorGraphOfNow(polygons, 'keep-connected'), connected)
  })

  void it('keeps the graph while only the room changes, and regenerates when the flags or the mesh change', () => {
    const polygons = flatMap().visiblePolygons
    const polygon = polygons[0]
    const vertex = polygon?.vertices[0]

    if (polygon === undefined || vertex === undefined) {
      throw new Error('The flat level has no face.')
    }

    const first = anchorGraphOfNow(polygons, 'keep-all')

    polygon.room = polygon.room + 1

    assert.equal(anchorGraphOfNow(polygons, 'keep-all'), first)

    polygon.flags = polygon.flags + 1

    const second = anchorGraphOfNow(polygons, 'keep-all')

    assert.notEqual(second, first)

    vertex.x = vertex.x + 10

    assert.notEqual(anchorGraphOfNow(polygons, 'keep-all'), second)
  })

  void it('rebuilds only a local window after a small edit and matches the full graph', () => {
    const polygons = largeMap().visiblePolygons
    const modes = ['keep-all', 'keep-connected', 'drop-small', 'largest'] as const
    const oldGraph = anchorGraphOfNow(polygons, 'keep-all')
    let centerAnchor: (typeof oldGraph.anchors)[number] | undefined
    let centerDistance = Number.POSITIVE_INFINITY

    for (const anchor of oldGraph.anchors) {
      const distance = Math.hypot(anchor.position.x - 6000, anchor.position.z - 6000)

      if (distance < centerDistance) {
        centerDistance = distance
        centerAnchor = anchor
      }
    }

    if (centerAnchor === undefined) {
      throw new Error('The large level has no anchor near its center.')
    }

    let changed = 0

    for (const polygon of polygons) {
      if (polygon.norm.y >= -0.8) {
        continue
      }

      const centerX =
        polygon.vertices.reduce((sum, vertex) => {
          return sum + vertex.x
        }, 0) / polygon.vertices.length
      const centerZ =
        polygon.vertices.reduce((sum, vertex) => {
          return sum + vertex.z
        }, 0) / polygon.vertices.length

      if (Math.hypot(centerX - centerAnchor.position.x, centerZ - centerAnchor.position.z) <= 250) {
        polygon.flags = polygon.flags | (1 << 18)
        changed++
      }
    }

    assert.ok(changed > 0)
    assert.equal(anchorGraphBuildStatistics().full, 1)

    const partialGraphs = modes.map((mode) => {
      return anchorGraphOfNow(polygons, mode)
    })

    assert.deepEqual(anchorGraphBuildStatistics(), { full: 1, partial: 1 })

    clearAnchorGraphCache()

    const fullGraphs = modes.map((mode) => {
      return anchorGraphOfNow(polygons, mode)
    })

    assert.deepEqual(anchorGraphBuildStatistics(), { full: 1, partial: 0 })

    assert.deepEqual(
      modes.map((_mode, index) => {
        return sameShapeOf(graphShapeOf(partialGraphs[index]), graphShapeOf(fullGraphs[index]))
      }),
      modes.map(() => {
        return true
      }),
    )

    assert.equal(sameShapeOf(graphShapeOf(oldGraph), graphShapeOf(fullGraphs[0])), false)
  })

  void it('rebuilds a small polygon removal locally and matches the full graph', () => {
    const polygons = [...largeMap().visiblePolygons]
    const oldGraph = anchorGraphOfNow(polygons, 'keep-all')
    let centerAnchor: (typeof oldGraph.anchors)[number] | undefined
    let centerDistance = Number.POSITIVE_INFINITY

    for (const anchor of oldGraph.anchors) {
      const distance = Math.hypot(anchor.position.x - 6000, anchor.position.z - 6000)

      if (distance < centerDistance) {
        centerDistance = distance
        centerAnchor = anchor
      }
    }

    if (centerAnchor === undefined) {
      throw new Error('The large level has no anchor near its center.')
    }

    let removed = 0

    for (let index = polygons.length - 1; index >= 0; index--) {
      const polygon = polygons[index]

      if (polygon.norm.y >= -0.8) {
        continue
      }

      const centerX =
        polygon.vertices.reduce((sum, vertex) => {
          return sum + vertex.x
        }, 0) / polygon.vertices.length
      const centerZ =
        polygon.vertices.reduce((sum, vertex) => {
          return sum + vertex.z
        }, 0) / polygon.vertices.length

      if (Math.hypot(centerX - centerAnchor.position.x, centerZ - centerAnchor.position.z) <= 150) {
        polygons.splice(index, 1)
        removed++
      }
    }

    assert.ok(removed > 0)

    const partial = anchorGraphOfNow(polygons, 'keep-all')

    assert.deepEqual(anchorGraphBuildStatistics(), { full: 1, partial: 1 })

    clearAnchorGraphCache()

    const full = anchorGraphOfNow(polygons, 'keep-all')

    assert.deepEqual(anchorGraphBuildStatistics(), { full: 1, partial: 0 })
    assert.equal(sameShapeOf(graphShapeOf(partial), graphShapeOf(full)), true)
    assert.equal(sameShapeOf(graphShapeOf(oldGraph), graphShapeOf(full)), false)
  })

  void it('shares one generation between two callers of the same geometry and mode', async () => {
    const polygons = flatMap().visiblePolygons
    const [first, second] = await Promise.all([
      anchorGraphOf(polygons, 'keep-all'),
      anchorGraphOf(polygons, 'keep-all'),
    ])

    assert.equal(second, first)
    assert.equal(await anchorGraphOf(polygons, 'keep-all'), first)
  })
})
