import type { AnchorGeneratorOptions } from '../../../generator/anchor-generator.js'
import { persistedRef } from '../persistedRef/persistedRef.ts'

/**
 * What the editor writes into the anchor graph of an exported level.
 *
 * @remarks
 * `original` keeps the anchors the level was loaded with. The generated modes run the DANAE-method generator (v17) on
 * the exported polygons and differ only in how they choose the connected components. The modes are temporary: the
 * owner will bind a hotkey to the visibility switch later, and the component modes are for trying out the methods the
 * anchor research measured.
 */
export type AnchorMode = 'original' | 'keep-all' | 'keep-connected' | 'drop-small' | 'largest'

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
   * A short explanation shown under the dropdown.
   */
  readonly description: string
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
    label: 'Original anchors',
    description: 'Keep the anchors loaded with the level.',
    generatorOptions: undefined,
  },
  {
    id: 'keep-all',
    label: 'Generated: keep all',
    description: 'Keep every generated anchor and component.',
    generatorOptions: {
      dropUnreachableComponents: false,
      dropIsolated: false,
      minComponentSize: 1,
    },
  },
  {
    id: 'keep-connected',
    label: 'Generated: connected only',
    description: 'Drop generated anchors that have no link.',
    generatorOptions: {
      dropUnreachableComponents: false,
      dropIsolated: true,
      minComponentSize: 1,
    },
  },
  {
    id: 'drop-small',
    label: 'Generated: drop under 20',
    description: 'Drop generated components smaller than 20 anchors.',
    generatorOptions: {
      dropUnreachableComponents: false,
      dropIsolated: true,
      minComponentSize: 20,
    },
  },
  {
    id: 'largest',
    label: 'Generated: largest only',
    description: 'Keep only the largest generated component.',
    generatorOptions: {
      dropUnreachableComponents: true,
      dropIsolated: true,
      minComponentSize: 20,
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
 * The anchor mode the export and the overlay use.
 *
 * @remarks
 * The default is `original`, the behavior of the editor before the generator was wired in: a level that is opened and
 * exported again keeps the anchor graph of its file. The visibility switch is off by default and is separate from the
 * mode, because the mode also decides what the export writes.
 */
export const anchorMode = persistedRef<AnchorMode>({
  key: 'anchorMode',
  defaultValue: 'original',
  persistInLocalStorage: true,
  deserialize: (raw) => {
    try {
      const value: unknown = JSON.parse(raw)

      if (isAnchorMode(value)) {
        return value
      }

      return undefined
    } catch {
      return undefined
    }
  },
})

/**
 * Whether the anchor graph is drawn over the level.
 *
 * @remarks
 * This is a view preference of its own, default off: the anchors are a debug layer like the portals or the zones. The
 * owner will bind a hotkey to it later; the temporary widget is the only switch until then.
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
 * The future hotkey can call this the same way the other view switches call their toggle.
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
