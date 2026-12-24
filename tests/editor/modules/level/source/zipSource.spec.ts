import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import {
  createZipLevelSource,
  createZipUrlLevelSource,
  readLevelFromZip,
  sourceLevelPathsOf,
  zipFetchUrl,
} from '../../../../../src/editor/modules/level/source/zipSource.ts'

/**
 * Builds a zip in memory.
 *
 * @remarks
 * The three files of a level do not have to be real ones: the reader unpacks them and hands the bytes over, the parsing
 * is the generator's. So a test file is a few bytes with a name, and what the test asserts is which bytes came out.
 *
 * @param files The path of every file and its content.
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
 * Reads the bytes of a level file as text.
 *
 * @param data The bytes.
 *
 * @returns The text of the file.
 */
function textOf(data: ArrayBuffer): string {
  return new TextDecoder().decode(data)
}

/**
 * The three files of a level at the paths the game installs them to.
 *
 * @param level The name of the level folder: `level1`.
 * @param mark What the content of the files says, so a test can tell them apart.
 *
 * @returns The files of the zip.
 */
function installedLevel(level: string, mark: string): Record<string, string> {
  return {
    [`game/graph/levels/${level}/fast.fts`]: `fts-${mark}`,
    [`graph/levels/${level}/${level}.dlf`]: `dlf-${mark}`,
    [`graph/levels/${level}/${level}.llf`]: `llf-${mark}`,
    'graph/obj3d/textures/[wood]-floor.jpg': 'jpg',
    'sfx/click.wav': 'wav',
  }
}

void describe('the editor files of a zip', () => {
  void it('reads the names of the rooms and the groups of the faces', async () => {
    const level = await readLevelFromZip(
      await zipOf({
        ...installedLevel('level8', 'a'),
        'editor/rooms.json': JSON.stringify({ version: 1, roomNames: { '1': 'The yard' } }),
        'editor/groups.json': JSON.stringify({ version: 1, groups: [{ id: 1, name: 'the floor', faces: [0, 1] }] }),
      }),
      'level8.zip',
    )

    assert.deepEqual(level.rooms, { '1': 'The yard' })
    assert.deepEqual(level.groups, [{ id: 1, name: 'the floor', faces: [0, 1] }])
  })

  void it('reads none of them from a zip of the game', async () => {
    const level = await readLevelFromZip(await zipOf(installedLevel('level8', 'a')), 'level8.zip')

    assert.equal(level.rooms, undefined)
    assert.equal(level.groups, undefined)
  })

  void it('hands them to the source once the zip is read', async () => {
    const source = createZipLevelSource(
      'level8.zip',
      await zipOf({
        ...installedLevel('level8', 'a'),
        'editor/rooms.json': JSON.stringify({ version: 1, roomNames: { '1': 'The yard' } }),
        'editor/groups.json': JSON.stringify({ version: 1, groups: [{ id: 2, name: '', faces: [] }] }),
      }),
    )

    assert.equal(source.rooms(), undefined)
    assert.equal(source.groups(), undefined)

    await source.load()

    assert.deepEqual(source.rooms(), { '1': 'The yard' })
    assert.deepEqual(source.groups(), [{ id: 2, name: '', faces: [] }])
  })

  void it('hands the .rooms source to the source once the zip is read', async () => {
    const roomsSource = 'room add 500 350 500 room\n'
    const source = createZipLevelSource(
      'level8.zip',
      await zipOf({ ...installedLevel('level8', 'a'), 'editor/source.rooms': roomsSource }),
    )

    assert.equal(source.roomsSource(), undefined)

    await source.load()

    assert.equal(source.roomsSource(), roomsSource)
  })
})

/**
 * Reads one archive fixture.
 *
 * @param name The name of the file in the fixtures folder.
 *
 * @returns The bytes of the fixture.
 */
async function archiveFixtureOf(name: string): Promise<ArrayBuffer> {
  const data = await readFile(fileURLToPath(new URL(`../../../../e2e/fixtures/archives/${name}`, import.meta.url)))

  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}

/**
 * Reads a level out of one archive fixture, and checks its files and its source paths.
 *
 * @param name The name of the fixture.
 */
async function assertArchiveLevelOf(name: string): Promise<void> {
  const data = await archiveFixtureOf(name)
  const level = await readLevelFromZip(data, name)

  assert.equal(level.label, 'Mini archive fixture', name)
  assert.equal(level.files.fts.byteLength, 1666, name)
  assert.equal(level.files.dlf.byteLength, 8551, name)
  assert.equal(level.files.llf.byteLength, 110, name)
  assert.deepEqual(sourceLevelPathsOf(data).toSorted(), [
    'game/graph/levels/level1/fast.fts',
    'graph/levels/level1/level1.dlf',
    'graph/levels/level1/level1.llf',
  ])
}

void describe('readLevelFromZip with an archive other than ZIP', () => {
  void it('reads a RAR, 7z, TAR and tar.gz level from the fixtures', async () => {
    const rar = await archiveFixtureOf('mini-level.rar')

    assert.ok(rar.byteLength > 0)
    await assertArchiveLevelOf('mini-level.rar')
    await assertArchiveLevelOf('mini-level.7z')
    await assertArchiveLevelOf('mini-level.tar')
    await assertArchiveLevelOf('mini-level.tar.gz')
  })
})

void describe('readLevelFromZip', () => {
  void it('reads the three files of a level from the paths of the game', async () => {
    const level = await readLevelFromZip(await zipOf(installedLevel('level8', 'a')), 'level8.zip')

    assert.equal(textOf(level.files.fts), 'fts-a')
    assert.equal(textOf(level.files.dlf), 'dlf-a')
    assert.equal(textOf(level.files.llf), 'llf-a')
  })

  void it('opens the source the editor kept, with the steps it made on it', async () => {
    const record = { version: 1, kind: 'deleteFaces', faces: [0] }
    const level = await readLevelFromZip(
      await zipOf({
        ...installedLevel('level8', 'result'),
        'editor/source/game/graph/levels/level8/fast.fts': 'fts-source',
        'editor/source/graph/levels/level8/level8.dlf': 'dlf-source',
        'editor/source/graph/levels/level8/level8.llf': 'llf-source',
        'editor/settings.json': JSON.stringify({
          history: { version: 2, fingerprint: 'abc:10', records: [record], position: 1 },
        }),
      }),
      'level8.zip',
    )

    // the steps are indices of the source: the level they belong to is what the editor opens
    assert.equal(textOf(level.files.fts), 'fts-source')
    assert.equal(textOf(level.files.dlf), 'dlf-source')
    assert.equal(textOf(level.files.llf), 'llf-source')
    assert.equal(level.settings?.history?.fingerprint, 'abc:10')
    assert.deepEqual(level.settings?.history?.records, [record])
    assert.equal(level.settings?.history?.position, 1)
  })

  void it('opens the result when the editor kept a source without steps', async () => {
    // a source without the steps that were made on it says nothing: the level of the archive is the result
    const level = await readLevelFromZip(
      await zipOf({
        ...installedLevel('level8', 'result'),
        'editor/source/game/graph/levels/level8/fast.fts': 'fts-source',
        'editor/source/graph/levels/level8/level8.dlf': 'dlf-source',
        'editor/source/graph/levels/level8/level8.llf': 'llf-source',
      }),
      'level8.zip',
    )

    assert.equal(textOf(level.files.fts), 'fts-result')
    assert.equal(level.settings, undefined)
  })

  void it('reads the .rooms source of the archive', async () => {
    const source = 'room add 500 350 500 room\n'
    const level = await readLevelFromZip(
      await zipOf({
        ...installedLevel('level8', 'result'),
        'editor/source.rooms': source,
      }),
      'level8.zip',
    )

    assert.equal(level.roomsSource, source)
    // without a history or an additive mode, the source does not change which level the archive opens
    assert.equal(textOf(level.files.fts), 'fts-result')
  })

  void it('opens the level of the files of an additive source, even when the archive carries no steps', async () => {
    const level = await readLevelFromZip(
      await zipOf({
        ...installedLevel('level8', 'result'),
        'editor/source/game/graph/levels/level8/fast.fts': 'fts-source',
        'editor/source/graph/levels/level8/level8.dlf': 'dlf-source',
        'editor/source/graph/levels/level8/level8.llf': 'llf-source',
        'editor/source.rooms': 'room add 500 350 500 room\n',
        'editor/settings.json': JSON.stringify({ roomsSourceMode: 'additive' }),
      }),
      'level8.zip',
    )

    // the additive source adds to this level, so it is what the editor opens, and not the result it made
    assert.equal(textOf(level.files.fts), 'fts-source')
    assert.equal(textOf(level.files.dlf), 'dlf-source')
    assert.equal(textOf(level.files.llf), 'llf-source')
    assert.equal(level.settings?.roomsSourceMode, 'additive')
  })

  void it('keeps the result of a blank level source, when the archive carries no steps', async () => {
    const level = await readLevelFromZip(
      await zipOf({
        ...installedLevel('level8', 'result'),
        'editor/source/game/graph/levels/level8/fast.fts': 'fts-source',
        'editor/source/graph/levels/level8/level8.dlf': 'dlf-source',
        'editor/source/graph/levels/level8/level8.llf': 'llf-source',
        'editor/source.rooms': 'room add 500 350 500 room\n',
        'editor/settings.json': JSON.stringify({ roomsSourceMode: 'own' }),
      }),
      'level8.zip',
    )

    assert.equal(textOf(level.files.fts), 'fts-result')
    assert.equal(level.settings?.roomsSourceMode, 'own')
  })

  void it('reads the pose of the camera from the settings, with no steps and no source', async () => {
    const camera = { position: [100, 200, 300], rotation: [0, 90, 0] }
    const level = await readLevelFromZip(
      await zipOf({
        ...installedLevel('level8', 'result'),
        'editor/settings.json': JSON.stringify({ camera }),
      }),
      'level8.zip',
    )

    // the camera is the state of the editor, not the level: the files are the result, and the pose comes beside them
    assert.equal(textOf(level.files.fts), 'fts-result')
    assert.deepEqual(level.settings?.camera, camera)
    assert.equal(level.settings?.history, undefined)
  })

  void it('keeps the name of the zip when the zip has no manifest', async () => {
    const level = await readLevelFromZip(await zipOf(installedLevel('level8', 'a')), 'arena.zip')

    assert.equal(level.manifest, undefined)
    assert.equal(level.label, 'arena.zip')
  })

  void it('reads the manifest and takes its name for the level', async () => {
    const files = {
      ...installedLevel('level1', 'a'),
      'manifest.json': JSON.stringify({ name: 'Lalee minigame', version: '2.1.1', author: 'Lali', seed: 42 }),
    }
    const level = await readLevelFromZip(await zipOf(files), 'minigame.zip')

    assert.equal(level.label, 'Lalee minigame')
    assert.equal(level.manifest?.version, '2.1.1')
    assert.deepEqual(level.manifest?.author, { name: 'Lali' })
    assert.equal(level.manifest?.seed, 42)
  })

  void it('does not take the backup copy of a level file', async () => {
    const files = {
      ...installedLevel('level1', 'a'),
      'graph/levels/level1/level1.llf.bak': 'llf-backup',
    }
    const level = await readLevelFromZip(await zipOf(files), 'arena.zip')

    assert.equal(textOf(level.files.llf), 'llf-a')
  })

  void it('takes the level file the name of the scene asks for', async () => {
    const files = {
      'graph/levels/level7/level7.dlf': 'dlf-7',
      'graph/levels/level7/level7.llf': 'llf-7',
      'game/graph/levels/level7/fast.fts': 'fts-7',
      'graph/levels/level8/level8.dlf': 'dlf-8',
      'graph/levels/level8/level8.llf': 'llf-8',
      'game/graph/levels/level8/fast.fts': 'fts-8',
    }
    const level = await readLevelFromZip(await zipOf(files), 'two-levels.zip')

    assert.equal(textOf(level.files.fts), 'fts-7')
    assert.equal(textOf(level.files.dlf), 'dlf-7')
    assert.equal(textOf(level.files.llf), 'llf-7')
  })

  void it('takes the level the manifest lists over a copy of it', async () => {
    const files = {
      ...installedLevel('level8', 'good'),
      'backup/fast.fts': 'fts-copy',
      'backup/level8.dlf': 'dlf-copy',
      'backup/level8.llf': 'llf-copy',
      'manifest.json': JSON.stringify({
        name: 'The eighth',
        files: [
          '/home/lali/maps/eighth/game/graph/levels/level8/fast.fts',
          '/home/lali/maps/eighth/graph/levels/level8/level8.dlf',
          '/home/lali/maps/eighth/graph/levels/level8/level8.llf',
        ],
      }),
    }
    const level = await readLevelFromZip(await zipOf(files), 'with-a-copy.zip')

    // the paths of the manifest are absolute machine paths; the base names are what match the zip
    assert.equal(textOf(level.files.fts), 'fts-good')
    assert.equal(textOf(level.files.dlf), 'dlf-good')
    assert.equal(textOf(level.files.llf), 'llf-good')
  })

  void it('finds a level that is not under the levels folder', async () => {
    const files = { 'fast.fts': 'fts-root', 'level.dlf': 'dlf-root', 'level.llf': 'llf-root' }
    const level = await readLevelFromZip(await zipOf(files), 'flat.zip')

    assert.equal(textOf(level.files.fts), 'fts-root')
    assert.equal(textOf(level.files.dlf), 'dlf-root')
    assert.equal(textOf(level.files.llf), 'llf-root')
  })

  void it('says what is missing from a zip without a scene', async () => {
    const files = { 'graph/levels/level1/level1.dlf': 'dlf', 'graph/levels/level1/level1.llf': 'llf' }

    await assert.rejects(
      (async (): Promise<unknown> => {
        return await readLevelFromZip(await zipOf(files), 'broken.zip')
      })(),
      /broken\.zip has no \.fts file/u,
    )
  })

  void it('says what is missing from a zip without a description', async () => {
    const files = { 'game/graph/levels/level1/fast.fts': 'fts', 'graph/levels/level1/level1.llf': 'llf' }

    await assert.rejects(
      (async (): Promise<unknown> => {
        return await readLevelFromZip(await zipOf(files), 'broken.zip')
      })(),
      /broken\.zip has no \.dlf file/u,
    )
  })

  void it('says what is missing from a zip without a lighting file', async () => {
    const files = { 'game/graph/levels/level1/fast.fts': 'fts', 'graph/levels/level1/level1.dlf': 'dlf' }

    await assert.rejects(
      (async (): Promise<unknown> => {
        return await readLevelFromZip(await zipOf(files), 'broken.zip')
      })(),
      /broken\.zip has no \.llf file/u,
    )
  })

  void it('says when the file is not an archive at all', async () => {
    const notAZip = new TextEncoder().encode('this is not a zip')

    await assert.rejects(
      (async (): Promise<unknown> => {
        return await readLevelFromZip(notAZip.buffer, 'note.txt')
      })(),
      /note\.txt is not a supported archive/u,
    )
  })
})

void describe('createZipLevelSource', () => {
  void it('has no manifest before the zip is read', () => {
    const source = createZipLevelSource('level8.zip', new ArrayBuffer(0))

    assert.equal(source.manifest(), undefined)
    assert.equal(source.settings(), undefined)
  })

  void it('keeps what the zip carries, once the level is loaded', async () => {
    const camera = { position: [100, 200, 300], rotation: [0, 90, 0] }
    const files = {
      ...installedLevel('level8', 'a'),
      'manifest.json': JSON.stringify({ name: 'Lalee minigame', seed: 42 }),
      'editor/settings.json': JSON.stringify({ camera }),
    }
    const source = createZipLevelSource('level8.zip', await zipOf(files))

    await source.load()

    assert.equal(source.manifest()?.name, 'Lalee minigame')
    assert.deepEqual(source.settings()?.camera, camera)
  })

  void it('reads the zip when the level is loaded', async () => {
    const source = createZipLevelSource('level8.zip', await zipOf(installedLevel('level8', 'a')))
    const files = await source.load()

    assert.equal(source.label, 'level8.zip')
    assert.equal(textOf(files.fts), 'fts-a')
    assert.equal(textOf(files.dlf), 'dlf-a')
    assert.equal(textOf(files.llf), 'llf-a')
  })
})

void describe('zipFetchUrl', () => {
  void it('takes a url the browser can fetch as it is', () => {
    assert.equal(zipFetchUrl('https://example.com/x.zip', true), 'https://example.com/x.zip')
    assert.equal(zipFetchUrl('https://example.com/x.zip', false), 'https://example.com/x.zip')
    assert.equal(zipFetchUrl('levels/x.zip', true), 'levels/x.zip')
  })

  void it('asks the development server for a file of the disk', () => {
    // the browser can not read a file url of a page served over http: the server of the editor serves it instead
    assert.equal(zipFetchUrl('file:///home/lali/maps/x.zip', true), '/__local-zip?path=%2Fhome%2Flali%2Fmaps%2Fx.zip')
    assert.equal(zipFetchUrl('/home/lali/maps/x.zip', true), '/__local-zip?path=%2Fhome%2Flali%2Fmaps%2Fx.zip')
  })

  void it('says why a file url can not be read without the development server', () => {
    assert.throws(() => {
      return zipFetchUrl('file:///home/lali/maps/x.zip', false)
    }, /needs its development server/u)
    // a plain path of the site is a url there: only a file url names a file for sure
    assert.equal(zipFetchUrl('/editor/maps/x.zip', false), '/editor/maps/x.zip')
  })
})

void describe('createZipUrlLevelSource', () => {
  void it('downloads the zip and reads the level out of it', async () => {
    const data = await zipOf(installedLevel('level8', '8'))
    // the development server serves the files of the disk; the tests take that side, node has no dev server
    const source = createZipUrlLevelSource('file:///home/lali/x.zip', true)
    const calls: string[] = []

    async function fetchImpl(input: string | URL | Request): Promise<Response> {
      // the test asks for the url the source built, and it builds strings
      if (typeof input === 'string') {
        calls.push(input)
      }

      await Promise.resolve()

      return new Response(data)
    }

    assert.equal(source.label, 'x.zip')
    assert.equal(source.data(), undefined)

    const files = await source.load(fetchImpl)

    assert.deepEqual(calls, ['/__local-zip?path=%2Fhome%2Flali%2Fx.zip'])
    assert.deepEqual([textOf(files.dlf), textOf(files.fts), textOf(files.llf)], ['dlf-8', 'fts-8', 'llf-8'])
    assert.equal(source.data()?.byteLength, data.byteLength)
  })

  void it('says why a download failed', async () => {
    const source = createZipUrlLevelSource('https://example.com/x.zip')

    async function fetchImpl(): Promise<Response> {
      await Promise.resolve()

      return new Response(null, { status: 404, statusText: 'Not Found' })
    }

    await assert.rejects(
      (async (): Promise<unknown> => {
        return await source.load(fetchImpl)
      })(),
      /Failed to download https:\/\/example\.com\/x\.zip: 404 Not Found/u,
    )
    assert.equal(source.data(), undefined)
  })
})
