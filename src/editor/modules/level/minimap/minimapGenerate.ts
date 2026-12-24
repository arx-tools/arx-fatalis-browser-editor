import type { ArxPolygon } from 'arx-convert/types'
import { polygonFillTriangles } from '../../../../generator/polygons.ts'
import {
  MINIMAP_GRID_PIXELS,
  MINIMAP_PIXELS_PER_METER,
  activeVertexCountOf,
  boundsOfPolygonsOf,
  type MinimapBounds,
} from './minimap.ts'

/**
 * A colour of the raster.
 */
type Rgb = {
  readonly red: number
  readonly green: number
  readonly blue: number
}

/**
 * A point of the raster, in pixels.
 */
type Point = {
  readonly x: number
  readonly y: number
}

/**
 * A point of the world, on the X and Z axes.
 */
type WorldPoint = {
  readonly x: number
  readonly z: number
}

/**
 * The height range the colours are shaded over.
 */
type HeightRange = {
  readonly min: number
  readonly max: number
}

/**
 * A floor polygon with its average height.
 */
type FloorRecord = {
  readonly polygon: ArxPolygon
  readonly height: number
}

/**
 * A generated minimap and what it covers.
 */
export type GeneratedMinimap = {
  /**
   * The bytes of the 24 bit bitmap.
   */
  readonly bytes: ArrayBuffer
  /**
   * The width of the bitmap in pixels.
   */
  readonly width: number
  /**
   * The height of the bitmap in pixels.
   */
  readonly height: number
  /**
   * The world bounds the bitmap covers.
   */
  readonly bounds: MinimapBounds
}

/**
 * The options of the minimap generation.
 */
export type GeneratedMinimapOptions = {
  /**
   * The world bounds of the mesh, when the caller has them.
   *
   * @remarks
   * The bitmap always covers at least the 160 meter grid anchored at the minimum X and the maximum Z of these bounds;
   * the mesh may be smaller, and then the rest of the grid is background. A mesh larger than the grid grows the bitmap.
   */
  readonly bounds?: MinimapBounds
}

/**
 * How many subpixels one pixel of the bitmap is rendered from.
 */
const SUPERSAMPLE = 4

/**
 * The pixels of a world unit at the four pixels per meter of the engine.
 */
const PIXEL_SCALE = MINIMAP_PIXELS_PER_METER / 100

/**
 * The largest unsigned 32 bit integer, the range of the hash.
 */
const UINT32_MAX = 4_294_967_295

/**
 * The fill noise seed.
 */
const GRAIN_SEED = 31

/**
 * The radius of the soft shadow around the mesh, in output pixels.
 *
 * @remarks
 * The shadow is the blurred floor coverage, so it fades out over this radius instead of ending at the first pixel
 * beside the mesh. Two passes soften the falloff.
 */
const SHADOW_RADIUS = 5

/**
 * How strongly the blurred coverage turns into the dark shadow.
 */
const SHADOW_GAIN = 2.4

/**
 * The darkest opacity of the shadow.
 */
const SHADOW_OPACITY = 0.95

/**
 * A floor below this normalized normal Y is a walkable floor or a ramp.
 */
const FLOOR_NORMAL_Y = -0.35

/**
 * A polygon whose normalized normal Y is this close to zero is a wall.
 */
const WALL_NORMAL_Y = 0.35

/**
 * The shortest wall edge drawn on the map, in world units.
 */
const MIN_WALL_EDGE = 15

/**
 * The strength of the wall edge lines in the raw image.
 */
const WALL_ALPHA = 0.14

/**
 * Computes a deterministic hash of a lattice point.
 *
 * @param x The X of the point.
 * @param y The Y of the point.
 * @param seed The number that salts the pattern.
 *
 * @returns A value between zero and one.
 */
function hashOf(x: number, y: number, seed: number): number {
  let value = Math.imul(Math.trunc(x), 374_761_393)

  value = Math.imul(value ^ Math.imul(Math.trunc(y), 668_265_263), 1_274_126_177)
  value = value ^ Math.imul(seed + 1, 2_246_822_519)
  value = Math.imul(value ^ (value >>> 13), 1_274_126_177)
  value = value ^ (value >>> 16)

  return (value >>> 0) / UINT32_MAX
}

/**
 * Smooths the interpolation of the noise.
 *
 * @param value The value in the zero to one range.
 *
 * @returns The value eased between zero and one.
 */
function smoothOf(value: number): number {
  const squared = value * value
  const doubled = 2 * value
  const factor = 3 - doubled

  return squared * factor
}

/**
 * Mixes two numbers with a ratio.
 *
 * @param start The value at ratio zero.
 * @param end The value at ratio one.
 * @param ratio The position between the two values.
 *
 * @returns The mixed value.
 */
function mixOf(start: number, end: number, ratio: number): number {
  const difference = end - start
  const step = difference * ratio

  return start + step
}

/**
 * Reads a value noise at a point.
 *
 * @param x The X of the point.
 * @param y The Y of the point.
 * @param seed The number that salts the pattern.
 *
 * @returns A value between zero and one.
 */
function noiseOf(x: number, y: number, seed: number): number {
  const left = Math.floor(x)
  const top = Math.floor(y)
  const xFraction = x - left
  const yFraction = y - top
  const u = smoothOf(xFraction)
  const v = smoothOf(yFraction)
  const topLeft = hashOf(left, top, seed)
  const topRight = hashOf(left + 1, top, seed)
  const bottomLeft = hashOf(left, top + 1, seed)
  const bottomRight = hashOf(left + 1, top + 1, seed)
  const topRow = mixOf(topLeft, topRight, u)
  const bottomRow = mixOf(bottomLeft, bottomRight, u)

  return mixOf(topRow, bottomRow, v)
}

/**
 * Reads a fractal value noise at a point.
 *
 * @param x The X of the point.
 * @param y The Y of the point.
 * @param seed The number that salts the pattern.
 *
 * @returns A value between zero and one.
 */
function fbmOf(x: number, y: number, seed: number): number {
  let value = 0
  let amplitude = 0.5
  let frequency = 1 / 70

  for (let octave = 0; octave < 4; octave = octave + 1) {
    const offsetX = octave * 13.1
    const offsetY = octave * 7.7
    const scaledX = x * frequency
    const scaledY = y * frequency
    const sampleX = scaledX + offsetX
    const sampleY = scaledY + offsetY
    const seedOffset = octave * 101
    const sample = noiseOf(sampleX, sampleY, seed + seedOffset)
    const contribution = amplitude * sample

    value = value + contribution
    amplitude = amplitude * 0.5
    frequency = frequency * 2.05
  }

  return value
}

/**
 * Reads the average height of a polygon.
 *
 * @param polygon The polygon to read.
 *
 * @returns The average Y of its vertices.
 */
function averageHeightOf(polygon: ArxPolygon): number {
  let sum = 0
  const count = activeVertexCountOf(polygon)

  for (let index = 0; index < count; index = index + 1) {
    const vertex = polygon.vertices[index]

    if (vertex !== undefined) {
      sum = sum + vertex.y
    }
  }

  return sum / count
}

/**
 * Normalizes a height to the zero to one range of the shading.
 *
 * @param height The height of the polygon.
 * @param range The height range of the map.
 *
 * @returns The normalized height, or zero when the range is flat.
 */
function heightRatioOf(height: number, range: HeightRange): number {
  const span = range.max - range.min

  if (span <= 0) {
    return 0
  }

  return Math.min(1, Math.max(0, (height - range.min) / span))
}

/**
 * Reads the raw fill colour of a floor at a normalized height.
 *
 * @param ratio The normalized height, zero at the highest floor.
 *
 * @returns The negative-coloured blue of the floor.
 */
function floorColorOf(ratio: number): Rgb {
  const redDrop = 46 * ratio
  const greenDrop = 48 * ratio
  const blueDrop = 58 * ratio
  const red = 82 - redDrop
  const green = 112 - greenDrop
  const blue = 178 - blueDrop

  return { red: Math.round(red), green: Math.round(green), blue: Math.round(blue) }
}

/**
 * Reads the raw colour of a wall edge at a normalized height.
 *
 * @param ratio The normalized height, zero at the highest floor.
 *
 * @returns The negative-coloured light blue of the edge.
 */
function wallColorOf(ratio: number): Rgb {
  const redDrop = 70 * ratio
  const greenDrop = 70 * ratio
  const blueDrop = 50 * ratio
  const red = 180 - redDrop
  const green = 205 - greenDrop
  const blue = 235 - blueDrop

  return { red: Math.round(red), green: Math.round(green), blue: Math.round(blue) }
}

/**
 * Computes the cross product of the two edges of a triangle at a point.
 *
 * @param origin The shared corner of the triangle.
 * @param first The end of the first edge.
 * @param second The end of the second edge.
 *
 * @returns The signed area of the triangle the three points make.
 */
function crossOf(origin: Point, first: Point, second: Point): number {
  const firstX = first.x - origin.x
  const firstY = first.y - origin.y
  const secondX = second.x - origin.x
  const secondY = second.y - origin.y
  const firstTerm = firstX * secondY
  const secondTerm = firstY * secondX

  return firstTerm - secondTerm
}

/**
 * Blurs a per-pixel coverage map with a separable box filter.
 *
 * @remarks
 * The shadow of the mesh is the blurred floor coverage: near a floor the fraction of the floor in the window is high,
 * so the raw shadow is near white and the game's inverse blend makes it dark; farther out the fraction falls to zero
 * and the book page shows through. The blur is done in two passes (horizontal and vertical) and a second call softens
 * the falloff.
 *
 * @param source The coverage of every output pixel.
 * @param width The width of the bitmap.
 * @param height The height of the bitmap.
 * @param radius The radius of the box filter, in output pixels.
 *
 * @returns The blurred coverage of every output pixel.
 */
function blurredCoverageOf(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  const horizontal = new Float32Array(source.length)
  const vertical = new Float32Array(source.length)

  for (let y = 0; y < height; y = y + 1) {
    const row = y * width

    for (let x = 0; x < width; x = x + 1) {
      let sum = 0
      let count = 0

      for (let offset = -radius; offset <= radius; offset = offset + 1) {
        const sampleX = x + offset

        if (sampleX >= 0 && sampleX < width) {
          sum = sum + (source[row + sampleX] ?? 0)
          count = count + 1
        }
      }

      horizontal[row + x] = sum / count
    }
  }

  for (let y = 0; y < height; y = y + 1) {
    const row = y * width

    for (let x = 0; x < width; x = x + 1) {
      let sum = 0
      let count = 0

      for (let offset = -radius; offset <= radius; offset = offset + 1) {
        const sampleY = y + offset

        if (sampleY >= 0 && sampleY < height) {
          const sampleRow = sampleY * width

          sum = sum + (horizontal[sampleRow + x] ?? 0)
          count = count + 1
        }
      }

      vertical[row + x] = sum / count
    }
  }

  return vertical
}

/**
 * The raster the minimap is painted into.
 *
 * @remarks
 * The image is rendered at twice the output resolution and sampled down at the end, so the edges of the polygons are
 * smooth at the four pixels per meter of the engine. The floor mask is kept beside the colours for the outline and the
 * halo.
 */
class MinimapRaster {
  /**
   * The width of the output bitmap.
   */
  readonly width: number

  /**
   * The height of the output bitmap.
   */
  readonly height: number

  /**
   * The bounds the bitmap covers.
   */
  readonly bounds: MinimapBounds

  /**
   * The height range of the shading.
   */
  readonly heights: HeightRange

  /**
   * The width of the supersampled raster.
   */
  readonly subWidth: number

  /**
   * The height of the supersampled raster.
   */
  readonly subHeight: number

  /**
   * The supersampled colour buffer, in RGB floats.
   */
  readonly pixels: Float32Array

  /**
   * The supersampled floor mask: one where a floor was painted.
   */
  readonly mask: Uint8Array

  /**
   * The blurred floor coverage of the output pixels, the soft shadow of the mesh.
   */
  shadow: Float32Array | undefined

  /**
   * Builds the raster of a bitmap.
   *
   * @param width The width of the output bitmap.
   * @param height The height of the output bitmap.
   * @param bounds The bounds the bitmap covers.
   * @param heights The height range of the shading.
   */
  constructor(width: number, height: number, bounds: MinimapBounds, heights: HeightRange) {
    this.width = width
    this.height = height
    this.bounds = bounds
    this.heights = heights
    this.subWidth = width * SUPERSAMPLE
    this.subHeight = height * SUPERSAMPLE
    this.pixels = new Float32Array(this.subWidth * this.subHeight * 3)
    this.mask = new Uint8Array(this.subWidth * this.subHeight)
  }

  /**
   * Projects a world point onto the supersampled raster.
   *
   * @param point The X and Z of the world point.
   *
   * @returns The pixel of the raster.
   */
  pointOf(point: WorldPoint): Point {
    const x = (point.x - this.bounds.minX) * PIXEL_SCALE * SUPERSAMPLE
    const y = (this.bounds.maxZ - point.z) * PIXEL_SCALE * SUPERSAMPLE

    return { x, y }
  }

  /**
   * Paints a triangle of the raster.
   *
   * @param first The first corner.
   * @param second The second corner.
   * @param third The third corner.
   * @param color The colour of the triangle.
   */
  fillTriangleOf(first: Point, second: Point, third: Point, color: Rgb): void {
    const minX = Math.max(0, Math.floor(Math.min(first.x, second.x, third.x)))
    const maxX = Math.min(this.subWidth - 1, Math.ceil(Math.max(first.x, second.x, third.x)))
    const minY = Math.max(0, Math.floor(Math.min(first.y, second.y, third.y)))
    const maxY = Math.min(this.subHeight - 1, Math.ceil(Math.max(first.y, second.y, third.y)))
    const area = crossOf(first, second, third)

    if (Math.abs(area) < 1e-9) {
      return
    }

    for (let y = minY; y <= maxY; y = y + 1) {
      for (let x = minX; x <= maxX; x = x + 1) {
        const pixelX = x + 0.5
        const pixelY = y + 0.5
        const pixel: Point = { x: pixelX, y: pixelY }
        const weightA = crossOf(first, second, pixel) / area
        const weightB = crossOf(second, third, pixel) / area
        const weightC = crossOf(third, first, pixel) / area

        if (weightA >= -1e-6 && weightB >= -1e-6 && weightC >= -1e-6) {
          const rowStart = y * this.subWidth
          const maskIndex = rowStart + x
          const index = maskIndex * 3

          this.pixels[index] = color.red
          this.pixels[index + 1] = color.green
          this.pixels[index + 2] = color.blue
          this.mask[maskIndex] = 1
        }
      }
    }
  }

  /**
   * Paints a floor polygon.
   *
   * @param polygon The floor to paint.
   * @param height The average height of the floor.
   */
  fillFloorOf(polygon: ArxPolygon, height: number): void {
    const color = floorColorOf(heightRatioOf(height, this.heights))

    for (const triangle of polygonFillTriangles(polygon)) {
      const first = this.pointOf(polygon.vertices[triangle[0]] ?? { x: 0, z: 0 })
      const second = this.pointOf(polygon.vertices[triangle[1]] ?? { x: 0, z: 0 })
      const third = this.pointOf(polygon.vertices[triangle[2]] ?? { x: 0, z: 0 })

      this.fillTriangleOf(first, second, third, color)
    }
  }

  /**
   * Tells whether a supersampled pixel is within two pixels of a floor.
   *
   * @param x The X of the pixel.
   * @param y The Y of the pixel.
   *
   * @returns True when a floor is near the pixel.
   */
  hasFloorNearbySubpixel(x: number, y: number): boolean {
    for (let offsetY = -2; offsetY <= 2; offsetY = offsetY + 1) {
      for (let offsetX = -2; offsetX <= 2; offsetX = offsetX + 1) {
        const sampleX = x + offsetX
        const sampleY = y + offsetY
        const sampleRow = sampleY * this.subWidth
        const sampleIndex = sampleRow + sampleX

        if (
          sampleX >= 0 &&
          sampleX < this.subWidth &&
          sampleY >= 0 &&
          sampleY < this.subHeight &&
          this.mask[sampleIndex] === 1
        ) {
          return true
        }
      }
    }

    return false
  }

  /**
   * Draws a line of the raster.
   *
   * @param first The first end.
   * @param second The second end.
   * @param color The colour of the line.
   * @param alpha The opacity of the line.
   */
  drawLineOf(first: Point, second: Point, color: Rgb, alpha: number): void {
    const deltaX = second.x - first.x
    const deltaY = second.y - first.y
    const steps = Math.max(1, Math.ceil(Math.hypot(deltaX, deltaY)))

    for (let step = 0; step <= steps; step = step + 1) {
      const ratio = step / steps
      const alongX = deltaX * ratio
      const alongY = deltaY * ratio
      const x = Math.round(first.x + alongX)
      const y = Math.round(first.y + alongY)

      if (x >= 0 && x < this.subWidth && y >= 0 && y < this.subHeight && this.hasFloorNearbySubpixel(x, y)) {
        const rowStart = y * this.subWidth
        const maskIndex = rowStart + x
        const index = maskIndex * 3
        const keep = 1 - alpha
        const keepRed = (this.pixels[index] ?? 0) * keep
        const keepGreen = (this.pixels[index + 1] ?? 0) * keep
        const keepBlue = (this.pixels[index + 2] ?? 0) * keep
        const lineRed = color.red * alpha
        const lineGreen = color.green * alpha
        const lineBlue = color.blue * alpha

        this.pixels[index] = keepRed + lineRed
        this.pixels[index + 1] = keepGreen + lineGreen
        this.pixels[index + 2] = keepBlue + lineBlue
      }
    }
  }

  /**
   * Draws the edges of a wall polygon.
   *
   * @param polygon The side face of the wall.
   */
  drawWallOf(polygon: ArxPolygon): void {
    const color = wallColorOf(heightRatioOf(averageHeightOf(polygon), this.heights))
    const count = activeVertexCountOf(polygon)

    for (let index = 0; index < count; index = index + 1) {
      const first = polygon.vertices[index]
      const second = polygon.vertices[(index + 1) % count]

      if (first === undefined || second === undefined) {
        continue
      }

      if (Math.hypot(second.x - first.x, second.z - first.z) < MIN_WALL_EDGE) {
        continue
      }

      this.drawLineOf(this.pointOf(first), this.pointOf(second), color, WALL_ALPHA)
    }
  }

  /**
   * Reads the fill coverage and colour of one output pixel.
   *
   * @param x The X of the output pixel.
   * @param y The Y of the output pixel.
   *
   * @returns The coverage and the average fill colour.
   */
  sampleOf(x: number, y: number): { readonly coverage: number; readonly color: Rgb } {
    let covered = 0
    let red = 0
    let green = 0
    let blue = 0

    for (let offsetY = 0; offsetY < SUPERSAMPLE; offsetY = offsetY + 1) {
      for (let offsetX = 0; offsetX < SUPERSAMPLE; offsetX = offsetX + 1) {
        const baseX = x * SUPERSAMPLE
        const baseY = y * SUPERSAMPLE
        const subX = baseX + offsetX
        const subY = baseY + offsetY
        const rowStart = subY * this.subWidth
        const index = rowStart + subX

        if (this.mask[index] === 1) {
          covered = covered + 1
          const pixel = index * 3

          red = red + (this.pixels[pixel] ?? 0)
          green = green + (this.pixels[pixel + 1] ?? 0)
          blue = blue + (this.pixels[pixel + 2] ?? 0)
        }
      }
    }

    const total = SUPERSAMPLE * SUPERSAMPLE

    if (covered === 0) {
      return { coverage: 0, color: { red: 0, green: 0, blue: 0 } }
    }

    return {
      coverage: covered / total,
      color: {
        red: red / covered,
        green: green / covered,
        blue: blue / covered,
      },
    }
  }

  /**
   * Builds the output bitmap bytes.
   *
   * @remarks
   * A BMP with a positive height stores its rows bottom-up: the first row of the file is the bottom row of the image.
   * The raster paints the top of the image at zero, so the rows are written from the last one to the first.
   *
   * @returns The 24 bit BMP file.
   */
  toBmpOf(): ArrayBuffer {
    const rowSize = Math.ceil((this.width * 3) / 4) * 4
    const imageSize = rowSize * this.height
    const bytes = new ArrayBuffer(54 + imageSize)
    const view = new DataView(bytes)

    view.setUint8(0, 0x42)
    view.setUint8(1, 0x4d)
    view.setUint32(2, bytes.byteLength, true)
    view.setUint32(10, 54, true)
    view.setUint32(14, 40, true)
    view.setInt32(18, this.width, true)
    view.setInt32(22, this.height, true)
    view.setUint16(26, 1, true)
    view.setUint16(28, 24, true)
    view.setUint32(34, imageSize, true)
    view.setInt32(38, 2835, true)
    view.setInt32(42, 2835, true)

    // the soft shadow is the blurred coverage of the mesh: near a floor it turns white in the raw image, which the
    // game's inverse blend draws as dark, and it fades out over a few pixels instead of ending at a hard edge
    const coverage = new Float32Array(this.width * this.height)

    for (let y = 0; y < this.height; y = y + 1) {
      const row = y * this.width

      for (let x = 0; x < this.width; x = x + 1) {
        coverage[row + x] = this.sampleOf(x, y).coverage
      }
    }

    this.shadow = blurredCoverageOf(
      blurredCoverageOf(coverage, this.width, this.height, SHADOW_RADIUS),
      this.width,
      this.height,
      SHADOW_RADIUS,
    )

    const output = new Uint8Array(bytes)

    for (let y = 0; y < this.height; y = y + 1) {
      const fileRow = this.height - 1 - y

      for (let x = 0; x < this.width; x = x + 1) {
        const color = this.outputColorOf(x, y)
        const rowOffset = fileRow * rowSize
        const cellOffset = x * 3
        const offset = 54 + rowOffset + cellOffset

        output[offset] = Math.max(0, Math.min(255, Math.round(color.blue)))
        output[offset + 1] = Math.max(0, Math.min(255, Math.round(color.green)))
        output[offset + 2] = Math.max(0, Math.min(255, Math.round(color.red)))
      }
    }

    return bytes
  }

  /**
   * Reads the final colour of an output pixel, with the transparent background, the soft shadow, the grain and the
   * antialiased coverage of the mesh.
   *
   * @param x The X of the pixel.
   * @param y The Y of the pixel.
   *
   * @returns The final colour of the pixel.
   */
  outputColorOf(x: number, y: number): Rgb {
    const sample = this.sampleOf(x, y)
    // the background stays black: the game blends the raw map over the book page with inverse source colour, so black
    // leaves the paper of the book untouched. The shadow is the blurred floor coverage, near white at the mesh and
    // fading to black away from it, which the inverse blend draws as a soft dark edge over the paper.
    const row = y * this.width
    const blurred = this.shadow?.[row + x] ?? 0
    const shadowStrength = Math.min(1, blurred * SHADOW_GAIN) * SHADOW_OPACITY
    const shade = shadowStrength * 255
    const background: Rgb = { red: shade, green: shade, blue: shade }

    if (sample.coverage === 0) {
      return background
    }

    const grainX = x * 2.3
    const grainY = y * 2.3
    const grainSample = fbmOf(grainX + 40, grainY + 90, GRAIN_SEED)
    const grain = (grainSample - 0.5) * 26
    const blueGrain = grain * 0.7
    const fill: Rgb = {
      red: sample.color.red + grain,
      green: sample.color.green + grain,
      blue: sample.color.blue + blueGrain,
    }

    return {
      red: mixOf(background.red, fill.red, sample.coverage),
      green: mixOf(background.green, fill.green, sample.coverage),
      blue: mixOf(background.blue, fill.blue, sample.coverage),
    }
  }
}

/**
 * Reads the normalized normal Y of a polygon.
 *
 * @param polygon The polygon to read.
 *
 * @returns Its normal Y divided by the length of the normal.
 */
function normalYOf(polygon: ArxPolygon): number {
  const length = Math.hypot(polygon.norm.x, polygon.norm.y, polygon.norm.z)

  if (length <= 0) {
    return 0
  }

  return polygon.norm.y / length
}

/**
 * Reads the height range of the map.
 *
 * @param floors The floors of the map.
 * @param polygons All polygons of the map.
 *
 * @returns The lowest and the highest height.
 */
function heightRangeOf(floors: readonly FloorRecord[], polygons: readonly ArxPolygon[]): HeightRange {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let source: readonly ArxPolygon[] = polygons

  if (floors.length > 0) {
    source = floors.map((floor) => {
      return floor.polygon
    })
  }

  for (const polygon of source) {
    const count = activeVertexCountOf(polygon)

    for (let index = 0; index < count; index = index + 1) {
      const vertex = polygon.vertices[index]

      if (vertex !== undefined) {
        min = Math.min(min, vertex.y)
        max = Math.max(max, vertex.y)
      }
    }
  }

  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { min: 0, max: 0 }
  }

  return { min, max }
}

/**
 * Generates a minimap from the mesh of a level.
 *
 * @remarks
 * The bitmap is 24 bits per pixel, at four pixels per meter of the engine, with the origin at the minimum X and the
 * maximum Z of the bounds: the game's own convention, so a player marker lands on the place of the mesh. The image is
 * the negative of the in-game map: the blue floor shapes turn gold when the engine blends them with inverse source
 * colour, and the near-white blurred coverage around the mesh turns into a soft dark shadow. The background stays
 * black, so the inverse blend leaves the paper of the journal page and its own texture untouched there. The walkable
 * floors are filled in the order of their height, and the walls add light edge lines.
 *
 * The bitmap covers the **whole 160 meter minimap grid** of the game when the mesh fits in it, and the mesh starts at
 * its top left corner: the game draws the map over that grid and would otherwise leave black bands beside a smaller
 * bitmap. A mesh larger than the grid grows the bitmap to its bounds, so the editor can show it and the export can warn
 * about the part the game cuts off.
 *
 * @param polygons The polygons of the level to draw, in the order of the mesh.
 * @param options The bounds of the exported mesh, and the bounds of the image when the caller has them.
 *
 * @returns The bitmap, its size and the bounds it covers, or `undefined` when the mesh has no polygon.
 */
export function generatedMinimapOf(
  polygons: readonly ArxPolygon[],
  options: GeneratedMinimapOptions = {},
): GeneratedMinimap | undefined {
  if (polygons.length === 0) {
    return undefined
  }

  const bounds = options.bounds ?? boundsOfPolygonsOf(polygons)

  if (bounds === undefined) {
    return undefined
  }

  const floors: FloorRecord[] = []
  const walls: ArxPolygon[] = []

  for (const polygon of polygons) {
    const normalY = normalYOf(polygon)

    if (normalY < FLOOR_NORMAL_Y) {
      floors.push({ polygon, height: averageHeightOf(polygon) })
    } else if (Math.abs(normalY) <= WALL_NORMAL_Y) {
      walls.push(polygon)
    }
  }

  const heights = heightRangeOf(floors, polygons)
  const contentWidth = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) * PIXEL_SCALE))
  const contentHeight = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) * PIXEL_SCALE))
  const width = Math.max(MINIMAP_GRID_PIXELS, contentWidth)
  const height = Math.max(MINIMAP_GRID_PIXELS, contentHeight)
  const widthUnits = width / PIXEL_SCALE
  const heightUnits = height / PIXEL_SCALE
  // the game draws the map over its 160 meter grid, anchored at the minimum X and the maximum Z of the mesh: the
  // bitmap covers that grid so no black band stays beside it, and grows past it only when the mesh does not fit
  const covered: MinimapBounds = {
    minX: bounds.minX,
    maxX: bounds.minX + widthUnits,
    minZ: bounds.maxZ - heightUnits,
    maxZ: bounds.maxZ,
  }
  const raster = new MinimapRaster(width, height, covered, heights)

  floors.sort((left, right) => {
    return right.height - left.height
  })

  for (const floor of floors) {
    raster.fillFloorOf(floor.polygon, floor.height)
  }

  for (const wall of walls) {
    raster.drawWallOf(wall)
  }

  return { bytes: raster.toBmpOf(), width, height, bounds: covered }
}
