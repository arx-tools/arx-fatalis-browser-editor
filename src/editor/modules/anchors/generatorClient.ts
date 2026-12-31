import type { ArxPolygon } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import {
  generateAnchors,
  validateAnchors,
  type AnchorGeneratorOptions,
  type GeneratedAnchor,
} from '../../../generator/anchor-generator.js'
import type { AnchorWorkerRequest, AnchorWorkerResponse } from '../../../generator/anchor-worker.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * A generated anchor graph, in the shape the FTS export and the overlay read.
 */
export type GeneratedAnchorGraph = {
  /**
   * The anchors of the graph, in the order the FTS writes them.
   */
  readonly anchors: GeneratedAnchor[]
  /**
   * The anchor indices of every cell, keyed by `cellY * 160 + cellX`.
   */
  readonly cellAnchors: Map<number, number[]>
}

/**
 * Reads one polygon into the flat typed arrays the worker takes.
 *
 * @param polygon The polygon to read.
 * @param index Where the polygon stands in the buffers.
 * @param request The request whose buffers are written.
 */
function writePolygonAttributes(polygon: ArxPolygon, index: number, request: AnchorWorkerRequest): void {
  const { positions, normals, flags, areas } = request
  let usedVertices = 3

  if (isQuad(polygon)) {
    usedVertices = 4
  }

  const vertexOffset = index * 12
  const normalOffset = index * 3

  for (let vertex = 0; vertex < 4; vertex++) {
    // A triangle repeats its last vertex in the fourth slot, the generator ignores it.
    const source = polygon.vertices[Math.min(vertex, usedVertices - 1)]
    const vertexStride = vertex * 3
    const vertexBase = vertexOffset + vertexStride
    positions[vertexBase] = source.x
    positions[vertexBase + 1] = source.y
    positions[vertexBase + 2] = source.z
  }

  normals[normalOffset] = polygon.norm.x
  normals[normalOffset + 1] = polygon.norm.y
  normals[normalOffset + 2] = polygon.norm.z
  flags[index] = polygon.flags
  areas[index] = polygon.area ?? 0
}

/**
 * Builds the message of the anchor worker from the polygons.
 *
 * @param polygons The polygons of the level.
 * @param options The generator options.
 *
 * @returns The flat buffers and the options of the worker.
 */
function workerRequestOf(polygons: readonly ArxPolygon[], options: AnchorGeneratorOptions): AnchorWorkerRequest {
  const positions = new Float32Array(polygons.length * 12)
  const normals = new Float32Array(polygons.length * 3)
  const flags = new Uint32Array(polygons.length)
  const areas = new Float32Array(polygons.length)

  const request: AnchorWorkerRequest = { positions, normals, flags, areas, options }

  for (const [index, polygon] of polygons.entries()) {
    writePolygonAttributes(polygon, index, request)
  }

  return request
}

/**
 * Checks a generated graph against the FTS format rules.
 *
 * @param graph The generated graph.
 *
 * @throws When the graph has a broken link or a cell that points outside the anchor list.
 */
function assertValidAnchorGraph(graph: GeneratedAnchorGraph): void {
  const problems = validateAnchors(graph)

  if (problems.length > 0) {
    throw new Error(
      tr('ui.modules.anchors.generatorClient.theGeneratedAnchorGraphIsInvalidP0', {
        p0: problems.slice(0, 3).join(', '),
      }),
    )
  }
}

/**
 * Generates the anchor graph of a list of polygons, on the calling thread.
 *
 * @remarks
 * The editor uses this only for the synchronous file builder and for tests, where no worker exists. The user-facing
 * export and the overlay use {@link generateAnchorGraph}, which runs the same generator in a worker.
 *
 * @param polygons The polygons the graph is generated for.
 * @param options The generator options.
 *
 * @returns The generated graph.
 */
export function generateAnchorGraphNow(
  polygons: readonly ArxPolygon[],
  options: AnchorGeneratorOptions = {},
): GeneratedAnchorGraph {
  const result = generateAnchors(polygons, options)
  const graph: GeneratedAnchorGraph = {
    anchors: result.anchors,
    cellAnchors: result.cellAnchors,
  }

  assertValidAnchorGraph(graph)

  return graph
}

/**
 * Generates the anchor graph of a list of polygons in a worker.
 *
 * @remarks
 * The generation takes seconds on a real level, so the editor runs it off the main thread. When no worker exists (the
 * node unit tests), the same generator runs synchronously. The result is validated before it is handed to the caller,
 * the same way the old editor checked it before writing the file.
 *
 * @param polygons The polygons the graph is generated for.
 * @param options The generator options.
 *
 * @returns The generated graph.
 */
export async function generateAnchorGraph(
  polygons: readonly ArxPolygon[],
  options: AnchorGeneratorOptions = {},
): Promise<GeneratedAnchorGraph> {
  if (typeof Worker === 'undefined') {
    return generateAnchorGraphNow(polygons, options)
  }

  const request = workerRequestOf(polygons, options)

  return await new Promise<GeneratedAnchorGraph>((resolve, reject) => {
    const worker = new Worker(new URL('../../../generator/anchor-worker.ts', import.meta.url), { type: 'module' })

    worker.addEventListener('message', (event: MessageEvent<AnchorWorkerResponse>) => {
      worker.terminate()

      if (!event.data.ok) {
        reject(new Error(event.data.message))

        return
      }

      try {
        const graph: GeneratedAnchorGraph = {
          anchors: event.data.anchors,
          cellAnchors: new Map(event.data.cellAnchors),
        }

        assertValidAnchorGraph(graph)
        resolve(graph)
      } catch (error) {
        if (error instanceof Error) {
          reject(error)
        } else {
          reject(new Error(tr('tools.anchorInvalid')))
        }
      }
    })

    worker.addEventListener('error', (event) => {
      worker.terminate()
      let message = tr('ui.modules.anchors.generatorClient.theAnchorWorkerFailed')

      if (event.message !== '') {
        message = event.message
      }

      reject(new Error(message))
    })

    worker.postMessage(request)
  })
}
