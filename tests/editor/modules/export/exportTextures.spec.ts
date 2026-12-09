import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GENERATOR_ASSETS } from '../../../../src/generator/assets.ts'
import {
  exportTexturesFor,
  TEXTURE_FOLDER,
  type TextureOwner,
} from '../../../../src/editor/modules/export/exportTextures.ts'

/**
 * The level of the tests: the containers an imported mesh and a floor of a blank level point at, one name twice.
 *
 * @returns The owner of the textures, as the FTS holds the containers.
 */
function ownerOf(): TextureOwner {
  return {
    fts: {
      textureContainers: [
        { filename: 'jorge-[stone].jpg' },
        { filename: '[stone]_wall1.bmp' },
        { filename: '[stone]_wall1.bmp' },
      ],
    },
  }
}

/**
 * Bytes of the test, as the file of a texture would have them.
 *
 * @param name The text of the bytes.
 *
 * @returns The bytes of the file.
 */
function bytesOf(name: string): ArrayBuffer {
  return new TextEncoder().encode(name).buffer
}

/**
 * A reader of the build assets a test writes for itself.
 *
 * @param urls The urls the reader was asked for, in the order it was asked.
 * @param bytes What the reader gives back.
 *
 * @returns The reader of the export.
 */
function readerOf(urls: string[], bytes: ArrayBuffer): (url: string) => Promise<ArrayBuffer> {
  return async (url: string): Promise<ArrayBuffer> => {
    urls.push(url)
    // a reader of the build waits for a file; the test gives the bytes it wrote
    await Promise.resolve()

    return bytes
  }
}

void describe('exportTexturesFor', () => {
  void it('takes the textures of the zip of the level, with the path of the game', async () => {
    const wall = bytesOf('a wall of the level')
    const urls: string[] = []
    const textures = await exportTexturesFor(
      ownerOf(),
      { fromZip: new Map([['[stone]_wall1.bmp', wall]]) },
      readerOf(urls, bytesOf('the placeholder')),
    )

    assert.deepEqual(
      textures.textures.map((texture) => {
        return texture.path
      }),
      // the jorge comes from the build of the generator, the wall from the zip, and a name is written once
      [`${TEXTURE_FOLDER}/jorge-[stone].jpg`, `${TEXTURE_FOLDER}/[stone]_wall1.bmp`],
    )
    assert.equal(textures.skipped.length, 0)
  })

  void it('reads the own asset of the generator by its url', async () => {
    const urls: string[] = []
    const textures = await exportTexturesFor(ownerOf(), undefined, readerOf(urls, bytesOf('the placeholder')))

    assert.deepEqual(urls, [GENERATOR_ASSETS['jorge-[stone].jpg']])
    assert.deepEqual(
      textures.textures.map((texture) => {
        return texture.path
      }),
      [`${TEXTURE_FOLDER}/jorge-[stone].jpg`],
    )
    // a name no source of the editor has takes the placeholder of the generator, and the report names it
    assert.deepEqual(textures.skipped, [])
    assert.deepEqual(textures.missing, ['[stone]_wall1.bmp'])
  })

  void it('reads a tileable picture again, and leaves a stretching one alone', async () => {
    const calls: Array<{ name: string; isTiled: boolean }> = []
    const owner = {
      fts: {
        textureContainers: [
          { filename: 'jorge-[stone].jpg', id: 1 },
          { filename: '[stone]_wall1.bmp', id: 2 },
        ],
        // the wall repeats over its faces, the placeholder stretches over the one it is on
        polygons: [
          { textureContainerId: 2, flags: 2 },
          { textureContainerId: 1, flags: 0 },
        ],
      },
    }
    const textures = await exportTexturesFor(
      owner,
      { fromZip: new Map([['[stone]_wall1.bmp', bytesOf('the wall')]]) },
      readerOf([], bytesOf('the placeholder')),
      {
        normalise: (bytes: ArrayBuffer, name: string, isTiled: boolean) => {
          calls.push({ name, isTiled })

          return bytes
        },
      },
    )

    assert.deepEqual(calls, [
      { name: 'jorge-[stone].jpg', isTiled: false },
      { name: '[stone]_wall1.bmp', isTiled: true },
    ])
    assert.deepEqual(
      textures.textures.map((texture) => {
        return texture.path
      }),
      [`${TEXTURE_FOLDER}/jorge-[stone].jpg`, `${TEXTURE_FOLDER}/[stone]_wall1.bmp`],
    )
  })

  void it('leaves a texture the game has to the game', async () => {
    const textures = await exportTexturesFor(ownerOf(), undefined, readerOf([], bytesOf('the placeholder')), {
      isKnown: (name) => {
        return name === '[stone]_wall1.bmp'
      },
    })

    // the data directory of the editor answered the wall: the game finds its own file, and no placeholder stands for it
    assert.deepEqual(textures.skipped, ['[stone]_wall1.bmp'])
    assert.deepEqual(textures.missing, [])
  })

  void it('puts the placeholder into the archive when a name no source has is not the placeholder', async () => {
    const textures = await exportTexturesFor(
      { fts: { textureContainers: [{ filename: '[stone]_wall1.bmp' }] } },
      undefined,
      readerOf([], bytesOf('the placeholder')),
    )

    assert.deepEqual(
      textures.textures.map((texture) => {
        return texture.path
      }),
      [`${TEXTURE_FOLDER}/jorge-[stone].jpg`],
    )
    assert.deepEqual(textures.missing, ['[stone]_wall1.bmp'])
  })

  void it('takes the bytes of the zip over the asset of the build, for the placeholder too', async () => {
    const own = bytesOf('a jorge of the author')
    const urls: string[] = []
    const textures = await exportTexturesFor(
      ownerOf(),
      { fromZip: new Map([['jorge-[stone].jpg', own]]) },
      readerOf(urls, bytesOf('the build')),
    )

    assert.equal(textures.textures.length, 1)
    assert.deepEqual(new Uint8Array(textures.textures[0]?.bytes), new Uint8Array(own))
    assert.deepEqual(urls, [])
  })
})
