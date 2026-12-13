import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import JSZip from 'jszip'
import { zipFilesOf } from '../../../../../src/editor/modules/level/source/zipFiles.ts'

/**
 * Builds a zip of the files the test writes into it.
 *
 * @param files The bytes of every file, by its path.
 *
 * @returns The bytes of the zip.
 */
async function zipOf(files: Record<string, string>): Promise<ArrayBuffer> {
  const archive = new JSZip()

  for (const [path, content] of Object.entries(files)) {
    archive.file(path, content)
  }

  return await archive.generateAsync({ type: 'arraybuffer' })
}

/**
 * Reads the text of a file the reader gave back.
 *
 * @param bytes The bytes of the file, or `undefined`.
 *
 * @returns The text of the file, or `undefined`.
 */
function textOf(bytes: ArrayBuffer | undefined): string | undefined {
  if (bytes === undefined) {
    return undefined
  }

  return new TextDecoder().decode(bytes)
}

void describe('zipFilesOf', () => {
  void it('reads a file by its path, whatever the case of the zip', async () => {
    const zip = await zipOf({
      'GRAPH/obj3d/interactive/npc/human_base/human_base.ftl': 'the model',
    })
    const files = await zipFilesOf(zip)

    assert.equal(textOf(await files.read('graph/obj3d/interactive/npc/human_base/human_base.ftl')), 'the model')
  })

  void it('reads a file the zip keeps under another root', async () => {
    const zip = await zipOf({
      'my level/graph/obj3d/interactive/npc/human_base/human_base.ftl': 'the model',
    })
    const files = await zipFilesOf(zip)

    assert.equal(textOf(await files.read('graph/obj3d/interactive/npc/human_base/human_base.ftl')), 'the model')
  })

  void it('reads a file by its name, the way a flat zip keeps it', async () => {
    const zip = await zipOf({ 'human_base.ftl': 'the model' })
    const files = await zipFilesOf(zip)

    assert.equal(textOf(await files.read('graph/obj3d/interactive/npc/human_base/human_base.ftl')), 'the model')
    // a texture of a model comes by its name too
    assert.equal(textOf(await files.read('human_base.ftl')), 'the model')
  })

  void it('finds a texture the FTL names as a bmp and the zip keeps as a jpg', async () => {
    const zip = await zipOf({ 'graph/obj3d/textures/npc_gore.jpg': 'the texture' })
    const files = await zipFilesOf(zip)

    assert.equal(textOf(await files.read('npc_gore.bmp')), 'the texture')
  })

  void it('does not swap the extension of a model', async () => {
    const zip = await zipOf({ 'human_base.bmp': 'a texture' })
    const files = await zipFilesOf(zip)

    // an FTL is not a texture: the file of another extension is not the model
    assert.equal(await files.read('human_base.ftl'), undefined)
  })

  void it('gives undefined for a file the zip does not have', async () => {
    const zip = await zipOf({ 'human_base.ftl': 'the model' })
    const files = await zipFilesOf(zip)

    assert.equal(await files.read('graph/obj3d/interactive/npc/rat_base/rat_base.ftl'), undefined)
  })
})

void describe('zipFilesOf.readByPath', () => {
  void it('does not take the file of another folder with the same name', async () => {
    const zip = await zipOf({
      'graph/obj3d/interactive/system/marker/marker_0001/marker.asl': 'the instance script',
      'graph/obj3d/interactive/system/marker/marker_0002/marker.asl': 'the other instance script',
    })
    const files = await zipFilesOf(zip)

    // the zip has no main script: the reader of the path leaves it out, where the one of the name took the first
    // instance of the model (2026-12-13, the owner)
    assert.equal(await files.readByPath('graph/obj3d/interactive/system/marker/marker.asl'), undefined)
    assert.equal(
      textOf(await files.readByPath('graph/obj3d/interactive/system/marker/marker_0002/marker.asl')),
      'the other instance script',
    )
  })

  void it('finds the file the zip keeps under another root', async () => {
    const zip = await zipOf({
      'basketball/graph/obj3d/interactive/system/marker/marker_0001/marker.asl': 'the instance script',
    })
    const files = await zipFilesOf(zip)

    assert.equal(
      textOf(await files.readByPath('graph/obj3d/interactive/system/marker/marker_0001/marker.asl')),
      'the instance script',
    )
  })
})
