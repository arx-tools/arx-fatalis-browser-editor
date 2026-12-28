import { computed } from 'vue'
import { persistedRef } from '../../persistedRef/persistedRef.ts'
import { currentMapId } from '../source/maps.ts'
import type { MinimapSource } from './minimap.ts'

/**
 * The author's choice for the minimap of a map.
 */
export type MinimapChoice = {
  /**
   * Whether the minimap is on. When it is off, the export writes a black `map.bmp`, which hides the minimap in the game.
   */
  readonly enabled: boolean
  /**
   * Which map the viewer shows and the export writes: the game's map, the level's own map or the map generated from
   * the current mesh.
   */
  readonly source: MinimapSource
}

/**
 * The choice a map starts with: the minimap is on, and the viewer shows the map the game actually loads.
 */
export const DEFAULT_MINIMAP_CHOICE: MinimapChoice = {
  enabled: true,
  source: 'game',
}

/**
 * Whether a stored value is a minimap source.
 *
 * @param value The stored value.
 *
 * @returns True when the value is one of the sources.
 */
function isMinimapSourceOf(value: unknown): value is MinimapSource {
  return typeof value === 'string' && ['game', 'level', 'generated'].includes(value)
}

/**
 * The choices the author made, by map id.
 */
type MinimapChoices = Readonly<Record<string, MinimapChoice>>

/**
 * The minimap choices, by map id.
 */
const minimapChoices = persistedRef<MinimapChoices>({
  key: 'minimapChoices',
  defaultValue: {},
  persistInLocalStorage: true,
  deserialize: (raw) => {
    try {
      const value: unknown = JSON.parse(raw)

      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return undefined
      }

      const choices: Record<string, MinimapChoice> = {}

      for (const [mapId, choice] of Object.entries(value as Record<string, unknown>)) {
        if (typeof choice !== 'object' || choice === null || Array.isArray(choice)) {
          continue
        }

        const { enabled } = choice as Record<string, unknown>
        const { source } = choice as Record<string, unknown>

        if (typeof enabled === 'boolean' && isMinimapSourceOf(source)) {
          choices[mapId] = { enabled, source }
        }
      }

      return choices
    } catch {
      return undefined
    }
  },
})

/**
 * Removes the minimap choice of a map.
 *
 * @param mapId The value of the map.
 */
export function forgetMinimapChoiceOf(mapId: string): void {
  const next = Object.fromEntries(
    Object.entries(minimapChoices.value).filter(([id]) => {
      return id !== mapId
    }),
  )

  minimapChoices.value = next
}

/**
 * The minimap choice of a map: the author's choice, or the default of the editor.
 *
 * @param mapId The value of the map.
 * @param choices The stored choices, by map id.
 *
 * @returns The active choice of the map.
 */
export function minimapChoiceOfMapId(mapId: string, choices: MinimapChoices): MinimapChoice {
  return choices[mapId] ?? DEFAULT_MINIMAP_CHOICE
}

/**
 * The minimap choice of the map on the screen.
 *
 * @remarks
 * The choice is kept per map, like the anchor mode: a level can hide its minimap while the next one keeps its own.
 */
export const minimapChoice = computed<MinimapChoice>({
  get: () => {
    return minimapChoiceOfMapId(currentMapId.value, minimapChoices.value)
  },
  set: (value) => {
    minimapChoices.value = { ...minimapChoices.value, [currentMapId.value]: value }
  },
})

/**
 * Whether the minimap is on for the map on the screen.
 */
export const minimapEnabled = computed<boolean>({
  get: () => {
    return minimapChoice.value.enabled
  },
  set: (enabled) => {
    minimapChoice.value = { ...minimapChoice.value, enabled }
  },
})

/**
 * Which map the viewer shows and the export writes for the map on the screen.
 */
export const minimapSource = computed<MinimapSource>({
  get: () => {
    return minimapChoice.value.source
  },
  set: (source) => {
    minimapChoice.value = { ...minimapChoice.value, source }
  },
})
