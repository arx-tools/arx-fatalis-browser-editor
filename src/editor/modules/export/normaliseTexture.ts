/**
 * The textures of an archive, the way the engine of the game reads them.
 *
 * @remarks
 * The archive writes the pictures of a level as they are, and the engine loads them with `stbi` and the texture stage of
 * the level: a **progressive** JPEG is not decoded by it (`error loading image`), and a picture that is not a power of
 * two is forced to `WrapClamp`, so its tiles do not repeat (2026-12-09, the owner: the floor of the level did not load,
 * and the bricks of a wall were clamped at the edge of the face). The Arx Level Generator made the same pictures for the
 * same reason: a tileable texture is resized to the floor power of two (`MathUtils.floorPowerOfTwo`, `fit: 'cover'`), and
 * a JPEG is written with `progressive: false`.
 *
 * The browser draws the picture on a canvas and writes it again: the encoder of the browser writes a **baseline** JPEG,
 * and the resize of the canvas is the cover of the old generator. A texture that stretches over its face (`fit-x`,
 * `fit-y`) needs no square size, so it only takes the new encoding.
 */

/**
 * The largest power of two that is not larger than a number.
 *
 * @param value The number to read (a side of a picture, in pixels).
 *
 * @returns The power of two, or 1 for a number below 2.
 */
function floorPowerOfTwoOf(value: number): number {
  let size = 1

  while (size * 2 <= value) {
    size = size * 2
  }

  return size
}

/**
 * Tells whether a texture file is a JPEG, from its name.
 *
 * @param name The name the level calls the texture.
 *
 * @returns True when the file is a JPEG.
 */
function isJpegOf(name: string): boolean {
  return /\.jpe?g$/iu.test(name)
}

/**
 * The side of a tileable picture in the archive: the floor power of two of its smallest side.
 *
 * @remarks
 * The engine forces a picture that is not a power of two to `WrapClamp`, so a texture the level tiles would draw once at
 * the edge of its face. The old generator resized such a picture to `floorPowerOfTwo` and cropped it in the middle, and
 * this is that rule, away from the canvas so a test reads it.
 *
 * @param width The width of the picture, in pixels.
 * @param height The height of the picture, in pixels.
 * @param isTiled Whether the texture repeats over its faces.
 *
 * @returns The side of the square, or `undefined` when the picture keeps its own size (it stretches over its face).
 */
export function normalisedSideOf(width: number, height: number, isTiled: boolean): number | undefined {
  const side = Math.min(width, height)

  if (!isTiled || side <= 1) {
    return undefined
  }

  return floorPowerOfTwoOf(side)
}

/**
 * The format the archive writes a picture in.
 *
 * @remarks
 * A JPEG is written again as a **baseline** JPEG, which is the one the engine decodes; every other file is written as a
 * PNG, because a browser has no encoder of a BMP, and the engine reads the format from the bytes and not from the name.
 *
 * @param name The name the level calls the texture.
 *
 * @returns The mime type of the file.
 */
export function textureTypeOf(name: string): string {
  if (isJpegOf(name)) {
    return 'image/jpeg'
  }

  return 'image/png'
}

/**
 * Reads a texture file again, so the engine of the game can load it.
 *
 * @remarks
 * A **tiled** texture becomes a square of the floor power of two of its smallest side, cropped in the middle (the
 * `fit: 'cover'` of the old generator); a JPEG becomes a baseline JPEG, and every other file a PNG (the engine reads the
 * format from the bytes, so the name of a `.bmp` stays). A texture whose bytes the browser can not decode (a format the
 * `createImageBitmap` does not know) comes back as it is: the archive keeps the picture of the author, and the engine
 * says what it can about it.
 *
 * @param bytes The file of the texture.
 * @param name The name the level calls the texture, which the format of the file is read from.
 * @param isTiled Whether the texture repeats over its faces (a face with the `Tiled` flag).
 *
 * @returns The bytes of the file the archive writes.
 */
export async function normaliseTextureOf(bytes: ArrayBuffer, name: string, isTiled: boolean): Promise<ArrayBuffer> {
  let bitmap: ImageBitmap

  try {
    bitmap = await createImageBitmap(new Blob([bytes]))
  } catch {
    return bytes
  }

  const source = Math.min(bitmap.width, bitmap.height)
  const size = normalisedSideOf(bitmap.width, bitmap.height, isTiled)
  const canvas = new OffscreenCanvas(size ?? bitmap.width, size ?? bitmap.height)
  const context = canvas.getContext('2d')

  if (context === null) {
    bitmap.close()

    return bytes
  }

  context.imageSmoothingQuality = 'high'

  if (size === undefined) {
    context.drawImage(bitmap, 0, 0)
  } else {
    // the cover of the old generator: the square in the middle of the picture, at the size of a power of two
    const left = Math.floor((bitmap.width - source) / 2)
    const top = Math.floor((bitmap.height - source) / 2)

    context.drawImage(bitmap, left, top, source, source, 0, 0, size, size)
  }

  bitmap.close()

  const blob = await canvas.convertToBlob({ type: textureTypeOf(name), quality: 0.95 })

  return await blob.arrayBuffer()
}
