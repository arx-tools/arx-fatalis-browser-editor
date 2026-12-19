import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  antialiasColorKey,
  applyColorKey,
  averageColorOfPixels,
} from '../../../../src/editor/modules/textures/image.ts'

void describe('averageColorOfPixels', () => {
  void it('gives the average of the pixels', () => {
    // two opaque pixels: the average of each channel
    const pixels = new Uint8ClampedArray([10, 20, 30, 255, 30, 40, 50, 255])

    assert.deepEqual(averageColorOfPixels(pixels, 2, 1), [20, 30, 40])
  })

  void it('leaves the transparent pixels out', () => {
    // the second pixel is transparent: its color, even a white one, is not part of the average of the fence
    const pixels = new Uint8ClampedArray([10, 20, 30, 255, 255, 255, 255, 0])

    assert.deepEqual(averageColorOfPixels(pixels, 2, 1), [10, 20, 30])
  })

  void it('rounds the average to whole bytes', () => {
    // the average of the red channel is 10.67
    const pixels = new Uint8ClampedArray([10, 0, 0, 255, 11, 0, 0, 255, 11, 0, 0, 255])

    assert.deepEqual(averageColorOfPixels(pixels, 3, 1), [11, 0, 0])
  })

  void it('gives nothing when every pixel is transparent', () => {
    const pixels = new Uint8ClampedArray([10, 20, 30, 0, 40, 50, 60, 0])

    assert.equal(averageColorOfPixels(pixels, 2, 1), undefined)
  })

  void it('gives nothing for no pixel', () => {
    assert.equal(averageColorOfPixels(new Uint8ClampedArray(), 0, 0), undefined)
  })
})

/**
 * The column and the row of a pixel.
 */
type PixelPosition = {
  readonly x: number
  readonly y: number
}

/**
 * Puts a pixel into a buffer of an image.
 *
 * @param pixels The pixels, RGBA, four bytes each.
 * @param width The width of the image, in pixels.
 * @param position The column and the row of the pixel.
 * @param color The color and the alpha of the pixel.
 */
function setPixel(
  pixels: Uint8ClampedArray,
  width: number,
  position: PixelPosition,
  color: readonly [number, number, number, number],
): void {
  const row = position.y * width
  const column = row + position.x
  const offset = column * 4

  pixels[offset] = color[0]
  pixels[offset + 1] = color[1]
  pixels[offset + 2] = color[2]
  pixels[offset + 3] = color[3]
}

/**
 * Reads the alpha of a pixel of an image.
 *
 * @param pixels The pixels, RGBA, four bytes each.
 * @param width The width of the image, in pixels.
 * @param x The column of the pixel.
 * @param y The row of the pixel.
 *
 * @returns The alpha of the pixel.
 */
function alphaOf(pixels: Uint8ClampedArray, width: number, x: number, y: number): number {
  const row = y * width
  const column = row + x
  const offset = column * 4

  return pixels[offset + 3] ?? 0
}

/**
 * Builds a transparent image of a size.
 *
 * @param width The width of the image, in pixels.
 * @param height The height of the image, in pixels.
 *
 * @returns The pixels, black and transparent.
 */
function transparentImageOf(width: number, height: number): Uint8ClampedArray {
  return new Uint8ClampedArray(width * height * 4)
}

void describe('antialiasColorKey', () => {
  void it('leaves a flat area alone', () => {
    const pixels = transparentImageOf(3, 3)

    for (let y = 0; y < 3; y = y + 1) {
      for (let x = 0; x < 3; x = x + 1) {
        setPixel(pixels, 3, { x, y }, [255, 255, 255, 255])
      }
    }

    antialiasColorKey(pixels, 3, 3)

    const alphas: number[] = []

    for (let index = 0; index < 9; index = index + 1) {
      const offset = index * 4

      alphas.push(pixels[offset + 3] ?? 0)
    }

    assert.deepEqual(alphas, [255, 255, 255, 255, 255, 255, 255, 255, 255])
  })

  void it('splits the alpha of a diagonal edge', () => {
    // two covered pixels on the diagonal of a 2x2 block: the antialiaser assumes a 1:1 line between them
    const pixels = transparentImageOf(2, 2)

    setPixel(pixels, 2, { x: 0, y: 0 }, [255, 255, 255, 255])
    setPixel(pixels, 2, { x: 1, y: 1 }, [255, 255, 255, 255])

    antialiasColorKey(pixels, 2, 2)

    assert.equal(alphaOf(pixels, 2, 0, 0), 224)
    assert.equal(alphaOf(pixels, 2, 1, 1), 224)
    assert.equal(alphaOf(pixels, 2, 1, 0), 31)
    assert.equal(alphaOf(pixels, 2, 0, 1), 31)
  })

  void it('leaves a single pixel alone', () => {
    const pixels = transparentImageOf(3, 3)

    setPixel(pixels, 3, { x: 1, y: 1 }, [255, 255, 255, 255])

    antialiasColorKey(pixels, 3, 3)

    assert.equal(alphaOf(pixels, 3, 1, 1), 255)
    assert.equal(alphaOf(pixels, 3, 0, 0), 0)
  })

  void it('keeps the covered side covered and the holes transparent', () => {
    // a diamond: the corners of its edges are the shapes the antialiaser works on
    const size = 9
    const pixels = transparentImageOf(size, size)

    for (let y = 0; y < size; y = y + 1) {
      for (let x = 0; x < size; x = x + 1) {
        if (Math.abs(x - 4) + Math.abs(y - 4) <= 3) {
          setPixel(pixels, size, { x, y }, [255, 255, 255, 255])
        }
      }
    }

    const before = Uint8ClampedArray.from(pixels)

    antialiasColorKey(pixels, size, size)

    const problems: string[] = []
    let partial = 0

    for (let y = 0; y < size; y = y + 1) {
      for (let x = 0; x < size; x = x + 1) {
        const alpha = alphaOf(pixels, size, x, y)
        const wasCovered = alphaOf(before, size, x, y) > 127

        if (wasCovered && alpha <= 127) {
          problems.push(`the covered pixel ${x},${y} lost its alpha`)
        }

        if (!wasCovered && alpha > 127) {
          problems.push(`the hole ${x},${y} got the alpha of a covered pixel`)
        }

        if (alpha !== 0 && alpha !== 255) {
          partial = partial + 1
        }
      }
    }

    assert.deepEqual(problems, [])
    assert.ok(partial > 0, 'the antialiaser left the edge of the diamond hard')
  })
})

void describe('applyColorKey', () => {
  void it('makes the black pixels transparent and keeps the others', () => {
    const pixels = new Uint8ClampedArray([0, 0, 0, 255, 10, 20, 30, 255])

    applyColorKey(pixels, 2, 1)

    // the hole takes the color of its opaque neighbor, so a filter does not mix black into it
    assert.deepEqual([...pixels], [10, 20, 30, 0, 10, 20, 30, 255])
  })

  void it('gives the transparent pixels the color of an opaque neighbor', () => {
    const pixels = new Uint8ClampedArray([10, 20, 30, 255, 0, 0, 0, 255])

    applyColorKey(pixels, 2, 1)

    assert.deepEqual([...pixels], [10, 20, 30, 255, 10, 20, 30, 0])
  })

  void it('antialiases the diagonal edge of the key', () => {
    // a white diagonal line on a black ground: the key makes the ground transparent, and the antialiaser softens
    // the staircase of the line
    const size = 4
    const pixels = transparentImageOf(size, size)

    for (let index = 0; index < size; index = index + 1) {
      setPixel(pixels, size, { x: index, y: index }, [255, 255, 255, 255])
    }

    applyColorKey(pixels, size, size)

    // the covered side of the diagonal keeps more than half of its alpha, the other side less
    assert.equal(alphaOf(pixels, size, 0, 0), 224)
    assert.equal(alphaOf(pixels, size, 1, 0), 31)
    assert.equal(alphaOf(pixels, size, 0, 1), 31)

    // the colors of the softly transparent pixels come from the line, not from the black ground
    assert.deepEqual([...pixels.slice(4, 8)], [255, 255, 255, 31])
  })

  void it('leaves an image without a color key alone', () => {
    const pixels = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255])

    applyColorKey(pixels, 2, 1)

    assert.deepEqual([...pixels], [10, 20, 30, 255, 40, 50, 60, 255])
  })
})
