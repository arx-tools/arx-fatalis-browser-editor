import { shallowRef } from 'vue'

/**
 * The entity whose scripts the dialog shows, or `undefined` while it is closed.
 *
 * @remarks
 * The dialog of the scripts is one of the editor: the code icon of the entity list and a double click on the model in
 * the walkable view open the same one, and the app renders it once, whatever the layout holds (2026-12-03, the owner).
 */
export const entityScriptDialogIndex = shallowRef<number | undefined>(undefined)

/**
 * Opens the dialog of the scripts of an entity.
 *
 * @param index The index of the entity in `map.dlf.interactiveObjects`.
 */
export function openEntityScriptsOf(index: number): void {
  entityScriptDialogIndex.value = index
}

/**
 * Closes the dialog of the scripts.
 */
export function closeEntityScripts(): void {
  entityScriptDialogIndex.value = undefined
}
