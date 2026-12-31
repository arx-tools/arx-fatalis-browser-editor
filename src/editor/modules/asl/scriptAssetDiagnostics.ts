import type { CodeDiagnostic } from '../editorText/diagnostics.ts'
import type { ScriptAssetReference } from '../level/entities/interactiveModel/scriptAssets.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The asset source the diagnostic reads.
 */
export type ScriptAssetSource = {
  /**
   * Whether a data directory is loaded and can be read.
   */
  readonly hasDataDir: boolean
  /**
   * Tells whether an asset path exists in the level assets or the data directory.
   */
  readonly exists: (path: string) => Promise<boolean>
}

/**
 * Reads the missing asset references of a script.
 *
 * @remarks
 * A missing asset is an error when the data directory is loaded. Without the data directory the built-in assets are not
 * observable, so the same problem stays a warning: the asset may be one of the game's own files.
 *
 * @param references The literal asset references of the script.
 * @param source The asset source of the level.
 *
 * @returns The problems of the missing assets.
 */
export async function scriptAssetDiagnosticsOf(
  references: readonly ScriptAssetReference[],
  source: ScriptAssetSource,
): Promise<CodeDiagnostic[]> {
  const checks = new Map<string, Promise<boolean>>()
  const diagnostics: CodeDiagnostic[] = []

  /**
   * Reads the existence of an asset path, once per diagnostic run.
   *
   * @param path The path of the asset.
   *
   * @returns True when the source has the asset.
   */
  async function existsOf(path: string): Promise<boolean> {
    let check = checks.get(path)

    if (check === undefined) {
      check = source.exists(path)
      checks.set(path, check)
    }

    return await check
  }

  for (const reference of references) {
    const states = await Promise.all(reference.paths.map(existsOf))

    if (states.includes(true)) {
      continue
    }

    let message = tr('ui.modules.asl.scriptAssetDiagnostics.missingP0P1', { p0: reference.kind, p1: reference.name })

    if (!source.hasDataDir) {
      message = tr('ui.modules.asl.scriptAssetDiagnostics.p0TheDataDirectoryIsNotLoadedSoThisMayBeABuiltInAsset', {
        p0: message,
      })
    }

    let severity: CodeDiagnostic['severity'] = 'warning'

    if (source.hasDataDir) {
      severity = 'error'
    }

    diagnostics.push({
      severity,
      line: reference.line,
      column: reference.column,
      endColumn: reference.endColumn,
      message,
    })
  }

  return diagnostics
}
