import { computed } from 'vue'
import type { AnchorGeneratorOptions } from '../../../generator/anchor-generator.js'
import { currentMapId } from '../level/source/maps/mapId.ts'
import { persistedRef } from '../persistedRef/persistedRef.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * What the editor writes into the anchor graph of an exported level.
 *
 * @remarks
 * `original` keeps the anchors the level was loaded with. `keep-all` runs the DANAE-method generator (v17) on the
 * exported polygons and keeps every generated anchor and component. The experimental component modes were removed
 * (2026-12-21, the owner): the dropdown now offers only these two.
 */
export type AnchorMode = 'original' | 'keep-all'

/**
 * One row of the anchor mode dropdown.
 */
export type AnchorModeOption = {
  /**
   * The value the stored setting holds.
   */
  readonly id: AnchorMode
  /**
   * The name the dropdown shows.
   */
  readonly label: string
  /**
   * The generator settings the mode adds to the v17 defaults; `undefined` keeps the loaded anchors.
   */
  readonly generatorOptions: AnchorGeneratorOptions | undefined
}

/**
 * All anchor modes, in the order the dropdown shows them.
 */
export const ANCHOR_MODES: readonly AnchorModeOption[] = [
  {
    id: 'original',
    get label(): string {
      return tr('ui.modules.anchors.anchorMode.keepOriginalAnchors')
    },
    generatorOptions: undefined,
  },
  {
    id: 'keep-all',
    get label(): string {
      return tr('ui.modules.anchors.anchorMode.generateAnchors')
    },
    generatorOptions: {
      dropUnreachableComponents: false,
      dropIsolated: false,
      minComponentSize: 1,
    },
  },
]

/**
 * Tells whether a stored value is one of {@link ANCHOR_MODES}.
 *
 * @param value The value to check.
 *
 * @returns True when the value names an anchor mode.
 */
export function isAnchorMode(value: unknown): value is AnchorMode {
  for (const option of ANCHOR_MODES) {
    if (option.id === value) {
      return true
    }
  }

  return false
}

/**
 * Reads the option of an anchor mode.
 *
 * @param mode The value the select stored.
 *
 * @returns The matching dropdown row.
 */
export function anchorModeOptionOf(mode: AnchorMode): AnchorModeOption {
  for (const option of ANCHOR_MODES) {
    if (option.id === mode) {
      return option
    }
  }

  // The type says every mode has an option; this is the safety net for a value that came out of the storage before
  // the modes were complete.
  return ANCHOR_MODES[0]
}

/**
 * The modes the author chose, by the map they chose them on.
 */
type AnchorModeChoices = Readonly<Record<string, AnchorMode>>

/**
 * The chosen anchor modes, by map id.
 */
const anchorModes = persistedRef<AnchorModeChoices>({
  key: 'anchorModes',
  defaultValue: {},
  persistInLocalStorage: true,
  deserialize: (raw) => {
    try {
      const value: unknown = JSON.parse(raw)

      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return undefined
      }

      const choices: Record<string, AnchorMode> = {}

      for (const [mapId, mode] of Object.entries(value as Record<string, unknown>)) {
        if (isAnchorMode(mode)) {
          choices[mapId] = mode
        }
      }

      return choices
    } catch {
      return undefined
    }
  },
})

/**
 * The default anchor mode of a map.
 *
 * @remarks
 * An original level of the game has an anchor graph of its own, so the editor keeps it. A blank level and a custom
 * map have none: the generated graph is the default there (2026-12-22, the owner).
 *
 * @param mapId The value of the map.
 *
 * @returns The mode the map starts on.
 */
export function defaultAnchorModeOfMapId(mapId: string): AnchorMode {
  if (mapId.startsWith('arx:')) {
    return 'original'
  }

  return 'keep-all'
}

/**
 * Removes the anchor mode choice of a map.
 *
 * @param mapId The value of the map.
 */
export function forgetAnchorModeOf(mapId: string): void {
  const next = Object.fromEntries(
    Object.entries(anchorModes.value).filter(([id]) => {
      return id !== mapId
    }),
  )

  anchorModes.value = next
}

/**
 * The anchor mode of a map: the author's choice, or the default of its kind.
 *
 * @param mapId The value of the map.
 * @param choices The chosen modes, by map id.
 *
 * @returns The active mode of the map.
 */
export function anchorModeOfMapId(mapId: string, choices: AnchorModeChoices): AnchorMode {
  return choices[mapId] ?? defaultAnchorModeOfMapId(mapId)
}

/**
 * The anchor mode the export and the overlay use.
 *
 * @remarks
 * The mode is kept per map, and defaults by the kind of the map: an original level keeps its loaded anchor graph, a
 * blank or custom level starts on the generated keep-all graph. Choosing a mode on a map writes that map's entry.
 * The visibility switch is off by default and is separate from the mode, because the mode also decides what the
 * export writes.
 */
export const anchorMode = computed<AnchorMode>({
  get: () => {
    return anchorModeOfMapId(currentMapId.value, anchorModes.value)
  },
  set: (value) => {
    anchorModes.value = { ...anchorModes.value, [currentMapId.value]: value }
  },
})

/**
 * Whether the anchor graph is drawn over the level.
 *
 * @remarks
 * This is a view preference of its own, default off: the anchors are a debug layer like the portals or the zones. The
 * temporary `O` hotkey and the widget both flip it.
 */
export const isAnchorsVisible = persistedRef<boolean>({
  key: 'anchorsVisible',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Whether the vertical anchor ticks are drawn over the level.
 *
 * @remarks
 * The ticks are the blue lines above the anchors. They can be hidden while the links stay on, which makes the graph
 * itself easier to read. This is a view preference of its own and starts on, like the link overlay was the interesting
 * half of the debug layer.
 */
export const isAnchorTicksVisible = persistedRef<boolean>({
  key: 'anchorTicksVisible',
  defaultValue: true,
  persistInLocalStorage: true,
})

/**
 * Flips the anchor overlay.
 *
 * @remarks
 * The temporary `O` hotkey and the widget call this the same way the other view switches call their toggle.
 */
export function toggleAnchors(): void {
  isAnchorsVisible.value = !isAnchorsVisible.value
}

/**
 * Flips the vertical anchor ticks.
 */
export function toggleAnchorTicks(): void {
  isAnchorTicksVisible.value = !isAnchorTicksVisible.value
}
