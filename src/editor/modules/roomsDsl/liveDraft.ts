import { watch } from 'vue'
import { levelStore } from '../level/edit/levelStore.ts'
import { applyRoomsDraftOfLevel, levelOpened } from '../level/source/maps.ts'
import { hasRoomsSourceApplier } from './sourceHistory.ts'

/**
 * Builds the level of the `.rooms` draft the author left, when a level opens.
 *
 * @remarks
 * The source of a level is its `.rooms` text, and the editor keeps the text of the author as a draft of the level (the
 * `roomsDraft:<fingerprint>` key). The rooms editor of the dock builds it while it is on the screen, but a layout without
 * that widget (the entities, a level of a preset) opened the level of the files: a reload kept the text and lost the
 * level, and only a layout with the rooms editor brought it back (2026-12-09, the owner). This reads the draft once the
 * level is open, whichever widgets the layout has.
 *
 * A rooms editor on the screen builds the draft itself, before the history of the level comes back: this watcher leaves
 * that case alone, so the same additive source is not built twice (2026-12-19, the owner: a source of a level of the
 * files after a map switch).
 *
 * The level has the steps of its history replayed by the time the level is opened (the store publishes a map before it
 * replays), so the draft is the last word on the faces, the way it is in the rooms editor. The watcher follows
 * `levelOpened` alone: a watcher on the map would run twice (once when the map lands and once when its history is back),
 * and the two additive builds could put the source rooms in the level twice.
 */
export function startRoomsDraft(): void {
  watch(
    levelOpened,
    (): void => {
      if (levelStore.map.value === undefined) {
        return
      }

      if (hasRoomsSourceApplier()) {
        return
      }

      void applyRoomsDraftOfLevel()
    },
    { immediate: true },
  )
}
