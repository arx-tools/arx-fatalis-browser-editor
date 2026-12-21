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
  | 'presetEditor'
  | 'presetEntities'
  | 'presetLighter'
  | 'presetPainter'
  | 'presetRooms'
  | 'presetRoomsEditor'
  | 'presetViewer'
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
  'camera' | 'developer' | 'history' | 'layouts' | 'miscellaneous' | 'movement' | 'overlay' | 'selection' | 'view'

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
 * The modes of a preset action.
 *
 * @remarks
 * The presets are controls of the shell, but a function key **belongs to the browser while a text field has the focus**
 * (2026-12-08, the owner): in the `.rooms` and the ASL editor the author wants the `F3` find of the browser, and the
 * layout switch took that key away (the 2026-12-05 decision was the other way around). The presets fire in the editor
 * and under a locked pointer, and a field keeps the function keys of the browser. The layout comes back with a click on
 * a widget, or with the menu of the presets (a key for a field can follow, if the author asks for one).
 */
const PRESET_MODES: KeyboardMode[] = ['editor', 'pointerLocked']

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
    label: 'Toggle the transform gizmo',
    group: 'view',
    keys: [{ code: 'Digit1' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleRotate',
    label: 'Toggle the rotate gizmo',
    group: 'view',
    keys: [{ code: 'Digit2' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleScale',
    label: 'Toggle the scale gizmo',
    group: 'view',
    keys: [{ code: 'Digit3' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleMesh',
    label: 'Toggle the mesh',
    group: 'view',
    keys: [{ code: 'KeyM' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleWireframe',
    label: 'Toggle the wireframe',
    group: 'view',
    keys: [{ code: 'KeyX' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleNormals',
    label: 'Toggle the normals',
    group: 'view',
    keys: [{ code: 'KeyN' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleRooms',
    label: 'Toggle the rooms',
    group: 'view',
    keys: [{ code: 'KeyR' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleCameraInfo',
    label: 'Toggle the camera info',
    group: 'view',
    keys: [],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'togglePortals',
    label: 'Toggle the portals',
    group: 'overlay',
    keys: [{ code: 'KeyP' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleTextures',
    label: 'Toggle the textures',
    group: 'view',
    keys: [{ code: 'KeyT' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleLights',
    label: 'Toggle the lights',
    group: 'overlay',
    keys: [{ code: 'KeyL' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleHelp',
    label: 'Toggle the keys',
    group: 'view',
    keys: [{ code: 'KeyH' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'clearSelection',
    label: 'Clear the selection',
    group: 'selection',
    keys: [{ code: 'KeyC' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'copySelection',
    label: 'Copy the selection',
    group: 'selection',
    keys: [{ key: 'c', mods: ['primary'] }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'pasteSelection',
    label: 'Paste the clipboard',
    group: 'selection',
    keys: [{ key: 'v', mods: ['primary'] }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'deleteSelectedPolygons',
    label: 'Delete the selection',
    group: 'selection',
    keys: [{ code: 'Delete' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'createFaceGroup',
    label: 'Group or ungroup the selection',
    group: 'miscellaneous',
    keys: [{ key: 'g', mods: ['primary'] }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'undo',
    label: 'Undo',
    group: 'history',
    // the character, not the physical key: on the Hungarian (QWERTZ) layout the key labeled Z sits where a US
    // keyboard has Y, and the user presses the label
    keys: [{ key: 'z', mods: ['primary'] }],
    // a field undoes its own text: the undo of the level must not take the key of it (TODO 381, the scripts)
    modes: ['editor', 'pointerLocked', 'dialog'],
  },
  {
    id: 'redo',
    label: 'Redo',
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
    label: 'Open the camera dialog',
    group: 'camera',
    keys: [],
    modes: ['editor'],
  },
  {
    id: 'unlockPointer',
    label: 'Leave the scene',
    group: 'camera',
    keys: [{ code: 'Escape' }],
    modes: ['pointerLocked'],
  },
  {
    id: 'closeDialog',
    label: 'Close the dialog',
    group: 'camera',
    keys: [{ code: 'Escape' }],
    modes: ['dialog', 'typing'],
  },
  {
    id: 'moveForward',
    label: 'Move forward',
    group: 'movement',
    keys: [{ code: 'KeyW' }, { code: 'ArrowUp' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'moveBackward',
    label: 'Move backward',
    group: 'movement',
    keys: [{ code: 'KeyS' }, { code: 'ArrowDown' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'moveLeft',
    label: 'Move left',
    group: 'movement',
    keys: [{ code: 'KeyA' }, { code: 'ArrowLeft' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'moveRight',
    label: 'Move right',
    group: 'movement',
    keys: [{ code: 'KeyD' }, { code: 'ArrowRight' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'moveSlower',
    label: 'Move slower',
    group: 'movement',
    keys: [{ code: 'ShiftLeft' }, { code: 'ShiftRight' }],
    modes: ['pointerLocked'],
    hold: true,
  },
  {
    id: 'presetViewer',
    label: 'Viewer',
    group: 'layouts',
    keys: [{ code: 'F1' }],
    modes: PRESET_MODES,
  },
  {
    id: 'presetEditor',
    label: 'Editor',
    group: 'layouts',
    keys: [{ code: 'F2' }],
    modes: PRESET_MODES,
  },
  {
    id: 'presetPainter',
    label: 'Painter',
    group: 'layouts',
    keys: [{ code: 'F3' }],
    modes: PRESET_MODES,
  },
  {
    id: 'presetRooms',
    label: 'Rooms',
    group: 'layouts',
    keys: [{ code: 'F4' }],
    modes: PRESET_MODES,
  },
  {
    id: 'presetLighter',
    label: 'Lighter',
    group: 'layouts',
    keys: [{ code: 'F5' }],
    modes: PRESET_MODES,
  },
  {
    id: 'stepPreviousFace',
    label: 'Previous face of the selection',
    group: 'selection',
    keys: [{ code: 'Comma' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'stepNextFace',
    label: 'Next face of the selection',
    group: 'selection',
    keys: [{ code: 'Period' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleEntities',
    label: 'Toggle the entities',
    group: 'overlay',
    keys: [{ code: 'KeyE' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleZones',
    label: 'Toggle the zones',
    group: 'overlay',
    // the character, not the physical key: on the Hungarian (QWERTZ) layout the key labeled Z sits where a US
    // keyboard has Y, and the owner presses the label
    keys: [{ key: 'z' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleFogs',
    label: 'Toggle the fogs',
    group: 'overlay',
    keys: [{ code: 'KeyF' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'toggleAnchors',
    label: 'Toggle the anchors',
    group: 'overlay',
    // temporary hotkey (2026-12-21, the owner)
    keys: [{ code: 'KeyO' }],
    modes: ['editor', 'pointerLocked'],
  },
  {
    id: 'presetEntities',
    label: 'Entities',
    group: 'layouts',
    keys: [{ code: 'F6' }],
    modes: PRESET_MODES,
  },
  {
    id: 'presetRoomsEditor',
    label: '.rooms Editor',
    group: 'layouts',
    keys: [{ code: 'F7' }],
    modes: PRESET_MODES,
  },
]
