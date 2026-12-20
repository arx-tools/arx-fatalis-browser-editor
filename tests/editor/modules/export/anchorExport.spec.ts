import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { FTS } from 'arx-convert'
import type { ArxFTS } from 'arx-convert/types'
import JSZip from 'jszip'
import { anchorMode } from '../../../../src/editor/modules/anchors/anchorMode.ts'
import { exportLevelFiles, exportLevelZip, levelFilePath } from '../../../../src/editor/modules/export/exportLevel.ts'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../src/editor/modules/level/blankLevel.ts'
import { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { unpackArxFile } from '../../../../src/generator/files.ts'
import { Settings } from '../../../../src/generator/Settings.ts'

/**
 * Builds the Flat level (an 11×11 floor) as a map.
 *
 * @returns The map, ready to be exported.
 */
function flatMap(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

void describe('anchor modes in the export', () => {
  beforeEach(() => {
    anchorMode.value = 'original'
  })

  afterEach(() => {
    anchorMode.value = 'original'
  })

  void it('keeps the loaded anchor graph in the original mode', () => {
    const map = flatMap()
    const anchors: ArxFTS['anchors'] = [
      { data: { position: { x: 10, y: 20, z: 30 } }, linkedAnchors: [1] },
      { data: { position: { x: 40, y: 20, z: 60 } }, linkedAnchors: [0] },
    ]

    map.fts.anchors = anchors

    const files = exportLevelFiles(map)
    const scene = FTS.load(unpackArxFile(files.fts, 'fts'))

    assert.deepEqual(
      scene.anchors.map((anchor) => {
        return { position: anchor.data.position, linkedAnchors: anchor.linkedAnchors }
      }),
      anchors.map((anchor) => {
        return { position: anchor.data.position, linkedAnchors: anchor.linkedAnchors }
      }),
    )
  })

  void it('writes generated anchors into the exported FTS in a generated mode', () => {
    const map = flatMap()

    anchorMode.value = 'keep-all'

    const files = exportLevelFiles(map)
    const scene = FTS.load(unpackArxFile(files.fts, 'fts'))

    assert.ok(scene.anchors.length > 0)
    assert.ok(
      scene.cells.some((cell) => {
        return (cell.anchors?.length ?? 0) > 0
      }),
    )
  })

  void it('generates anchors through the asynchronous archive export too', async () => {
    const map = flatMap()

    anchorMode.value = 'keep-all'

    const { data } = await exportLevelZip(map)
    const archive = await JSZip.loadAsync(data)
    const file = archive.file(levelFilePath(map.dlf.header.levelIdx, 'fts'))

    assert.notEqual(file, null)

    const bytes = (await file?.async('arraybuffer')) ?? new ArrayBuffer(0)
    const scene = FTS.load(unpackArxFile(bytes, 'fts'))

    assert.ok(scene.anchors.length > 0)
  })
})
