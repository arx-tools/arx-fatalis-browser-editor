import { shallowRef } from 'vue'

/**
 * What the script dialog is open on.
 *
 * @remarks
 * The dialog shows the scripts of an entity of the level, the script of the player, a main script of the data
 * directory, or an instance script of the data directory: the player is not an entity of the DLF, and a main script or
 * an instance script can come from a folder the level does not use (TODO 484). The target says which script the dialog
 * reads.
 */
export type ScriptDialogTarget =
  | { readonly kind: 'entity'; readonly index: number }
  | { readonly kind: 'player' }
  | {
      readonly kind: 'main'
      readonly title: string
      readonly mainPath: string
      readonly entityIndex: number | undefined
    }
  | {
      readonly kind: 'instance'
      readonly title: string
      readonly mainPath: string
      readonly instancePath: string
      readonly entityIndex: number | undefined
    }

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
 * Opens the dialog on a main script of the data directory.
 *
 * @param mainPath The path of the main script inside the data directory.
 * @param title The title of the dialog.
 * @param entityIndex One entity of the level with the main, for a model refresh; `undefined` when the level has none.
 */
export function openMainScriptOf(mainPath: string, title: string, entityIndex?: number): void {
  scriptDialogTarget.value = { kind: 'main', title, mainPath, entityIndex }
}

/**
 * Opens the dialog on an instance script of the data directory.
 *
 * @param mainPath The path of the main script inside the data directory.
 * @param instancePath The path of the instance script inside the data directory.
 * @param title The title of the dialog.
 * @param entityIndex The entity of the level, when the instance belongs to one.
 */
export function openInstanceScriptsOf(
  mainPath: string,
  instancePath: string,
  title: string,
  entityIndex?: number,
): void {
  scriptDialogTarget.value = { kind: 'instance', title, mainPath, instancePath, entityIndex }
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

  if (contentChange === undefined || (!contentChange.main && !contentChange.instance)) {
    scriptDialogContentChange.value = undefined

    return
  }

  if (target.kind === 'entity') {
    scriptDialogContentChange.value = {
      entityIndex: target.index,
      main: contentChange.main,
      instance: contentChange.instance,
    }

    return
  }

  if ((target.kind === 'main' || target.kind === 'instance') && target.entityIndex !== undefined) {
    scriptDialogContentChange.value = {
      entityIndex: target.entityIndex,
      main: contentChange.main,
      instance: target.kind === 'instance' && contentChange.instance,
    }

    return
  }

  scriptDialogContentChange.value = undefined
}
