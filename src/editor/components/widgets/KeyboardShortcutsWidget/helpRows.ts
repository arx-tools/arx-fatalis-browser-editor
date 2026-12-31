import { isMacKeyboard } from '../../../modules/keyboard/keyboard.ts'
import type { KeyboardActionId } from '../../../modules/keyboard/actions.ts'
import { history } from '../../../modules/history/history.ts'
import { resetHistorySteps } from '../../../modules/level/edit/editing.ts'
import { isViewAtDefault, resetViewSwitches, type ViewSwitch } from '../shared/levelDisplay.ts'
import type { EditModeSwitch } from '../shared/editModes.ts'
import { t as tr } from '../../../modules/i18n/i18n.ts'

/**
 * One cell of the key column: a key cap with a text, or one with an icon of the library.
 */
export type HelpKey =
  { readonly kind: 'icon'; readonly icon: 'command' | 'mouse-left' } | { readonly kind: 'text'; readonly text: string }

/**
 * A switch the help can flip from its row.
 */
export type HelpToggle = ViewSwitch | EditModeSwitch

/**
 * One row of the key help: the keys of an action, what they do, and the switch behind it.
 *
 * @remarks
 * A row that stands for an action of the keyboard table names it in `actionId`, and its keys are read from the
 * **bindings** (so a rebound key shows up here, and the list can not drift from the keys the editor answers): the
 * hand-written `keys` are for the gestures that no action covers (the mouse, the Shift of the snapping).
 */
export type HelpRow = {
  /**
   * The keys of a gesture, in the order of the press: the cells are joined with a plus sign.
   */
  readonly keys?: readonly HelpKey[]
  /**
   * The action whose keys the row shows: its parts come from the bindings, one cap each.
   */
  readonly actionId?: KeyboardActionId
  /**
   * What the keys do.
   */
  readonly action: string
  /**
   * How the gesture is repeated, if it is: the double click shows it as `× 2` after the key.
   */
  readonly suffix?: string
  /**
   * The switch the row carries: the eye of the row flips it.
   */
  readonly toggle?: HelpToggle
  /**
   * The switch the row sits under: a row under a switch that is off is grayed out, and its eye is disabled.
   */
  readonly parent?: HelpToggle
  /**
   * The history command the row runs, if it has one: the row then shows an undo or a redo button.
   *
   * @remarks
   * The button is disabled when the step it would take is not there (the beginning or the end of the history), so
   * the widget shows what can be done, the same way the eye of the view rows shows what is on.
   */
  readonly button?: 'redo' | 'undo'
}

/**
 * The reset button of a section: what it is called, when it can be pressed, and what it does.
 */
export type HelpReset = {
  /**
   * The tooltip and the screen reader name of the button.
   */
  readonly title: string
  /**
   * Whether the button is disabled: there is nothing to reset.
   */
  readonly disabled: () => boolean
  /**
   * The reset itself.
   */
  readonly run: () => void
}

/**
 * One section of the key help.
 */
export type HelpSection = {
  /**
   * The name of the section, shown above its rows.
   */
  readonly title: string
  /**
   * The rows of the section.
   */
  readonly rows: readonly HelpRow[]
  /**
   * The reset of the section, when its header carries a button for it.
   */
  readonly reset?: HelpReset
}

/**
 * The words the buttons use for the switches of the rows.
 */
export const switchNames: Record<HelpToggle, string> = {
  get mesh(): string {
    return tr('help.switch.mesh')
  },
  get wireframe(): string {
    return tr('help.switch.wireframe')
  },
  get exportGrid(): string {
    return tr('help.switch.exportGrid')
  },
  get roomColors(): string {
    return tr('help.switch.roomColors')
  },
  get textures(): string {
    return tr('help.switch.textures')
  },
  get portals(): string {
    return tr('help.switch.portals')
  },
  get zones(): string {
    return tr('help.switch.zones')
  },
  get fogs(): string {
    return tr('help.switch.fogs')
  },
  get lights(): string {
    return tr('help.switch.lights')
  },
  get normals(): string {
    return tr('help.switch.normals')
  },
  get entities(): string {
    return tr('help.switch.entities')
  },
  get anchors(): string {
    return tr('help.switch.anchors')
  },
  get transform(): string {
    return tr('help.switch.transform')
  },
  get rotate(): string {
    return tr('help.switch.rotate')
  },
  get scale(): string {
    return tr('help.switch.scale')
  },
}

/**
 * The left button of the mouse, as the icon the library draws.
 */
const leftButton: HelpKey = { kind: 'icon', icon: 'mouse-left' }

/**
 * The key that takes a face out of the selection: `Ctrl` everywhere, and the `Cmd` of the mac.
 *
 * @remarks
 * The editor answers to both on every platform (`selectionModeOf` reads `ctrlKey` and `metaKey`), the help
 * only shows the one the platform puts under the fingers.
 */
let deselectKey: HelpKey = {
  kind: 'text',
  get text(): string {
    return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.ctrl')
  },
}

if (isMacKeyboard()) {
  deselectKey = { kind: 'icon', icon: 'command' }
}

/**
 * Whether the history has nothing to take back, so its reset button is disabled.
 */
function isHistoryAtStart(): boolean {
  return !history.canUndo.value
}

/**
 * The sections of the key help, in the order they are read.
 *
 * @remarks
 * The rows of the keys the editor answers are the **actions of the keyboard table** (`actionId`), so their caps come
 * from the bindings and a new key of an action lands here without a second list (2026-11-22, the 68). The gestures the
 * table does not cover (the mouse of the selection, the `Shift` of the snapping) keep their own caps. A section title is
 * a group of the table in its own words.
 */
export const helpSections: readonly HelpSection[] = [
  {
    get title(): string {
      return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.viewContext')
    },
    reset: {
      get title(): string {
        return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.resetViewContext')
      },
      disabled: (): boolean => {
        return isViewAtDefault.value
      },
      run: resetViewSwitches,
    },
    // the action is the name of the switch with a capital (2026-11-12, the owner): Wireframe, Mesh, Rooms, Portals
    rows: [
      {
        actionId: 'toggleWireframe',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.wireframe')
        },
        toggle: 'wireframe',
      },
      // the normals of the faces and the corners: a line over the mesh, built from the visible polygons (TODO 277)
      {
        actionId: 'toggleNormals',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.normals')
        },
        toggle: 'normals',
      },
      {
        actionId: 'toggleMesh',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.mesh')
        },
        toggle: 'mesh',
      },
      {
        actionId: 'togglePortals',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.portals')
        },
        toggle: 'portals',
        parent: 'mesh',
      },
      {
        actionId: 'toggleRooms',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.rooms')
        },
        toggle: 'roomColors',
        parent: 'mesh',
      },
      {
        actionId: 'toggleTextures',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.textures')
        },
        toggle: 'textures',
        parent: 'mesh',
      },
      {
        actionId: 'toggleLights',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.lightMarkers')
        },
        toggle: 'lights',
      },
      // the entities of the level: the door of level 0 is the first one the editor draws (TODO 239)
      {
        actionId: 'toggleEntities',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.entities')
        },
        toggle: 'entities',
      },
      // the zones of the DLF, as a read of the level over the mesh (2026-11-30, the owner)
      {
        actionId: 'toggleZones',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.zones')
        },
        toggle: 'zones',
      },
      // the fogs of the DLF, a volume read like the zones (2026-11-30, the owner)
      {
        actionId: 'toggleFogs',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.fogs')
        },
        toggle: 'fogs',
      },
      // the temporary anchor overlay switch (2026-12-21, the owner)
      {
        actionId: 'toggleAnchors',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.anchors')
        },
        toggle: 'anchors',
      },
    ],
  },
  {
    get title(): string {
      return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.editModes')
    },
    // the eye of a row is the switch of the mode, as in the view context, and the two modes are exclusive (the
    // store keeps them apart, so the eyes can not show both on)
    rows: [
      {
        actionId: 'toggleTransform',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.transform')
        },
        toggle: 'transform',
      },
      {
        actionId: 'toggleRotate',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.rotate')
        },
        toggle: 'rotate',
      },
      {
        actionId: 'toggleScale',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.scale')
        },
        toggle: 'scale',
      },
      // the temporary switch of the snapping: Shift turns it on for the length of a drag, the magnet is the same
      // switch (2026-11-21, the owner)
      {
        keys: [
          {
            kind: 'text',
            get text(): string {
              return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.shift')
            },
          },
        ],
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.translateSnappingRotationSnapping')
        },
      },
    ],
  },
  {
    get title(): string {
      return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.3dView')
    },
    // the walk of the scene (the same keys the game has, held down while the pointer is locked), and the way out
    rows: [
      {
        actionId: 'moveForward',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.moveForward')
        },
      },
      {
        actionId: 'moveBackward',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.moveBackward')
        },
      },
      {
        actionId: 'moveLeft',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.moveLeft')
        },
      },
      {
        actionId: 'moveRight',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.moveRight')
        },
      },
      {
        actionId: 'moveSlower',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.moveSlower')
        },
      },
      {
        actionId: 'unlockPointer',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.leaveTheScene')
        },
      },
    ],
  },
  {
    get title(): string {
      return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.history')
    },
    reset: {
      get title(): string {
        return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.takeEveryStepBack')
      },
      disabled: isHistoryAtStart,
      run: resetHistorySteps,
    },
    rows: [
      {
        actionId: 'undo',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.undo')
        },
        button: 'undo',
      },
      {
        actionId: 'redo',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.redo')
        },
        button: 'redo',
      },
    ],
  },
  {
    get title(): string {
      return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.selection')
    },
    rows: [
      {
        keys: [leftButton],
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.selectFacesLightsEntitiesEtc')
        },
      },
      {
        keys: [leftButton],
        suffix: '× 2',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.fillSelectionByViewContext')
        },
      },
      {
        keys: [
          {
            kind: 'text',
            get text(): string {
              return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.shift_2')
            },
          },
          leftButton,
        ],
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.addToSelection')
        },
      },
      {
        keys: [deselectKey, leftButton],
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.removeFromSelection')
        },
      },
      {
        actionId: 'clearSelection',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.clearTheSelection')
        },
      },
      // the copy and the paste of the selection: `primary` is Ctrl everywhere and the Cmd of the mac (the row above the
      // delete, the order of the keyboard section of the ticket). The clipboard is one for the whole editor, so a copy
      // takes the faces, the lights and the entities of the selection (TODO 372)
      {
        actionId: 'copySelection',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.copyTheSelection')
        },
      },
      {
        actionId: 'pasteSelection',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.pasteFromClipboard')
        },
      },
      {
        actionId: 'deleteSelectedPolygons',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.deleteTheSelection')
        },
      },
      // the two steps of the selection: the camera goes to a face of it, so a face no view shows can be found
      // (2026-11-22, the owner)
      {
        actionId: 'stepPreviousFace',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.jumpToPreviousFaceOfTheSelection')
        },
      },
      {
        actionId: 'stepNextFace',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.jumpToNextFaceOfTheSelection')
        },
      },
      {
        actionId: 'createFaceGroup',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.groupOrUngroupTheSelection')
        },
      },
    ],
  },
  {
    // the section of the keys that belong to none of the others (2026-11-14, the owner). The row of the popup is here,
    // so a layout without the widget still shows the list, and the dialog says how it opens
    get title(): string {
      return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.miscellaneous')
    },
    rows: [
      {
        actionId: 'toggleHelp',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.showTheKeyboardShortcutsPopup')
        },
      },
      {
        actionId: 'closeDialog',
        get action(): string {
          return tr('ui.components.widgets.KeyboardShortcutsWidget.helpRows.closeOpenDialog')
        },
      },
    ],
  },
]
