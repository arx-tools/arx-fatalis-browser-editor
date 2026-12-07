import { persistedRef } from '../persistedRef/persistedRef.ts'

/**
 * Whether the ASL editor shows the whitespace of the source.
 *
 * @remarks
 * The marks of the spaces and the tabs are a preference of the browser, like the one of the `.rooms` editor: the script
 * of a level is indented, and the dots and arrows tell the spaces of the indentation from the ones between the words
 * (2026-12-07, the owner: the footer of the shared editor reached the ASL panels). The default is on: the editor of the
 * scripts showed them from its first round.
 */
export const isAslWhitespaceVisible = persistedRef<boolean>({
  key: 'aslWhitespaceVisible',
  defaultValue: true,
  persistInLocalStorage: true,
})
