import { persistedRef } from '../persistedRef/persistedRef.ts'

/**
 * Whether the `.rooms Editor` shows the whitespace of the source.
 *
 * @remarks
 * The marks of the spaces and the tabs are a preference of the browser, like the other switches of the editor: a source
 * of a level is indented, and the dots and arrows tell the spaces of the indentation from the ones between the words
 * (2026-12-06, the owner: the features of the ASL editor). The default is on: the editor of the scripts shows them as
 * well.
 */
export const isRoomsWhitespaceVisible = persistedRef<boolean>({
  key: 'roomsWhitespaceVisible',
  defaultValue: true,
  persistInLocalStorage: true,
})
