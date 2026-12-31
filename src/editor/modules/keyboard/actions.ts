import { t as tr } from '../i18n/i18n.ts'
import type { KeyComboInput, KeyboardMode } from './functions.ts'

/**
 * Every function of the page which can be reached with a keyboard.
 *
 * @remarks
 * - the id is stable: the bindings and the settings panel are keyed by it
 * - an action **without** a handler is a `hold` action (the movement), it is read through
 * `isKeyboardActionActive`
 */
export type KeyboardActionId =
  | 'clearSelection'
  | 'closeDialog'
  | 'copySelection'
  | 'createFaceGroup'
  | 'deleteSelectedPolygons'
  | 'moveBackward'
  | 'moveForward'
  | 'moveLeft'
  | 'moveRight'
  | 'moveSlower'
  | 'openCameraDialog'
  | 'pasteSelection'
  | 'toggleAnchors'
  | 'toggleCameraInfo'
  | 'toggleEntities'
  | 'toggleZones'
  | 'toggleFogs'
  | 'toggleHelp'
  | 'toggleLights'
  | 'toggleMesh'
  | 'toggleNormals'
  | 'togglePortals'
  | 'toggleTextures'
  | 'toggleRotate'
  | 'toggleScale'
  | 'toggleRooms'
  | 'toggleTransform'
  | 'toggleWireframe'
  | 'redo'
  | 'stepNextFace'
  | 'stepPreviousFace'
  | 'undo'
  | 'unlockPointer'

/**
 * The group an action belongs to in the help panel.
 */
export type KeyboardGroup =
  'camera' | 'developer' | 'history' | 'miscellaneous' | 'movement' | 'overlay' | 'selection' | 'view'

/**
 * One row of the action table: what it is called, where it lives and which combos fire it.
 *
 * @remarks
 * - `modes` is the list of modes the action is allowed in; omitted means every mode except `typing`
 * - `hold` actions are the ones the render loop reads (the movement): they have no handler
 * - the table holds no implementation: the handlers are registered at startup, so this file stays
 * pure data (and the tests can read it without a browser)
 */
export type KeyboardAction = {
  id: KeyboardActionId
  label: string
  group: KeyboardGroup
  keys: KeyComboInput[]
  modes?: KeyboardMode[]
  hold?: boolean
}

/**
 * The action table: every page function, with or without a hotkey.
 *
 * @remarks
 * - the movement and the Escape key only work while the pointer is locked (the scene has the mouse)
 * - the toggles work in the scene and in the plain editor, but not while typing or while a dialog is
 * open, so a hotkey can not disturb the input of a dialog
 * - `toggleCameraInfo` has no key on purpose: it is listed so a settings panel can offer one
 * - `Escape` is the browser's own key while the pointer is locked (Firefox does not even deliver the
 * `keydown`), which is why the selection has its own `C` key. `closeDialog` uses `Escape` in the
 * dialog mode, where the pointer is not locked.
 */
export const keyboardActions: readonly KeyboardAction[] = [
  {
    id: 'toggleTransform',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheTransformGizmo')
    },
    group: 'view',
    keys: [{ code: 'Digit1' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleRotate',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheRotateGizmo')
    },
    group: 'view',
    keys: [{ code: 'Digit2' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleScale',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheScaleGizmo')
    },
    group: 'view',
    keys: [{ code: 'Digit3' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleMesh',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheMesh')
    },
    group: 'view',
    keys: [{ code: 'KeyM' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleWireframe',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheWireframe')
    },
    group: 'view',
    keys: [{ code: 'KeyX' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleNormals',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheNormals')
    },
    group: 'view',
    keys: [{ code: 'KeyN' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleRooms',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheRooms')
    },
    group: 'view',
    keys: [{ code: 'KeyR' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleCameraInfo',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheCameraInfo')
    },
    group: 'view',
    keys: [],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'togglePortals',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleThePortals')
    },
    group: 'overlay',
    keys: [{ code: 'KeyP' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleTextures',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheTextures')
    },
    group: 'view',
    keys: [{ code: 'KeyT' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleLights',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheLights')
    },
    group: 'overlay',
    keys: [{ code: 'KeyL' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleHelp',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheKeys')
    },
    group: 'view',
    // the layout presets left the function keys, so F1 opens the key help; it answers in a text field too, where the old
    // H was left to the author's typing
    keys: [{ code: 'F1' }],
  },
  {
    id: 'clearSelection',
    get label(): string {
      return tr('ui.modules.keyboard.actions.clearTheSelection')
    },
    group: 'selection',
    keys: [{ code: 'KeyC' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'copySelection',
    get label(): string {
      return tr('ui.modules.keyboard.actions.copyTheSelection')
    },
    group: 'selection',
    keys: [{ key: 'c', mods: ['primary'] }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'pasteSelection',
    get label(): string {
      return tr('ui.modules.keyboard.actions.pasteTheClipboard')
    },
    group: 'selection',
    keys: [{ key: 'v', mods: ['primary'] }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'deleteSelectedPolygons',
    get label(): string {
      return tr('ui.modules.keyboard.actions.deleteTheSelection')
    },
    group: 'selection',
    keys: [{ code: 'Delete' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'createFaceGroup',
    get label(): string {
      return tr('ui.modules.keyboard.actions.groupOrUngroupTheSelection')
    },
    group: 'miscellaneous',
    keys: [{ key: 'g', mods: ['primary'] }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'undo',
    get label(): string {
      return tr('ui.modules.keyboard.actions.undo')
    },
    group: 'history',
    // the character, not the physical key: on the Hungarian (QWERTZ) layout the key labeled Z sits where a US
    // keyboard has Y, and the user presses the label
    keys: [{ key: 'z', mods: ['primary'] }],
    // a field undoes its own text: the undo of the level must not take the key of it (TODO 381, the scripts)
    modes: ['editor', 'pointerLocked', 'dialog'],
  },
  {
    id: 'redo',
    get label(): string {
      return tr('ui.modules.keyboard.actions.redo')
    },
    group: 'history',
    // `Ctrl+Y` is what the help shows; `Ctrl+Shift+Z` is the alias every other editor has, so it works too and
    // the help does not promise it
    keys: [
      { key: 'y', mods: ['primary'] },
      { key: 'z', mods: ['primary', 'shift'] },
    ],
    // the redo of a field is the field's, the same way as its undo (TODO 381)
    modes: ['editor', 'pointerLocked', 'dialog'],
  },
  {
    id: 'openCameraDialog',
    get label(): string {
      return tr('ui.modules.keyboard.actions.openTheCameraDialog')
    },
    group: 'camera',
    keys: [],
    modes: ['editor'],
  },
  {
    id: 'unlockPointer',
    get label(): string {
      return tr('ui.modules.keyboard.actions.leaveTheScene')
    },
    group: 'camera',
    keys: [{ code: 'Escape' }],
    modes: ['pointerLocked'],
  },
  {
    id: 'closeDialog',
    get label(): string {
      return tr('ui.modules.keyboard.actions.closeTheDialog')
    },
    group: 'camera',
    keys: [{ code: 'Escape' }],
    modes: ['dialog', 'typing'],
  },
  {
    id: 'moveForward',
    get label(): string {
      return tr('ui.modules.keyboard.actions.moveForward')
    },
    group: 'movement',
    keys: [{ code: 'KeyW' }, { code: 'ArrowUp' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'moveBackward',
    get label(): string {
      return tr('ui.modules.keyboard.actions.moveBackward')
    },
    group: 'movement',
    keys: [{ code: 'KeyS' }, { code: 'ArrowDown' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'moveLeft',
    get label(): string {
      return tr('ui.modules.keyboard.actions.moveLeft')
    },
    group: 'movement',
    keys: [{ code: 'KeyA' }, { code: 'ArrowLeft' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'moveRight',
    get label(): string {
      return tr('ui.modules.keyboard.actions.moveRight')
    },
    group: 'movement',
    keys: [{ code: 'KeyD' }, { code: 'ArrowRight' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'moveSlower',
    get label(): string {
      return tr('ui.modules.keyboard.actions.moveSlower')
    },
    group: 'movement',
    keys: [{ code: 'ShiftLeft' }, { code: 'ShiftRight' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'stepPreviousFace',
    get label(): string {
      return tr('ui.modules.keyboard.actions.previousFaceOfTheSelection')
    },
    group: 'selection',
    keys: [{ code: 'Comma' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'stepNextFace',
    get label(): string {
      return tr('ui.modules.keyboard.actions.nextFaceOfTheSelection')
    },
    group: 'selection',
    keys: [{ code: 'Period' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleEntities',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheEntities')
    },
    group: 'overlay',
    keys: [{ code: 'KeyE' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleZones',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheZones')
    },
    group: 'overlay',
    // the character, not the physical key: on the Hungarian (QWERTZ) layout the key labeled Z sits where a US
    // keyboard has Y, and the owner presses the label
    keys: [{ key: 'z' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleFogs',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheFogs')
    },
    group: 'overlay',
    keys: [{ code: 'KeyF' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleAnchors',
    get label(): string {
      return tr('ui.modules.keyboard.actions.toggleTheAnchors')
    },
    group: 'overlay',
    // temporary hotkey (2026-12-21, the owner)
    keys: [{ code: 'KeyO' }],
    modes: ['editor', 'pointerLocked'],
  },
]
