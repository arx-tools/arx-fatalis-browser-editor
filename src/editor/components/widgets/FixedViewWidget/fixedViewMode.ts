import { parseJson } from '../../../modules/persistedRef/functions.ts'
import { persistedRef } from '../../../modules/persistedRef/persistedRef.ts'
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
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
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
 * The direction the fixed view shows the level from.
 *
 * @remarks
 * One fixed view widget is on the dock, so its direction is one preference of the editor and not a value of the level.
 * The direction is kept in the localStorage, so the next visit starts on the view the author left it on; a stored
 * value this build does not know falls back to the top view.
 */
export const fixedViewMode = persistedRef<CameraViewMode>({
  key: 'fixedViewMode',
  defaultValue: 'top',
  persistInLocalStorage: true,
  deserialize: (raw: string): CameraViewMode | undefined => {
    const value: unknown = parseJson(raw)

    if (isFixedViewMode(value)) {
      return value
    }

    return undefined
  },
})
