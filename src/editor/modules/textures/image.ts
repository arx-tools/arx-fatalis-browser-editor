/**
 * The images of the game, read the way the game reads them.
 *
 * @remarks
 * A texture of Arx Fatalis is a BMP, JPG or PNG file with two twists: the BMPs are 24 bits without an alpha channel, and
 * the game reads their **black** pixels as the holes of the face (the flame of a torch, the holes of a fence); and the
 * name of a file does not always carry its extension, so the bytes decide the format.
 *
 * The editor decodes a texture with this module: the texture of a face (`levelTextures`), the thumbnail of the texture
 * list and the image the user drops on it are all the same file read the same way.
 */

import type { FlatColor } from '../../../generator/flatColors.ts'

/**
 * The MIME type of a texture.
 *
 * @remarks
 * The blob needs a type: a blob without one is not a document every browser decodes an image from, and the game's
 * textures are BMP, JPG and PNG files.
 *
 * The **bytes** say it first, because a level may name a texture without its extension (`[glass]_windows2`) while the
 * file is a `.jpg`: the name is only the fallback.
 *
 * @param name The name the level calls the texture.
 * @param bytes The bytes of the file.
 *
 * @returns The MIME type, `application/octet-stream` for a name with no known extension.
 */
function mimeTypeOf(name: string, bytes: ArrayBuffer): string {
  const head = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 3))

  // the magic of the three formats of the game: JPEG (FF D8 FF), PNG (89 50 4E 47), BMP (42 4D)
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return 'image/jpeg'
  }

  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e) {
    return 'image/png'
  }

  if (head[0] === 0x42 && head[1] === 0x4d) {
    return 'image/bmp'
  }

  const lower = name.toLowerCase()

  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg'
  }

  if (lower.endsWith('.png')) {
    return 'image/png'
  }

  if (lower.endsWith('.bmp')) {
    return 'image/bmp'
  }

  return 'application/octet-stream'
}

/**
 * Tells whether the bytes of a file are a BMP.
 *
 * @param bytes The bytes of the file, as the browser hands them over.
 *
 * @returns True for the `BM` magic of the format.
 */
function isBmpFile(bytes: ArrayBuffer): boolean {
  const head = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 2))

  return head[0] === 0x42 && head[1] === 0x4d
}

/**
 * The pixels of an image, with its size.
 */
type PixelImage = {
  /**
   * The pixels, RGBA, four bytes each.
   */
  readonly pixels: Uint8ClampedArray
  /**
   * The width of the image, in pixels.
   */
  readonly width: number
  /**
   * The height of the image, in pixels.
   */
  readonly height: number
}

/**
 * Copies the color of an opaque neighbor into a transparent pixel.
 *
 * @remarks
 * A texture filter mixes the pixels around a hole, and a black one would draw a dark border around it: the pixel takes
 * the color of one of its neighbors that is not a hole (the game does the same, `Image::applyColorKeyToAlpha`).
 *
 * @param image The pixels of the image.
 * @param x The column of the transparent pixel.
 * @param y The row of the transparent pixel.
 */
function copyNeighborColor(image: PixelImage, x: number, y: number): void {
  const { pixels, width, height } = image
  const row = y * width
  const offset = (row + x) * 4

  for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny = ny + 1) {
    const neighborRow = ny * width

    for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx = nx + 1) {
      const neighbor = (neighborRow + nx) * 4

      if (pixels[neighbor + 3] !== 0) {
        pixels[offset] = pixels[neighbor]
        pixels[offset + 1] = pixels[neighbor + 1]
        pixels[offset + 2] = pixels[neighbor + 2]

        return
      }
    }
  }
}

/**
 * The alpha above which the color key takes a pixel as covered.
 *
 * @remarks
 * The value is the threshold of the game's antialiaser too (`BlackWhiteAntialiaser` of `ImageColorKey.cpp`): a pixel
 * with a larger alpha is part of the picture, a smaller one is a hole.
 */
const COVERED_ALPHA = 127

/**
 * The half of a pixel, the unit of the coverage the antialiaser splits.
 */
const HALF = 0.5

/**
 * The alpha a pixel on the edge of a 45 degree line takes.
 *
 * @remarks
 * The game's antialiaser assumes a 1:1 slope and gives the pixel an eighth of the 255 of a covered one, so the line
 * passes through its neighbors (`ImageColorKey.cpp`).
 */
const DIAGONAL_EDGE_ALPHA = Math.floor((HALF * HALF * 255) / 2)

/**
 * The pixels of an image, for the antialiaser of the color key.
 */
type ColorKeyImage = {
  /**
   * The pixels, RGBA, four bytes each.
   */
  readonly pixels: Uint8ClampedArray
  /**
   * The width of the image, in pixels.
   */
  readonly width: number
  /**
   * The height of the image, in pixels.
   */
  readonly height: number
}

/**
 * The offset of the first byte of a pixel.
 *
 * @param x The column of the pixel.
 * @param y The row of the pixel.
 * @param width The width of the image, in pixels.
 *
 * @returns The offset of the red byte of the pixel.
 */
function pixelOffsetOf(x: number, y: number, width: number): number {
  const row = y * width

  return (row + x) * 4
}

/**
 * Tells whether a pixel is covered, the way the antialiaser of the game reads it.
 *
 * @param image The image to read.
 * @param x The column of the pixel.
 * @param y The row of the pixel.
 *
 * @returns True when the pixel is inside the picture; a pixel outside it is transparent.
 */
function isCovered(image: ColorKeyImage, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) {
    return false
  }

  const offset = pixelOffsetOf(x, y, image.width)

  return image.pixels[offset + 3] > COVERED_ALPHA
}

/**
 * Writes the alpha of a pixel.
 *
 * @param image The image to write.
 * @param x The column of the pixel.
 * @param y The row of the pixel.
 * @param value The alpha to write.
 */
function writeAlpha(image: ColorKeyImage, x: number, y: number, value: number): void {
  const offset = pixelOffsetOf(x, y, image.width)

  image.pixels[offset + 3] = value
}

/**
 * The alpha an edge pixel takes, from the side of the line it is on.
 *
 * @remarks
 * A covered pixel on the edge of a shape covers the part of it the line passes through; the pixel on the other side of
 * the line covers the rest. The two alphas add up to the 255 of a covered pixel.
 *
 * @param coverage The coverage of the covered side of the line.
 * @param filled Whether the pixel is on the covered side.
 *
 * @returns The alpha of the pixel.
 */
function edgeAlphaOf(coverage: number, filled: boolean): number {
  if (filled) {
    return 255 - coverage
  }

  return coverage
}

/**
 * A step of the antialiaser: a direction of the grid.
 */
type EdgeStep = {
  /**
   * The column offset of the step.
   */
  readonly x: number
  /**
   * The row offset of the step.
   */
  readonly y: number
}

/**
 * Gives a transparent pixel the color of the pixel the antialiaser walks from.
 *
 * @remarks
 * The game's antialiaser copies the color of the covered pixel into the transparent neighbor it just made partially
 * transparent, so the filter does not mix a black pixel into it (`newPixel` of `ImageColorKey.cpp`).
 *
 * @param image The image to write.
 * @param x The column of the source pixel.
 * @param y The row of the source pixel.
 * @param step The direction of the neighbor.
 */
function copyColorTo(image: ColorKeyImage, x: number, y: number, step: EdgeStep): void {
  const nx = x + step.x
  const ny = y + step.y

  if (nx < 0 || ny < 0 || nx >= image.width || ny >= image.height) {
    return
  }

  const target = pixelOffsetOf(nx, ny, image.width)

  if (image.pixels[target + 3] !== 0) {
    return
  }

  const source = pixelOffsetOf(x, y, image.width)

  image.pixels[target] = image.pixels[source]
  image.pixels[target + 1] = image.pixels[source + 1]
  image.pixels[target + 2] = image.pixels[source + 2]
}

/**
 * Antialiases the corner of a 2x2 block, walking along its edge.
 *
 * @remarks
 * The step is the one of the game's `BlackWhiteAntialiaser`: the corner pixel is the one whose covered state differs
 * from the other three, and the alpha of the edge is split along the line it starts.
 *
 * @param image The image to write.
 * @param x The column of the block.
 * @param y The row of the block.
 * @param filled The covered state of the corner pixel.
 */
function antialiasCorner(image: ColorKeyImage, x: number, y: number, filled: boolean): void {
  // the corner pixel: the one whose state differs from the other three of the block
  let ox = 0
  let oy = 0

  for (let dy = 0; dy < 2; dy = dy + 1) {
    for (let dx = 0; dx < 2; dx = dx + 1) {
      if (isCovered(image, x + dx, y + dy) === filled) {
        ox = dx
        oy = dy
      }
    }
  }

  const cornerX = x + ox
  const cornerY = y + oy
  let ix = 1
  let iy = 1

  if (ox === 0) {
    ix = -1
  }

  if (oy === 0) {
    iy = -1
  }

  const step: EdgeStep = { x: ix, y: iy }

  // the two neighbors of the corner along the axes of the block
  const x0 = isCovered(image, cornerX + ix, cornerY) === filled
  const y0 = isCovered(image, cornerX, cornerY + iy) === filled

  if (!x0 || !y0) {
    return
  }

  // the two neighbors on the other side: a corner they cover too is a diagonal edge
  const x1 = isCovered(image, cornerX + ix, cornerY - iy) === filled
  const y1 = isCovered(image, cornerX - ix, cornerY + iy) === filled

  if (!x1 && !y1) {
    return
  }

  if (x1 && y1) {
    writeAlpha(image, cornerX, cornerY, edgeAlphaOf(DIAGONAL_EDGE_ALPHA, filled))

    if (!filled) {
      copyColorTo(image, cornerX, cornerY, step)
    }

    return
  }

  // the edge walks away from the corner, along the axis the diagonal does not cover
  let length = 2
  let dx = ix
  let dy = 0

  if (x1) {
    dx = 0
    dy = iy
  }

  let walkX = cornerX + dx + dx
  let walkY = cornerY + dy + dy

  for (;;) {
    if (isCovered(image, walkX, walkY) !== filled) {
      length = Math.floor(length / 2)

      break
    }

    if (isCovered(image, walkX + dx - ix, walkY + dy - iy) === filled) {
      break
    }

    length = length + 1
    walkX = walkX + dx
    walkY = walkY + dy
  }

  let area = Math.floor((length * HALF * HALF * 255) / 2)

  for (let index = 0; index < length; index = index + 2) {
    let current = Math.min(area, COVERED_ALPHA)

    if (index + 2 < length) {
      const rest = length - index - 2
      const restHalf = rest * HALF
      const scaled = (restHalf * rest) / length
      const remaining = Math.floor(((scaled * HALF) / 2) * 255)

      current = Math.min(area - remaining, COVERED_ALPHA)
      area = remaining
    }

    const progress = index / 2
    const stepX = progress * dx
    const stepY = progress * dy
    const pixelX = cornerX + stepX
    const pixelY = cornerY + stepY

    writeAlpha(image, pixelX, pixelY, edgeAlphaOf(current, filled))

    if (!filled) {
      copyColorTo(image, pixelX, pixelY, step)
    }
  }
}

/**
 * Smoothes the cut of a color key, the way the game's `BlackWhiteAntialiaser` does.
 *
 * @remarks
 * A color key is a binary mask: a pixel is either in the picture or a hole, and the edge of a curve is a staircase. The
 * game antialiases the mask after the key (`Image::applyColorKeyToAlpha` with `video.colorkeyAntialiasing`, on by
 * default), giving the pixels of a corner or a diagonal edge a partial alpha, so the curve reads as a painted line and
 * not as a cut-out. The editor draws the key as it is without this step, and the hard edge is what makes the blood
 * decal of level 0 show a rim the game does not have (2026-12-02).
 *
 * The colors of the pixels the antialiaser makes partially transparent are kept from the covered neighbor: a filter
 * that mixes the color into the background must not read black.
 *
 * @param pixels The pixels of the image, RGBA, four bytes each.
 * @param width The width of the image, in pixels.
 * @param height The height of the image, in pixels.
 */
export function antialiasColorKey(pixels: Uint8ClampedArray, width: number, height: number): void {
  const image: ColorKeyImage = { pixels, width, height }

  for (let y = 0; y < height - 1; y = y + 1) {
    for (let x = 0; x < width - 1; x = x + 1) {
      let coverage = 0

      if (isCovered(image, x, y)) {
        coverage = coverage + 1
      }

      if (isCovered(image, x + 1, y)) {
        coverage = coverage + 1
      }

      if (isCovered(image, x, y + 1)) {
        coverage = coverage + 1
      }

      if (isCovered(image, x + 1, y + 1)) {
        coverage = coverage + 1
      }

      if (coverage === 3) {
        antialiasCorner(image, x, y, false)
      } else if (coverage === 1) {
        antialiasCorner(image, x, y, true)
      } else if (coverage === 2 && isCovered(image, x, y) === isCovered(image, x + 1, y + 1)) {
        const filled = isCovered(image, x, y)
        const edge = edgeAlphaOf(DIAGONAL_EDGE_ALPHA, filled)
        const hole = edgeAlphaOf(DIAGONAL_EDGE_ALPHA, !filled)

        writeAlpha(image, x, y, edge)
        writeAlpha(image, x + 1, y + 1, edge)
        writeAlpha(image, x + 1, y, hole)
        writeAlpha(image, x, y + 1, hole)

        if (filled) {
          copyColorTo(image, x + 1, y, { x: 1, y: -1 })
          copyColorTo(image, x, y + 1, { x: -1, y: 1 })
        } else {
          copyColorTo(image, x, y, { x: -1, y: -1 })
          copyColorTo(image, x + 1, y + 1, { x: 1, y: 1 })
        }
      }
    }
  }
}

/**
 * Cuts the color key of a BMP into the alpha channel of its pixels.
 *
 * @remarks
 * The textures of the game are 24-bit BMPs without an alpha channel, and the game reads the **black** pixels as the
 * holes of the face (`Texture::restore` calls `applyColorKeyToAlpha(Color::black)`) — the torch's flame, the holes of a
 * fence, the windows of a door. A browser decodes such a file as an image without alpha, so the editor has to do what
 * the game does: a black pixel becomes transparent.
 *
 * A transparent pixel takes the color of an opaque **neighbor** (the game does the same), because a texture filter
 * that mixes a black pixel into a lit one would draw a dark border around every hole. The cut itself is then
 * antialiased ({@link antialiasColorKey}), the way the game does with `video.colorkeyAntialiasing`.
 *
 * @param pixels The pixels of the image, RGBA, four bytes each.
 * @param width The width of the image, in pixels.
 * @param height The height of the image, in pixels.
 */
export function applyColorKey(pixels: Uint8ClampedArray, width: number, height: number): void {
  let keyed = false

  for (let offset = 0; offset < pixels.length; offset = offset + 4) {
    if (pixels[offset] === 0 && pixels[offset + 1] === 0 && pixels[offset + 2] === 0) {
      pixels[offset + 3] = 0
      keyed = true
    } else {
      pixels[offset + 3] = 255
    }
  }

  if (!keyed) {
    return
  }

  // the transparent pixels take the color of an opaque neighbor, so a filter does not mix black into a lit pixel
  for (let y = 0; y < height; y = y + 1) {
    const row = y * width

    for (let x = 0; x < width; x = x + 1) {
      const offset = (row + x) * 4

      if (pixels[offset + 3] === 0) {
        copyNeighborColor({ pixels, width, height }, x, y)
      }
    }
  }

  // the game antialiases the cut of the key after the colors of the holes are filled in
  antialiasColorKey(pixels, width, height)
}

/**
 * Decodes the bytes of a texture.
 *
 * @remarks
 * The color key of a BMP can only be cut into the pixels of the image, and the canvas is where the pixels of a decoded
 * image can be read and written back: a decoded `ImageBitmap` has no pixels of its own to touch.
 *
 * @param name The name of the texture, for the format the bytes do not tell.
 * @param bytes The bytes of the file.
 *
 * @returns The image of the texture, with the color key of its file when it is a BMP.
 *
 * @throws When the browser can not decode the file.
 */
export async function decodeTextureBitmap(name: string, bytes: ArrayBuffer): Promise<ImageBitmap> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mimeTypeOf(name, bytes) }))

  if (!isBmpFile(bytes)) {
    return bitmap
  }

  const canvas = document.createElement('canvas')

  canvas.width = bitmap.width
  canvas.height = bitmap.height

  const context = canvas.getContext('2d', { willReadFrequently: true })

  if (context === null) {
    return bitmap
  }

  context.drawImage(bitmap, 0, 0)

  const image = context.getImageData(0, 0, canvas.width, canvas.height)

  applyColorKey(image.data, image.width, image.height)
  context.putImageData(image, 0, 0)

  return await createImageBitmap(canvas)
}

/**
 * Reads the average color of the pixels of an image.
 *
 * @remarks
 * The average is what the flat mode of the game paints a face with, and the editor reads it for a texture the table of
 * the game does not know (a custom texture a level brings). A pixel with no alpha takes no part in it: the holes of a
 * fence are not black cloth.
 *
 * @param pixels The pixels, four channels each (RGBA).
 * @param width The width of the image, in pixels.
 * @param height The height of the image, in pixels.
 *
 * @returns The average, sRGB bytes, or `undefined` when no pixel is opaque.
 */
export function averageColorOfPixels(pixels: Uint8ClampedArray, width: number, height: number): FlatColor | undefined {
  let red = 0
  let green = 0
  let blue = 0
  let count = 0

  for (let index = 0; index < width * height; index++) {
    const at = index * 4

    if ((pixels[at + 3] ?? 0) === 0) {
      continue
    }

    red = red + (pixels[at] ?? 0)
    green = green + (pixels[at + 1] ?? 0)
    blue = blue + (pixels[at + 2] ?? 0)
    count = count + 1
  }

  if (count === 0) {
    return undefined
  }

  return [Math.round(red / count), Math.round(green / count), Math.round(blue / count)]
}

/**
 * The side of the square an image is drawn into for its average, in pixels.
 *
 * @remarks
 * The average of a few thousand pixels is the average of the image within a byte or two, and it does not walk a
 * 1024 square one pixel at a time: the texture this is read for may be any size.
 */
const AVERAGE_SIZE = 64

/**
 * Reads the average color of a decoded image, through a canvas.
 *
 * @remarks
 * A decoded image has no pixels of its own to read: the canvas is where they can be read, the same way the color key
 * of a BMP is cut (see `decodeTextureBitmap`).
 *
 * @param image The decoded image.
 *
 * @returns The average, sRGB bytes, or `undefined` when the browser gives no canvas.
 */
export function averageColorOfImage(image: CanvasImageSource): FlatColor | undefined {
  const canvas = document.createElement('canvas')

  canvas.width = AVERAGE_SIZE
  canvas.height = AVERAGE_SIZE

  const context = canvas.getContext('2d', { willReadFrequently: true })

  if (context === null) {
    return undefined
  }

  context.drawImage(image, 0, 0, AVERAGE_SIZE, AVERAGE_SIZE)

  const imageData = context.getImageData(0, 0, AVERAGE_SIZE, AVERAGE_SIZE)

  return averageColorOfPixels(imageData.data, AVERAGE_SIZE, AVERAGE_SIZE)
}
