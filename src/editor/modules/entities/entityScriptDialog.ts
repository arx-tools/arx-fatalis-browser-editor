import { shallowRef } from 'vue'

/**
 * What the script dialog is open on.
 *
 * @remarks
 * The dialog shows the scripts of an entity of the level, and the script of the player: the player is not an entity of
 * the DLF, so it has no index, and the target says which of the two the dialog reads (2026-12-06, the owner: a double
 * click on the spawn opens the script of the player).
 */
export type ScriptDialogTarget = { readonly kind: 'entity'; readonly index: number } | { readonly kind: 'player' }

/**
 * The target of the dialog of the scripts, or `undefined` while it is closed.
 *
 * @remarks
 * The dialog is one of the editor: the code icon of the entity list, a double click on the model of an entity and a
 * double click on the spawn open the same one, and the app renders it once, whatever the layout holds (2026-12-03, the
 * owner).
 */
export const scriptDialogTarget = shallowRef<ScriptDialogTarget | undefined>(undefined)

/**
 * Opens the dialog of the scripts of an entity.
 *
 * @param index The index of the entity in `map.dlf.interactiveObjects`.
 */
export function openEntityScriptsOf(index: number): void {
  scriptDialogTarget.value = { kind: 'entity', index }
}

/**
 * Opens the dialog of the script of the player.
 */
export function openPlayerScripts(): void {
  scriptDialogTarget.value = { kind: 'player' }
}

/**
 * Closes the dialog of the scripts.
 */
export function closeEntityScripts(): void {
  scriptDialogTarget.value = undefined
}
