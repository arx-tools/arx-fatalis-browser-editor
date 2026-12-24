import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import JSZip from 'jszip'
import { archiveFormatOf, openArchive } from '../../../../../src/editor/modules/level/source/archive.ts'
import { readLevelFileOf } from '../../../../../src/editor/modules/level/minimap/minimap.ts'

/**
 * Reads one archive fixture.
 *
 * @param name The name of the file in the fixtures folder.
 *
 * @returns The bytes of the fixture.
 */
async function fixtureOf(name: string): Promise<ArrayBuffer> {
  const data = await readFile(fileURLToPath(new URL(`../../../../e2e/fixtures/archives/${name}`, import.meta.url)))

  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}

/**
 * Builds a ZIP of the files the test writes into it.
 *
 * @param files The bytes of every file, by its path.
 *
 * @returns The bytes of the ZIP.
 */
async function zipOf(files: Record<string, string>): Promise<ArrayBuffer> {
  const archive = new JSZip()

  for (const [path, content] of Object.entries(files)) {
    archive.file(path, content)
  }

  return await archive.generateAsync({ type: 'arraybuffer' })
}

/**
 * Reads the text of bytes the reader gave back.
 *
 * @param bytes The bytes, or `undefined`.
 *
 * @returns The text, or `undefined`.
 */
function textOf(bytes: ArrayBuffer | undefined): string | undefined {
  if (bytes === undefined) {
    return undefined
  }

  return new TextDecoder().decode(bytes)
}

/**
 * Reads the level files and the manifest of one fixture, and checks them.
 *
 * @param name The name of the fixture.
 */
async function assertArchiveOf(name: string): Promise<void> {
  const archive = await openArchive(await fixtureOf(name))
  const manifest = textOf(await archive.readByPath('manifest.json')) ?? ''
  const parsed = JSON.parse(manifest) as { readonly name?: string }
  const dlf = await archive.read('graph/levels/level1/level1.dlf')
  const fts = await archive.readByPath('game/graph/levels/level1/fast.fts')
  const texture = await archive.read('jorge-[stone].jpg')

  assert.equal(parsed.name, 'Mini archive fixture', name)
  assert.equal(dlf?.byteLength, 8551, name)
  assert.equal(fts?.byteLength, 1666, name)
  assert.equal(texture?.byteLength, 3151, name)

  await archive.close()
}

void describe('archiveFormatOf', () => {
  void it('reads the magic bytes of the formats the editor opens', async () => {
    assert.equal(archiveFormatOf(await fixtureOf('mini-level.zip')), 'zip')
    assert.equal(archiveFormatOf(await fixtureOf('mini-level.rar')), 'rar')
    assert.equal(archiveFormatOf(await fixtureOf('mini-level.7z')), '7z')
    assert.equal(archiveFormatOf(await fixtureOf('mini-level.tar')), 'tar')
    assert.equal(archiveFormatOf(await fixtureOf('mini-level.tar.gz')), 'gzip')
  })

  void it('does not take a random file for an archive', () => {
    const data = new TextEncoder().encode('this is not an archive').buffer

    assert.equal(archiveFormatOf(data), 'unknown')
  })
})

void describe('openArchive', () => {
  void it('reads the level and the manifest of every supported archive', async () => {
    const zip = await fixtureOf('mini-level.zip')

    assert.ok(zip.byteLength > 0)
    await assertArchiveOf('mini-level.zip')
    await assertArchiveOf('mini-level.rar')
    await assertArchiveOf('mini-level.7z')
    await assertArchiveOf('mini-level.tar')
    await assertArchiveOf('mini-level.tar.gz')
  })

  void it('keeps an archive under the same bytes open once', async () => {
    const data = await fixtureOf('mini-level.rar')
    const first = await openArchive(data)
    const second = await openArchive(data)

    assert.equal(first, second)

    await first.close()
  })

  void it('strips one common top-level folder, and keeps the game roots', async () => {
    const wrapped = await openArchive(
      await zipOf({
        'The Ylsid Cathedral/game/graph/levels/level8/fast.fts': 'fts',
        'The Ylsid Cathedral/graph/levels/level8/level8.dlf': 'dlf',
      }),
    )
    const rooted = await openArchive(
      await zipOf({
        'graph/levels/level8/level8.dlf': 'dlf',
        'localisation/xtext_english_002.ini': 'text',
      }),
    )

    assert.deepEqual(
      wrapped.entries.map((entry) => {
        return entry.path
      }),
      ['game/graph/levels/level8/fast.fts', 'graph/levels/level8/level8.dlf'],
    )
    assert.equal(textOf(await wrapped.readByPath('graph/levels/level8/level8.dlf')), 'dlf')
    assert.deepEqual(
      rooted.entries.map((entry) => {
        return entry.path
      }),
      ['graph/levels/level8/level8.dlf', 'localisation/xtext_english_002.ini'],
    )
  })

  void it('says when the bytes are not a supported archive', async () => {
    const data = new TextEncoder().encode('this is not an archive').buffer

    await assert.rejects(
      (async (): Promise<unknown> => {
        return await openArchive(data)
      })(),
      /not a supported archive/u,
    )
  })

  void it('gives undefined for a file the archive does not have', async () => {
    const archive = await openArchive(await fixtureOf('mini-level.zip'))

    assert.equal(await archive.read('no/such/file.ftl'), undefined)
    assert.equal(await archive.readByPath('no/such/file.ftl'), undefined)
  })

  void it('reads a level file of a RAR through the reader of the minimap', async () => {
    const bytes = await readLevelFileOf(
      'graph/obj3d/textures/jorge-[stone].jpg',
      new Map(),
      await fixtureOf('mini-level.rar'),
    )

    assert.equal(bytes?.byteLength, 3151)
  })
})
