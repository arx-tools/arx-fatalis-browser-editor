import { persistedRef } from '../persistedRef/persistedRef.ts'

/**
 * The panels of the dialog of the scripts.
 *
 * @remarks
 * The dialog shows the two scripts of an entity side by side, each in a panel of its own, and the player has one panel
 * (2026-12-06, the owner).
 */
export type AslPanel = 'main' | 'instance'

/**
 * Whether the ASL editor shows the whitespace of each panel.
 *
 * @remarks
 * The marks of the spaces and the tabs are a preference of the browser, like the one of the `.rooms` editor: the script
 * of a level is indented, and the dots and arrows tell the spaces of the indentation from the ones between the words
 * (2026-12-07, the owner: the footer of the shared editor reached the ASL panels). The switch under a panel is the
 * switch of **that** panel: the two panels are read side by side, and a switch that took the marks off both of them at
 * once was in the way (2026-12-13, the owner). The default is on: the editor of the scripts showed them from its first
 * round.
 */
export const aslWhitespace = persistedRef<Readonly<Record<AslPanel, boolean>>>({
  key: 'aslWhitespace',
  defaultValue: { main: true, instance: true },
  persistInLocalStorage: true,
})
