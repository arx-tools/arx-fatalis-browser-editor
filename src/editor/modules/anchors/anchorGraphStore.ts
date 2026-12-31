import { ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import type { GeneratedAnchor } from '../../../generator/anchor-generator.js'
import { activeFaceGroups } from '../groups/groupState.ts'
import { levelRevision } from '../level/edit/editing.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { t } from '../i18n/i18n.ts'
import { anchorMode, isAnchorsVisible, type AnchorMode } from './anchorMode.ts'
import { anchorGraphOf } from './anchorGraphCache.ts'

/**
 * The anchor graph the views draw, with the level and the mode it belongs to.
 */
export type AnchorGraphState = {
  /**
   * The level the graph belongs to.
   */
  readonly map: ArxMap
  /**
   * The mode the graph was made in.
   */
  readonly mode: AnchorMode
  /**
   * The anchors of the graph.
   */
  readonly anchors: readonly GeneratedAnchor[]
  /**
   * The anchor indices of every cell, for the export. The original mode does not fill this.
   */
  readonly cellAnchors: ReadonlyMap<number, number[]>
  /**
   * The request number the graph was made for, so a late answer of another request can be ignored.
   */
  readonly request: number
}

/**
 * The anchor graph of the current level and mode, or `undefined` while there is none.
 */
export const anchorGraphState: ShallowRef<AnchorGraphState | undefined> = shallowRef(undefined)

/**
 * Whether the anchor graph is being generated.
 */
export const isAnchorGraphComputing: Ref<boolean> = ref(false)

/**
 * Why the last generation failed, if it did.
 */
export const anchorGraphError: Ref<string | undefined> = ref(undefined)

/**
 * How long the store waits for more changes before it starts a generation, in milliseconds.
 *
 * @remarks
 * An edit of the level can bump the revision on every frame of a drag. The timer restarts on every change, so the
 * generation runs once the pointers rest, and a mode switch or a visibility toggle waits the same short moment.
 */
const ANCHOR_REBUILD_DELAY = 250

/**
 * How many times the store asked for a graph.
 */
let requestCounter = 0

/**
 * The timer of the next rebuild, if one is waiting.
 */
let rebuildTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Reads the anchors of the original FTS graph in the shape the generator and the overlay use.
 *
 * @param map The level.
 *
 * @returns The anchors of its file.
 */
function originalAnchorsOf(map: ArxMap): GeneratedAnchor[] {
  return map.fts.anchors.map((anchor) => {
    return { position: anchor.data.position, linkedAnchors: anchor.linkedAnchors }
  })
}

/**
 * Writes the original graph into the store.
 *
 * @param map The level the graph belongs to.
 */
function writeOriginalGraph(map: ArxMap): void {
  anchorGraphState.value = {
    map,
    mode: 'original',
    anchors: originalAnchorsOf(map),
    cellAnchors: new Map(),
    request: ++requestCounter,
  }
  isAnchorGraphComputing.value = false
  anchorGraphError.value = undefined
}

/**
 * Rebuilds the graph the views should draw, from the level and the switches of the moment.
 *
 * @remarks
 * The original mode is synchronous, a map of the loaded anchors. A generated mode only runs while the overlay is on:
 * an export requests its own graph from {@link generateAnchorGraph} when the mode is not original, so an overlay that
 * is hidden does not spend seconds on a graph nobody looks at. The request counter makes a late worker answer harmless
 * after a newer edit or a mode switch.
 */
async function rebuildAnchorGraph(): Promise<void> {
  const map = levelStore.map.value
  const mode = anchorMode.value
  const visible = isAnchorsVisible.value
  const request = ++requestCounter

  anchorGraphError.value = undefined

  if (map === undefined) {
    anchorGraphState.value = undefined
    isAnchorGraphComputing.value = false

    return
  }

  if (mode === 'original') {
    writeOriginalGraph(map)

    return
  }

  if (!visible) {
    anchorGraphState.value = undefined
    isAnchorGraphComputing.value = false

    return
  }

  const current = anchorGraphState.value

  // While a newer graph of the same level and mode is being made, the previous one can stay on the screen. A graph of
  // another level or mode would be a lie, so it goes before the new one arrives.
  if (current?.map !== map || current?.mode !== mode) {
    anchorGraphState.value = undefined
  }

  isAnchorGraphComputing.value = true

  try {
    const graph = await anchorGraphOf(map.visiblePolygons, mode)

    if (request !== requestCounter) {
      return
    }

    if (levelStore.map.value !== map || anchorMode.value !== mode || !isAnchorsVisible.value) {
      return
    }

    anchorGraphState.value = {
      map,
      mode,
      anchors: graph.anchors,
      cellAnchors: graph.cellAnchors,
      request,
    }
  } catch (error) {
    if (request === requestCounter) {
      anchorGraphState.value = undefined

      if (error instanceof Error) {
        anchorGraphError.value = error.message
      } else {
        anchorGraphError.value = t('tools.anchorNotGenerated')
      }
    }
  } finally {
    if (request === requestCounter) {
      isAnchorGraphComputing.value = false
    }
  }
}

/**
 * Asks for a rebuild after the changes of the level settle.
 */
function scheduleAnchorGraph(): void {
  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
  }

  rebuildTimer = setTimeout(() => {
    rebuildTimer = undefined
    void rebuildAnchorGraph()
  }, ANCHOR_REBUILD_DELAY)
}

/**
 * Starts the watches that keep the overlay graph in step with the level and the switches.
 *
 * @remarks
 * The store is a module like the other switches of the editor: the widget only reads it. The group list is watched
 * because a hidden group changes `visiblePolygons` without a bump of `levelRevision`.
 */
export function startAnchors(): void {
  watch(
    [
      (): ArxMap | undefined => {
        return levelStore.map.value
      },
      levelRevision,
      activeFaceGroups,
      anchorMode,
      isAnchorsVisible,
    ],
    scheduleAnchorGraph,
    { immediate: true },
  )
}
