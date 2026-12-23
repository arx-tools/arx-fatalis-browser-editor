import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { scriptAssetDiagnosticsOf } from '../../../../src/editor/modules/asl/scriptAssetDiagnostics.ts'
import type { ScriptAssetReference } from '../../../../src/editor/modules/level/entities/interactiveModel/scriptAssets.ts'

/**
 * Builds an asset reference of the test.
 *
 * @param kind The kind of the asset: a model, a texture, an icon, a sound or a speech.
 * @param name The name in the script.
 * @param paths The candidate paths.
 *
 * @returns The reference with its place.
 */
function referenceOf(kind: ScriptAssetReference['kind'], name: string, paths: readonly string[]): ScriptAssetReference {
  return { kind, name, paths, script: 0, line: 2, column: 12, endColumn: 12 + name.length }
}

void describe('scriptAssetDiagnosticsOf', () => {
  void it('marks a missing asset as an error when the data directory is loaded', async () => {
    const diagnostics = await scriptAssetDiagnosticsOf(
      [referenceOf('model', 'MISSING', ['graph/obj3d/interactive/npc/missing/missing.ftl'])],
      {
        hasDataDir: true,
        async exists() {
          await Promise.resolve()

          return false
        },
      },
    )

    assert.deepEqual(diagnostics, [
      {
        severity: 'error',
        line: 2,
        column: 12,
        endColumn: 19,
        message: 'Missing model "MISSING".',
      },
    ])
  })

  void it('marks a missing asset as a warning without the data directory', async () => {
    const diagnostics = await scriptAssetDiagnosticsOf(
      [referenceOf('model', 'MISSING', ['graph/obj3d/interactive/npc/missing/missing.ftl'])],
      {
        hasDataDir: false,
        async exists() {
          await Promise.resolve()

          return false
        },
      },
    )

    assert.deepEqual(diagnostics, [
      {
        severity: 'warning',
        line: 2,
        column: 12,
        endColumn: 19,
        message: 'Missing model "MISSING". The data directory is not loaded, so this may be a built-in asset.',
      },
    ])
  })

  void it('accepts a reference when one of its paths exists, and checks a path once', async () => {
    const reads: string[] = []
    const diagnostics = await scriptAssetDiagnosticsOf(
      [
        referenceOf('texture', 'skin', ['graph/obj3d/textures/skin.jpg', 'graph/obj3d/textures/skin.bmp']),
        referenceOf('texture', 'skin', ['graph/obj3d/textures/skin.jpg', 'graph/obj3d/textures/skin.bmp']),
      ],
      {
        hasDataDir: true,
        async exists(path) {
          reads.push(path)
          await Promise.resolve()

          return path.endsWith('.bmp')
        },
      },
    )

    assert.deepEqual(diagnostics, [])
    assert.deepEqual(reads.toSorted(), ['graph/obj3d/textures/skin.bmp', 'graph/obj3d/textures/skin.jpg'])
  })
})
