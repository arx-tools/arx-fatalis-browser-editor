import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import JSZip from 'jszip'
import {
  base64OfBytes,
  bytesOfBase64,
  zipFilesWithAssetsOf,
} from '../../../../../src/editor/modules/level/assets/assetFiles.ts'
import { type ZipFiles, zipFilesOf } from '../../../../../src/editor/modules/level/source/zipFiles.ts'

/**
 * The bytes of a small list, for the round trips of the test.
 *
 * @param values The byte values to put in the buffer.
 *
 * @returns The buffer with those bytes.
 */
function bytesOf(...values: number[]): ArrayBuffer {
  return Uint8Array.from(values).buffer
}

/**
 * Builds a zip of the test, and its reader.
 *
 * @param files The files of the zip, by their path.
 *
 * @returns The reader that can open the files of the archive.
 */
async function zipReaderOf(files: ReadonlyMap<string, ArrayBuffer>): Promise<ZipFiles> {
  const archive = new JSZip()

  for (const [path, bytes] of files) {
    archive.file(path, new Uint8Array(bytes))
  }

  return await zipFilesOf(await archive.generateAsync({ type: 'arraybuffer' }))
}

void describe('base64 of the assets of a history record', () => {
  void it('writes the base64 of the bytes, and reads it back', () => {
    const bytes = bytesOf(0, 1, 2, 127, 128, 255)

    assert.equal(base64OfBytes(bytes), 'AAECf4D/')
    assert.deepEqual([...new Uint8Array(bytesOfBase64('AAECf4D/'))], [...new Uint8Array(bytes)])
  })

  void it('reads a base64 without padding, and ignores the whitespace around it', () => {
    assert.deepEqual([...new Uint8Array(bytesOfBase64(' AQID\n'))], [1, 2, 3])
  })
})

void describe('zipFilesWithAssetsOf', () => {
  void it('is no reader when the level has neither a zip nor an asset', () => {
    assert.equal(zipFilesWithAssetsOf(undefined, new Map()), undefined)
  })

  void it('reads the assets before the zip, by path and by the name of a texture', async () => {
    const asset = bytesOf(1)
    const zipAsset = bytesOf(2)
    const inTheZip = bytesOf(3)
    const assets = new Map([
      ['graph/obj3d/textures/custom.jpg', asset],
      ['graph/obj3d/interactive/npc/human_base/human_base.asl', zipAsset],
    ])
    const reader = zipFilesWithAssetsOf(
      await zipReaderOf(
        new Map([
          ['graph/obj3d/textures/custom.jpg', inTheZip],
          ['graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl', inTheZip],
        ]),
      ),
      assets,
    )

    assert.notEqual(reader, undefined)
    assert.deepEqual([...new Uint8Array((await reader?.read('custom.jpg')) ?? bytesOf())], [1])
    assert.deepEqual([...new Uint8Array((await reader?.read('custom.bmp')) ?? bytesOf())], [1])
    assert.deepEqual(
      [
        ...new Uint8Array(
          (await reader?.readByPath('graph/obj3d/interactive/npc/human_base/human_base.asl')) ?? bytesOf(),
        ),
      ],
      [2],
    )
    assert.deepEqual(
      [
        ...new Uint8Array(
          (await reader?.readByPath('graph/obj3d/interactive/npc/human_base/human_base_0118/human_base.asl')) ??
            bytesOf(),
        ),
      ],
      [3],
    )
    assert.equal(await reader?.read('nothing'), undefined)
  })
})
