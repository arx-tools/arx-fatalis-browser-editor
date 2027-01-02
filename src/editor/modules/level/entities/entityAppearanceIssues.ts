import type { EntityAppearance, EntityAppearanceIssue } from './interactiveModel/appearance.ts'
import type { EntityRow } from './entityRows.ts'
import { entityScriptPathsOf } from './interactiveModel/paths.ts'

/**
 * How many appearances may be read at the same time.
 */
const READ_CONCURRENCY = 8

/**
 * Reads the first-load appearance of one entity.
 */
export type EntityAppearanceReader = (row: EntityRow) => Promise<EntityAppearance>

/**
 * The appearance issues of the scripts of the entities of a level, by the path of the script.
 */
export type EntityAppearanceIssueSummary = {
  /**
   * The paths of the scripts with at least one appearance issue.
   */
  readonly issuePaths: ReadonlySet<string>
  /**
   * The issues by the path of the script.
   */
  readonly issuesByPath: ReadonlyMap<string, readonly EntityAppearanceIssue[]>
}

/**
 * Reads the key that identifies an issue in its script.
 *
 * @param issue The issue whose join key is built.
 *
 * @returns A value that is the same for the same issue, and differs for another.
 */
function issueKeyOf(issue: EntityAppearanceIssue): string {
  if (issue.kind === 'missing-script') {
    return issue.kind
  }

  if (issue.kind === 'unknown-command') {
    return `${issue.kind}\n${issue.event}\n${issue.command}`
  }

  return `${issue.kind}\n${issue.event}`
}

/**
 * Reads the first-load appearance of every entity of a level and groups the issues by script.
 *
 * @remarks
 * A main script is shared by every entity of its model and an instance script belongs to one entity; the summary keeps
 * one issue per script, so an unknown command in `human_base` is one row of the list and not one row for every
 * human_base of the level. A missing instance script is normal: the engine just runs the main one, so only a missing
 * main script is an issue.
 *
 * @param rows The entities of the level.
 * @param readAppearance Reads the first-load appearance of an entity.
 *
 * @returns The issue paths and the issues of every script.
 */
export async function appearanceIssueSummaryOf(
  rows: readonly EntityRow[],
  readAppearance: EntityAppearanceReader,
): Promise<EntityAppearanceIssueSummary> {
  const issuesByPath = new Map<string, EntityAppearanceIssue[]>()
  const keysByPath = new Map<string, Set<string>>()
  let next = 0

  async function readNext(): Promise<void> {
    while (next < rows.length) {
      const row = rows[next]

      next = next + 1

      if (row === undefined) {
        continue
      }

      const appearance = await readAppearance(row)

      if (appearance.issues.length === 0) {
        continue
      }

      const paths = entityScriptPathsOf(row)

      for (const issue of appearance.issues) {
        let path = paths.instance

        if (issue.script === 'main') {
          path = paths.main
        }

        const key = issueKeyOf(issue)
        const keys = keysByPath.get(path) ?? new Set<string>()

        if (keys.has(key)) {
          continue
        }

        keys.add(key)
        keysByPath.set(path, keys)
        const issues = issuesByPath.get(path) ?? []

        issues.push(issue)
        issuesByPath.set(path, issues)
      }
    }
  }

  const workers = Array.from({ length: Math.min(READ_CONCURRENCY, rows.length) }, async () => {
    await readNext()
  })

  await Promise.all(workers)

  return { issuePaths: new Set(issuesByPath.keys()), issuesByPath }
}
