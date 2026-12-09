import { watch } from 'vue'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { levelOpened } from '../level/source/maps.ts'
import { readRoomsDraft } from './roomsDraft.ts'
import { rebuildLevelFromRooms } from './liveRooms.ts'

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
 * The level has the steps of its history replayed by then (the store publishes a map before it replays), so the draft is
 * the last word on the faces, the way it is in the rooms editor.
 */
export function startRoomsDraft(): void {
  watch(
    [
      (): ArxMap | undefined => {
        return levelStore.map.value
      },
      levelOpened,
    ],
    ([map]): void => {
      if (map === undefined) {
        return
      }

      const draft = readRoomsDraft(map.fingerprint)

      if (draft === '') {
        return
      }

      void rebuildLevelFromRooms(map, draft)
    },
    { immediate: true },
  )
}
