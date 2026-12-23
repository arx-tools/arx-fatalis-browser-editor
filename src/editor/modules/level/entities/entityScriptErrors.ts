import { aslDiagnosticsOf } from '../../asl/aslDiagnostics.ts'
import type { EntityRow } from './entityRows.ts'
import { entityScriptPathsOf } from './interactiveModel/paths.ts'

/**
 * How many scripts may be read at the same time.
 */
const READ_CONCURRENCY = 8

/**
 * Reads the text of a script of the level.
 */
export type EntityScriptTextReader = (path: string) => Promise<string | undefined>

/**
 * The errors of the scripts of the entities of a level.
 */
export type EntityScriptErrorSummary = {
  /**
   * The number of errors by the index of the entity in the DLF.
   */
  readonly counts: ReadonlyMap<number, number>
  /**
   * The paths of the scripts which have at least one error.
   */
  readonly errorPaths: ReadonlySet<string>
  /**
   * The number of errors by the path of the script.
   */
  readonly errorsByPath: ReadonlyMap<string, number>
}

/**
 * Counts the errors of the scripts of every entity of a level.
 *
 * @remarks
 * An entity has two scripts: the main script of its model and its own instance script. A main script is shared by every
 * entity of the model, so it is read once; the count of an entity adds the errors of both scripts. Only the errors count:
 * a warning is not an error of the script.
 *
 * @param rows The entities of the level.
 * @param readText Reads the text of a script by its path in the data directory.
 *
 * @returns The number of script errors by entity, and the paths of the scripts with errors.
 */
export async function scriptErrorSummaryOf(
  rows: readonly EntityRow[],
  readText: EntityScriptTextReader,
): Promise<EntityScriptErrorSummary> {
  const paths = new Set<string>()

  for (const row of rows) {
    const pathsOfRow = entityScriptPathsOf(row)

    paths.add(pathsOfRow.main)
    paths.add(pathsOfRow.instance)
  }

  const texts = [...paths]
  const errorsByPath = new Map<string, number>()
  const errorPaths = new Set<string>()
  let next = 0

  async function readNext(): Promise<void> {
    while (next < texts.length) {
      const path = texts[next]

      next = next + 1

      if (path === undefined) {
        continue
      }

      const text = await readText(path)
      let errors = 0

      if (text !== undefined) {
        errors = aslDiagnosticsOf(text).filter((diagnostic) => {
          return diagnostic.severity === 'error'
        }).length

        if (errors > 0) {
          errorPaths.add(path)
        }
      }

      errorsByPath.set(path, errors)
    }
  }

  const workers = Array.from({ length: Math.min(READ_CONCURRENCY, texts.length) }, async () => {
    await readNext()
  })

  await Promise.all(workers)

  const counts = new Map<number, number>()

  for (const row of rows) {
    const pathsOfRow = entityScriptPathsOf(row)
    const main = errorsByPath.get(pathsOfRow.main) ?? 0
    const instance = errorsByPath.get(pathsOfRow.instance) ?? 0

    counts.set(row.index, main + instance)
  }

  return { counts, errorPaths, errorsByPath }
}

/**
 * Counts the errors of the scripts of every entity of a level.
 *
 * @param rows The entities of the level.
 * @param readText Reads the text of a script by its path in the data directory.
 *
 * @returns The number of script errors by the index of the entity in the DLF.
 */
export async function scriptErrorCountsOf(
  rows: readonly EntityRow[],
  readText: EntityScriptTextReader,
): Promise<ReadonlyMap<number, number>> {
  const { counts } = await scriptErrorSummaryOf(rows, readText)

  return counts
}
