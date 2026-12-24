import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../src/editor/modules/level/blankLevel.ts'
import { exportLevelZip, levelFilePath } from '../../../../src/editor/modules/export/exportLevel.ts'
import { EDITOR_GROUPS_PATH, EDITOR_ROOMS_PATH } from '../../../../src/editor/modules/editorFiles.ts'
import { blankBmpOf, minimapExportPathOf } from '../../../../src/editor/modules/level/minimap/minimap.ts'
import { SETTINGS_PATH } from '../../../../src/editor/modules/level/source/editorSettings.ts'
import { MANIFEST_NAME, type LevelManifest } from '../../../../src/generator/manifest.ts'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { Settings } from '../../../../src/generator/Settings.ts'

/**
 * The level index the source archive of the tests carries.
 */
const SOURCE_LEVEL = 8

/**
 * The level index the export of the tests writes.
 */
const EXPORTED_LEVEL = 13

/**
 * The level index of another level in the source archive of the tests.
 */
const OTHER_LEVEL = 2

/**
 * The files of the source archive the tests preserve.
 */
const SOURCE_ASSETS = {
  ftl: 'graph/obj3d/interactive/items/movable/rune_sword/rune_sword.ftl',
  asl: 'graph/obj3d/interactive/items/movable/rune_sword/rune_sword.asl',
  wav: 'sfx/custom/rune_hum.wav',
  xtext: 'localisation/english/localisation.xtext',
  interfaceBmp: 'graph/interface/icons/rune[icon].bmp',
  unusedTexture: 'graph/obj3d/textures/Unused_MixedCase.PNG',
} as const

/**
 * The three paths of a level of the archive, as the reader of the archive gives them.
 *
 * @param level The index of the level.
 *
 * @returns The three paths of the level files.
 */
function sourcePathsOf(level: number): readonly [string, string, string] {
  return [
    `game/graph/levels/level${level}/fast.fts`,
    `graph/levels/level${level}/level${level}.dlf`,
    `graph/levels/level${level}/level${level}.llf`,
  ]
}

/**
 * Builds the Flat level as a map.
 *
 * @returns The map, ready to be exported.
 */
function flatMap(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

/**
 * Builds deterministic bytes of a test asset.
 *
 * @param seed The start of the pattern.
 * @param size How many bytes to make.
 *
 * @returns The bytes.
 */
function binaryOf(seed: number, size: number): Uint8Array {
  return Uint8Array.from({ length: size }, (_, index) => {
    const scaled = index * 31

    return (scaled + seed) % 256
  })
}

/**
 * Builds deterministic bytes of a test asset as an `ArrayBuffer`, the type the export options take.
 *
 * @param seed The start of the pattern.
 * @param size How many bytes to make.
 *
 * @returns The bytes.
 */
function arrayBufferOf(seed: number, size: number): ArrayBuffer {
  const bytes = new Uint8Array(size)

  for (let index = 0; index < size; index = index + 1) {
    const scaled = index * 31

    bytes[index] = (scaled + seed) % 256
  }

  return bytes.buffer
}

/**
 * Builds a zip in memory.
 *
 * @param files The path of every file and its content.
 *
 * @returns The bytes of the zip.
 */
async function zipOf(files: Record<string, string | Uint8Array>): Promise<ArrayBuffer> {
  const archive = new JSZip()

  for (const [path, content] of Object.entries(files)) {
    archive.file(path, content)
  }

  return await archive.generateAsync({ type: 'arraybuffer' })
}

/**
 * Reads the manifest of an archive.
 *
 * @param archive The archive to read.
 *
 * @returns The parsed manifest.
 */
async function manifestOf(archive: JSZip): Promise<LevelManifest> {
  const raw = (await archive.file(MANIFEST_NAME)?.async('string')) ?? '{}'

  return JSON.parse(raw) as LevelManifest
}

/**
 * Lists the files of an archive.
 *
 * @param archive The archive to list.
 *
 * @returns The paths of its files, without its folders.
 */
function entryNamesOf(archive: JSZip): string[] {
  return Object.values(archive.files)
    .filter((entry) => {
      return !entry.dir
    })
    .map((entry) => {
      return entry.name
    })
}

/**
 * Reads the bytes of a file of an archive.
 *
 * @param archive The archive to read.
 * @param path The path of the file inside it.
 *
 * @returns The bytes, or `undefined` when the archive has no such file.
 */
async function bytesOf(archive: JSZip, path: string): Promise<Uint8Array | undefined> {
  const file = archive.file(path)

  if (file === null) {
    return undefined
  }

  return await file.async('uint8array')
}

/**
 * Finds the first place a byte sequence stands in another.
 *
 * @param haystack The bytes to search.
 * @param needle The bytes to find.
 *
 * @returns The index of the first byte, or `-1` when the bytes are not there.
 */
function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  for (let index = 0; index <= haystack.length - needle.length; index = index + 1) {
    let matches = true

    for (let offset = 0; offset < needle.length; offset = offset + 1) {
      if (haystack[index + offset] !== needle[offset]) {
        matches = false
        break
      }
    }

    if (matches) {
      return index
    }
  }

  return -1
}

/**
 * Builds a zip whose one entry can not be decompressed, so the reader lists it and fails to read it.
 *
 * @param badPath The path of the entry to corrupt.
 * @param badContent The content of the entry before it is corrupted.
 * @param okPath The path of the entry that stays readable.
 * @param okContent The content of the readable entry.
 *
 * @returns The bytes of the zip.
 */
async function zipWithCorruptEntryOf(
  badPath: string,
  badContent: string,
  okPath: string,
  okContent: string,
): Promise<ArrayBuffer> {
  const archive = new JSZip()

  archive.file(okPath, okContent)
  archive.file(badPath, badContent)

  const bytes = await archive.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })
  const view = new DataView(bytes)
  const name = new TextEncoder().encode(badPath)
  const nameAt = indexOfBytes(new Uint8Array(bytes), name)
  const headerAt = nameAt - 30
  const nameLength = view.getUint16(headerAt + 26, true)
  const extraLength = view.getUint16(headerAt + 28, true)
  const compressedSize = view.getUint32(headerAt + 18, true)
  const dataAt = headerAt + 30 + nameLength + extraLength
  const corrupted = new Uint8Array(bytes.byteLength)

  corrupted.set(new Uint8Array(bytes))

  for (let index = 0; index < Math.min(compressedSize, 16); index = index + 1) {
    corrupted[dataAt + index] = corrupted[dataAt + index] ^ 0xff
  }

  return corrupted.buffer
}

void describe('exportLevelZip with a source archive', () => {
  void it('keeps the assets of the source archive byte for byte and lists them in the manifest', async () => {
    const assetBytes = {
      ftl: binaryOf(1, 48),
      asl: new TextEncoder().encode('SET #rune 1\r\n'),
      wav: binaryOf(7, 64),
      xtext: new TextEncoder().encode('KEY "The rune hums."\n'),
      interfaceBmp: new Uint8Array(blankBmpOf(2, 2)),
      unusedTexture: binaryOf(13, 32),
    }
    const source = await zipOf({
      [sourcePathsOf(SOURCE_LEVEL)[0]]: 'old scene',
      [sourcePathsOf(SOURCE_LEVEL)[1]]: 'old description',
      [sourcePathsOf(SOURCE_LEVEL)[2]]: 'old lighting',
      [SOURCE_ASSETS.ftl]: assetBytes.ftl,
      [SOURCE_ASSETS.asl]: assetBytes.asl,
      [SOURCE_ASSETS.wav]: assetBytes.wav,
      [SOURCE_ASSETS.xtext]: assetBytes.xtext,
      [SOURCE_ASSETS.interfaceBmp]: assetBytes.interfaceBmp,
      [SOURCE_ASSETS.unusedTexture]: assetBytes.unusedTexture,
      [MANIFEST_NAME]: JSON.stringify({ name: 'Old name', version: '0.0.1' }),
      [SETTINGS_PATH]: JSON.stringify({ marker: 'old settings' }),
      [EDITOR_ROOMS_PATH]: JSON.stringify({ marker: 'old rooms' }),
      [EDITOR_GROUPS_PATH]: JSON.stringify({ marker: 'old groups' }),
      'editor/source.rooms': 'old source',
      'editor/source/graph/levels/level8/fast.fts': 'old source scene',
    })
    const { data, sourceArchive: info } = await exportLevelZip(flatMap(), undefined, {
      levelIndex: EXPORTED_LEVEL,
      sourceArchive: source,
      sourceLevelPaths: sourcePathsOf(SOURCE_LEVEL),
      manifest: { name: 'Source mod', version: '2.0.0' },
      exportedAt: '2026-12-24T10:00:00.000Z',
    })
    const archive = await JSZip.loadAsync(data)
    const manifest = await manifestOf(archive)
    const names = entryNamesOf(archive)
    const expectedAssets = [
      [SOURCE_ASSETS.ftl, assetBytes.ftl],
      [SOURCE_ASSETS.asl, assetBytes.asl],
      [SOURCE_ASSETS.wav, assetBytes.wav],
      [SOURCE_ASSETS.xtext, assetBytes.xtext],
      [SOURCE_ASSETS.interfaceBmp, assetBytes.interfaceBmp],
      [SOURCE_ASSETS.unusedTexture, assetBytes.unusedTexture],
    ] as const

    assert.equal(info?.preserved, expectedAssets.length)
    assert.deepEqual(info?.unreadable, [])

    const assetPaths = expectedAssets.map(([path]) => {
      return path
    })

    assert.deepEqual(
      await Promise.all(
        assetPaths.map(async (path) => {
          return await bytesOf(archive, path)
        }),
      ),
      expectedAssets.map(([, bytes]) => {
        return bytes
      }),
    )
    assert.equal(
      assetPaths.every((path) => {
        return manifest.files?.includes(path) === true
      }),
      true,
    )

    // the path of the entry keeps its casing: the archive keeps the mixed case one, and no lowered copy beside it
    assert.equal(names.includes(SOURCE_ASSETS.unusedTexture), true)
    assert.equal(names.includes(SOURCE_ASSETS.unusedTexture.toLowerCase()), false)

    // the old level files and the editor state of the source archive are out, and the editor writes its own
    assert.equal(
      sourcePathsOf(SOURCE_LEVEL).some((path) => {
        return names.includes(path)
      }),
      false,
      'the archive kept an old level file',
    )

    assert.equal(names.includes('editor/source.rooms'), false)
    assert.equal(names.includes('editor/source/graph/levels/level8/fast.fts'), false)
    assert.equal(names.includes(EDITOR_ROOMS_PATH), true)
    assert.equal(names.includes(EDITOR_GROUPS_PATH), true)

    const settings = JSON.parse((await archive.file(SETTINGS_PATH)?.async('string')) ?? '{}') as {
      readonly marker?: string
    }
    const rooms = JSON.parse((await archive.file(EDITOR_ROOMS_PATH)?.async('string')) ?? '{}') as {
      readonly marker?: string
    }
    const groups = JSON.parse((await archive.file(EDITOR_GROUPS_PATH)?.async('string')) ?? '{}') as {
      readonly marker?: string
    }

    assert.equal(settings.marker, undefined)
    assert.equal(rooms.marker, undefined)
    assert.equal(groups.marker, undefined)

    // the manifest is the one of the export, keeps the keys of the source, and lists the whole archive but itself
    const raw = (await archive.file(MANIFEST_NAME)?.async('string')) ?? ''

    assert.equal(raw.includes('Old name'), false)
    assert.equal(manifest.name, 'Source mod')
    assert.equal(manifest.version, '2.0.0')
    assert.deepEqual(
      [...(manifest.files ?? [])].toSorted(),
      names
        .filter((name) => {
          return name !== MANIFEST_NAME
        })
        .toSorted(),
    )
  })

  void it('lets the files the export writes win over the source archive, ignoring case', async () => {
    const keptBytes = binaryOf(1, 16)
    const ignoredTexture = binaryOf(2, 24)
    const ignoredAsset = binaryOf(3, 24)
    const ignoredScript = new TextEncoder().encode('SET #old 1\r\n')
    const source = await zipOf({
      [SOURCE_ASSETS.ftl]: keptBytes,
      'Graph/Obj3d/Textures/Override_Me.PNG': ignoredTexture,
      'graph/obj3d/textures/asset_override.png': ignoredAsset,
      'graph/obj3d/interactive/npc/human_base/human_base.asl': ignoredScript,
    })
    const map = flatMap()
    const assetBytes = arrayBufferOf(11, 20)
    const textureBytes = arrayBufferOf(21, 28)

    map.assets.set('graph/obj3d/textures/asset_override.png', assetBytes)

    const { data, sourceArchive: info } = await exportLevelZip(map, undefined, {
      sourceArchive: source,
      sourceLevelPaths: [],
      textures: [{ path: 'graph/obj3d/textures/override_me.png', bytes: textureBytes }],
      scriptEdits: new Map([['graph/obj3d/interactive/npc/human_base/human_base.asl', 'SET #new 1\n']]),
      exportedAt: '2026-12-24T10:00:00.000Z',
    })
    const archive = await JSZip.loadAsync(data)
    const manifest = await manifestOf(archive)
    const names = entryNamesOf(archive)

    assert.equal(info?.preserved, 1)
    assert.equal(info?.unreadable.length, 0)
    assert.deepEqual(await bytesOf(archive, SOURCE_ASSETS.ftl), keptBytes)

    // the export's texture wins over the source one, and the source path of another casing is gone
    assert.deepEqual(await bytesOf(archive, 'graph/obj3d/textures/override_me.png'), new Uint8Array(textureBytes))
    assert.equal(names.includes('Graph/Obj3d/Textures/Override_Me.PNG'), false)

    // the copied asset and the edited script win too
    assert.deepEqual(await bytesOf(archive, 'graph/obj3d/textures/asset_override.png'), new Uint8Array(assetBytes))

    const script = await bytesOf(archive, 'graph/obj3d/interactive/npc/human_base/human_base.asl')

    assert.equal(new TextDecoder('iso-8859-15').decode(script), 'SET #new 1\r\n')

    assert.equal(
      [
        'graph/obj3d/textures/override_me.png',
        'graph/obj3d/textures/asset_override.png',
        'graph/obj3d/interactive/npc/human_base/human_base.asl',
      ].every((path) => {
        return manifest.files?.includes(path) === true
      }),
      true,
    )
  })

  void it('leaves the manifest and the editor folder of the source archive out', async () => {
    const keptBytes = binaryOf(5, 12)
    const source = await zipOf({
      [SOURCE_ASSETS.ftl]: keptBytes,
      [MANIFEST_NAME]: JSON.stringify({ name: 'Old manifest', version: '0.0.1' }),
      [SETTINGS_PATH]: JSON.stringify({ marker: 'old settings' }),
      'editor/source.rooms': 'old source',
      'editor/source/graph/levels/level8/fast.fts': 'old source scene',
      'editor/nested/file.txt': 'old nested file',
    })
    const { data, sourceArchive: info } = await exportLevelZip(flatMap(), undefined, {
      sourceArchive: source,
      sourceLevelPaths: [],
      exportedAt: '2026-12-24T10:00:00.000Z',
    })
    const archive = await JSZip.loadAsync(data)
    const names = entryNamesOf(archive)
    const manifest = await manifestOf(archive)

    assert.equal(info?.preserved, 1)
    assert.deepEqual(await bytesOf(archive, SOURCE_ASSETS.ftl), keptBytes)
    assert.equal(names.includes('editor/source.rooms'), false)
    assert.equal(names.includes('editor/source/graph/levels/level8/fast.fts'), false)
    assert.equal(names.includes('editor/nested/file.txt'), false)
    assert.equal(names.includes(SETTINGS_PATH), true)
    assert.equal(
      names.filter((name) => {
        return name.endsWith(MANIFEST_NAME)
      }).length,
      1,
    )
    assert.equal(manifest.files?.includes(MANIFEST_NAME), false)

    const settings = JSON.parse((await archive.file(SETTINGS_PATH)?.async('string')) ?? '{}') as {
      readonly marker?: string
    }
    const raw = (await archive.file(MANIFEST_NAME)?.async('string')) ?? ''

    assert.equal(settings.marker, undefined)
    assert.equal(raw.includes('Old manifest'), false)
  })

  void it('skips the three files of the loaded level when the level gets another index', async () => {
    const keptBytes = binaryOf(9, 10)
    const source = await zipOf({
      [sourcePathsOf(SOURCE_LEVEL)[0]]: 'old scene',
      [sourcePathsOf(SOURCE_LEVEL)[1]]: 'old description',
      [sourcePathsOf(SOURCE_LEVEL)[2]]: 'old lighting',
      [SOURCE_ASSETS.asl]: keptBytes,
    })
    const { data, sourceArchive: info } = await exportLevelZip(flatMap(), undefined, {
      levelIndex: EXPORTED_LEVEL,
      sourceArchive: source,
      sourceLevelPaths: sourcePathsOf(SOURCE_LEVEL),
      exportedAt: '2026-12-24T10:00:00.000Z',
    })
    const archive = await JSZip.loadAsync(data)
    const manifest = await manifestOf(archive)
    const names = entryNamesOf(archive)

    assert.equal(info?.preserved, 1)

    assert.equal(
      sourcePathsOf(SOURCE_LEVEL).some((path) => {
        return names.includes(path)
      }),
      false,
      'the archive kept an old level file',
    )
    assert.deepEqual(
      (['fts', 'dlf', 'llf'] as const).map((kind) => {
        return names.includes(levelFilePath(EXPORTED_LEVEL, kind))
      }),
      [true, true, true],
    )

    assert.equal(manifest.files?.includes(levelFilePath(EXPORTED_LEVEL, 'fts')), true)
    assert.deepEqual(await bytesOf(archive, SOURCE_ASSETS.asl), keptBytes)
  })

  void it('copies no source file when the level has no source archive', async () => {
    const { data, sourceArchive: info } = await exportLevelZip(flatMap(), undefined, {
      levelIndex: EXPORTED_LEVEL,
      sourceLevelPaths: sourcePathsOf(SOURCE_LEVEL),
    })
    const archive = await JSZip.loadAsync(data)
    const names = entryNamesOf(archive)

    assert.equal(info, undefined)
    assert.equal(names.includes(SOURCE_ASSETS.ftl), false)
    assert.equal(names.includes(MANIFEST_NAME), true)
  })

  void it('leaves the loaded level map out when the export writes a minimap, and keeps it otherwise', async () => {
    const levelMap = binaryOf(30, 16)
    const gamePrefixedMap = binaryOf(31, 16)
    const otherLevelMap = binaryOf(32, 16)
    const sourceTargetMap = binaryOf(33, 16)
    const exportedMap = blankBmpOf(3, 3)
    const source = await zipOf({
      [sourcePathsOf(SOURCE_LEVEL)[0]]: 'old scene',
      [sourcePathsOf(SOURCE_LEVEL)[1]]: 'old description',
      [sourcePathsOf(SOURCE_LEVEL)[2]]: 'old lighting',
      'graph/levels/level8/map.bmp': levelMap,
      'Game/Graph/Levels/Level8/Map.BMP': gamePrefixedMap,
      [`graph/levels/level${OTHER_LEVEL}/map.bmp`]: otherLevelMap,
      'graph/levels/level0/map.bmp': sourceTargetMap,
    })
    const exported = await exportLevelZip(flatMap(), undefined, {
      levelIndex: SOURCE_LEVEL,
      sourceArchive: source,
      sourceLevelPaths: sourcePathsOf(SOURCE_LEVEL),
      minimap: { bytes: exportedMap },
      exportedAt: '2026-12-24T10:00:00.000Z',
    })
    const archive = await JSZip.loadAsync(exported.data)
    const names = entryNamesOf(archive)

    // level 8 uses the map of level 0: the export writes the map there, over the source one
    assert.deepEqual(await bytesOf(archive, minimapExportPathOf(SOURCE_LEVEL)), new Uint8Array(exportedMap))
    // the map of the loaded level is the export's, and the source copies are gone
    assert.equal(names.includes('graph/levels/level8/map.bmp'), false)
    assert.equal(names.includes('Game/Graph/Levels/Level8/Map.BMP'), false)
    // the map of another level stays a file of the mod
    assert.deepEqual(await bytesOf(archive, `graph/levels/level${OTHER_LEVEL}/map.bmp`), otherLevelMap)
    assert.equal(exported.sourceArchive?.preserved, 1)

    // without a minimap the export writes no map, and the loaded level's map stays with the rest of the source files
    const kept = await exportLevelZip(flatMap(), undefined, {
      levelIndex: SOURCE_LEVEL,
      sourceArchive: source,
      sourceLevelPaths: sourcePathsOf(SOURCE_LEVEL),
      exportedAt: '2026-12-24T10:00:00.000Z',
    })
    const keptArchive = await JSZip.loadAsync(kept.data)

    assert.deepEqual(await bytesOf(keptArchive, 'graph/levels/level8/map.bmp'), levelMap)
    assert.deepEqual(await bytesOf(keptArchive, 'Game/Graph/Levels/Level8/Map.BMP'), gamePrefixedMap)
    assert.deepEqual(await bytesOf(keptArchive, `graph/levels/level${OTHER_LEVEL}/map.bmp`), otherLevelMap)
    assert.deepEqual(await bytesOf(keptArchive, 'graph/levels/level0/map.bmp'), sourceTargetMap)
    assert.equal(kept.sourceArchive?.preserved, 4)
  })

  void it('reports the files of the source archive it could not read', async () => {
    const source = await zipWithCorruptEntryOf(
      'broken.bin',
      'not readable after corruption '.repeat(10),
      'kept.txt',
      'kept as it was',
    )
    const { data, sourceArchive: info } = await exportLevelZip(flatMap(), undefined, {
      sourceArchive: source,
      sourceLevelPaths: [],
      exportedAt: '2026-12-24T10:00:00.000Z',
    })
    const archive = await JSZip.loadAsync(data)
    const manifest = await manifestOf(archive)
    const kept = await bytesOf(archive, 'kept.txt')

    assert.equal(info?.preserved, 1)
    assert.deepEqual(info?.unreadable, ['broken.bin'])
    assert.equal(await bytesOf(archive, 'broken.bin'), undefined)
    assert.notEqual(kept, undefined)
    assert.equal(new TextDecoder().decode(kept), 'kept as it was')
    assert.equal(manifest.files?.includes('kept.txt'), true)
    assert.equal(manifest.files?.includes('broken.bin'), false)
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
  const data = await readFile(fileURLToPath(new URL(`../../../e2e/fixtures/archives/${name}`, import.meta.url)))

  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
}

/**
 * Exports a level from one archive fixture and checks that its texture is kept and its level files are replaced.
 *
 * @param name The name of the fixture.
 */
async function assertArchiveSourceKeptOf(name: string): Promise<void> {
  const { data, sourceArchive: info } = await exportLevelZip(flatMap(), undefined, {
    levelIndex: EXPORTED_LEVEL,
    sourceArchive: await archiveFixtureOf(name),
    sourceLevelPaths: sourcePathsOf(1),
    exportedAt: '2026-12-24T10:00:00.000Z',
  })
  const archive = await JSZip.loadAsync(data)
  const manifest = await manifestOf(archive)
  const texture = await bytesOf(archive, 'graph/obj3d/textures/jorge-[stone].jpg')
  const names = entryNamesOf(archive)

  assert.equal(info?.preserved, 1, name)
  assert.deepEqual(info?.unreadable, [], name)
  assert.equal(texture?.byteLength, 3151, name)
  assert.equal(manifest.files?.includes('graph/obj3d/textures/jorge-[stone].jpg'), true, name)
  assert.equal(names.includes('graph/levels/level1/level1.dlf'), false, name)
  assert.equal(names.includes(`graph/levels/level${EXPORTED_LEVEL}/level${EXPORTED_LEVEL}.dlf`), true, name)
}

void describe('exportLevelZip with a source archive other than ZIP', () => {
  void it('keeps the assets of a RAR and a 7z archive', async () => {
    const rar = await archiveFixtureOf('mini-level.rar')

    assert.ok(rar.byteLength > 0)
    await assertArchiveSourceKeptOf('mini-level.rar')
    await assertArchiveSourceKeptOf('mini-level.7z')
  })
})
