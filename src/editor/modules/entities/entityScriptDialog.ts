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
 * The panels of the script dialog that hold a non-whitespace change when it closes.
 */
export type ScriptDialogPanelChange = {
  /**
   * Whether the main script changed.
   */
  readonly main: boolean
  /**
   * Whether the instance script changed.
   */
  readonly instance: boolean
}

/**
 * What a close of the script dialog changed on an entity.
 */
export type ScriptDialogContentChange = {
  /**
   * The index of the entity in `map.dlf.interactiveObjects`.
   */
  readonly entityIndex: number
  /**
   * Whether the main script changed.
   */
  readonly main: boolean
  /**
   * Whether the instance script changed.
   */
  readonly instance: boolean
}

/**
 * The content change the script dialog left when it closed, or `undefined` when it left none.
 *
 * @remarks
 * The scripts of an entity can change its model (`USE_MESH` and `TWEAK`), and the edits of the author are in the script
 * edit store from the close of the dialog on. The views read the models of the affected entities again only when a
 * panel changed in a way other than whitespace (TODO 477).
 */
export const scriptDialogContentChange = shallowRef<ScriptDialogContentChange | undefined>(undefined)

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
 *
 * @param contentChange The panels that changed in a way other than whitespace, when the dialog read them.
 */
export function closeEntityScripts(contentChange?: ScriptDialogPanelChange): void {
  const target = scriptDialogTarget.value

  if (target === undefined) {
    return
  }

  scriptDialogTarget.value = undefined

  if (contentChange === undefined || target.kind !== 'entity' || (!contentChange.main && !contentChange.instance)) {
    scriptDialogContentChange.value = undefined

    return
  }

  scriptDialogContentChange.value = {
    entityIndex: target.index,
    main: contentChange.main,
    instance: contentChange.instance,
  }
}
