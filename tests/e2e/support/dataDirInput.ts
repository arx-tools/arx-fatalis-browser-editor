import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Page } from '@playwright/test'

/**
 * Fills the folder input of the setup dialog the way a pick of the browser would.
 *
 * @remarks
 * The browser's directory upload hangs under the load of the suite when Playwright drives the `webkitdirectory` input
 * (TODO 282). The test gives the input the list a pick would: files with their relative paths, through a DataTransfer.
 *
 * @param page The page to drive.
 * @param root The folder of the data directory.
 * @param level The number of the level of the folder.
 */
export async function chooseDataDirInputOf(page: Page, root: string, level = 0): Promise<void> {
  const folder = basename(root)
  const entries = await Promise.all(
    ['fast.fts', `level${String(level)}.dlf`, `level${String(level)}.llf`].map(async (name) => {
      const bytes = await readFile(join(root, 'graph', 'levels', `level${String(level)}`, name))

      return {
        name,
        path: `${folder}/graph/levels/level${String(level)}/${name}`,
        base64: bytes.toString('base64'),
      }
    }),
  )

  await page.locator('.dir-input').evaluate((input, list) => {
    const view = input.ownerDocument.defaultView

    if (view === null) {
      return
    }

    const transfer = new view.DataTransfer()

    for (const entry of list) {
      const bytes = view.Uint8Array.from(view.atob(entry.base64), (character) => {
        return character.codePointAt(0) ?? 0
      })
      const file = new view.File([bytes], entry.name)

      Object.defineProperty(file, 'webkitRelativePath', { value: entry.path })
      transfer.items.add(file)
    }

    const element = input as HTMLInputElement

    element.files = transfer.files
    element.dispatchEvent(new view.Event('change', { bubbles: true }))
  }, entries)
}
