import { parseJson } from '../../../modules/persistedRef/functions.ts'
import { WIDGET_KINDS } from '../../../modules/layout/widgetKinds.ts'
import { persistedRef, type PersistedRef } from '../../../modules/persistedRef/persistedRef.ts'
import { t as tr } from '../../../modules/i18n/i18n.ts'
import type { CameraViewMode } from './cameraAlign.ts'

/**
 * One direction of the fixed view, with its label.
 */
export type FixedViewModeOption = {
  readonly id: CameraViewMode
  readonly label: string
}

/**
 * The six directions a fixed view can show, in the order of its dropdown.
 */
export const FIXED_VIEW_MODES: readonly FixedViewModeOption[] = [
  {
    id: 'top',
    get label(): string {
      return tr('ui.components.widgets.FixedViewWidget.fixedViewMode.top')
    },
  },
  {
    id: 'bottom',
    get label(): string {
      return tr('ui.components.widgets.FixedViewWidget.fixedViewMode.bottom')
    },
  },
  {
    id: 'front',
    get label(): string {
      return tr('ui.components.widgets.FixedViewWidget.fixedViewMode.front')
    },
  },
  {
    id: 'back',
    get label(): string {
      return tr('ui.components.widgets.FixedViewWidget.fixedViewMode.back')
    },
  },
  {
    id: 'left',
    get label(): string {
      return tr('ui.components.widgets.FixedViewWidget.fixedViewMode.left')
    },
  },
  {
    id: 'right',
    get label(): string {
      return tr('ui.components.widgets.FixedViewWidget.fixedViewMode.right')
    },
  },
]

/**
 * Tells whether a value is a direction of the fixed view.
 *
 * @param value The value to read.
 *
 * @returns True when the value is one of the six modes.
 */
function isFixedViewMode(value: unknown): value is CameraViewMode {
  return FIXED_VIEW_MODES.some((option) => {
    return option.id === value
  })
}

/**
 * The mode refs of the fixed view instances, keyed by their instance id.
 */
const modes = new Map<string, PersistedRef<CameraViewMode>>()

/**
 * The default direction of a fixed view instance.
 *
 * @param instance The instance id of the fixed view.
 *
 * @returns The direction the instance starts in when it has no stored choice.
 */
function defaultModeOf(instance: string): CameraViewMode {
  for (const option of FIXED_VIEW_MODES) {
    if (instance === `${WIDGET_KINDS.fixedView}#${option.id}`) {
      return option.id
    }
  }

  return 'top'
}

/**
 * The direction one fixed view instance shows the level from.
 *
 * @remarks
 * The direction belongs to the widget instance and not to the level. The singleton instance of the kind keeps the old
 * `fixedViewMode` key, so the existing saved choice survives; a second fixed view gets its own key by its instance id.
 * A stored value this build does not know falls back to the top view. The named instances of the factory Editor preset
 * (`fixed-view#left` and `fixed-view#front`) start in their direction, so its three views keep the old top, left and
 * front set.
 *
 * @param instance The instance id of the fixed view; the singleton of the kind when it is omitted.
 *
 * @returns The persisted direction ref of that instance.
 */
export function fixedViewModeOf(instance: string = WIDGET_KINDS.fixedView): PersistedRef<CameraViewMode> {
  const existing = modes.get(instance)

  if (existing !== undefined) {
    return existing
  }

  let key = `fixedViewMode:${instance}`

  if (instance === WIDGET_KINDS.fixedView) {
    key = 'fixedViewMode'
  }

  const mode = persistedRef<CameraViewMode>({
    key,
    defaultValue: defaultModeOf(instance),
    persistInLocalStorage: true,
    deserialize: (raw: string): CameraViewMode | undefined => {
      const value: unknown = parseJson(raw)

      if (isFixedViewMode(value)) {
        return value
      }

      return undefined
    },
  })

  modes.set(instance, mode)

  return mode
}
