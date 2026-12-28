import { forgetAnchorModeOf } from '../../../anchors/anchorMode.ts'
import { dropStoredGroupsOf } from '../../../groups/groupStorage.ts'
import { rememberMapHistory } from '../../../history/mapHistory.ts'
import { forgetPendingMapHistoryOf } from '../../../history/mapHistoryPersistence.ts'
import { dropStoredHistory } from '../../../history/mapHistoryStorage.ts'
import { dropStoredRoomNamesOf } from '../../../rooms/roomNamesStorage.ts'
import { dropRoomsDraftOfMap } from '../../../roomsDsl/roomsDraft.ts'
import { forgetMinimapChoiceOf } from '../../minimap/minimapSettings.ts'
import { dropMapPosesOf } from './mapPoses.ts'
import { forgetPendingPoseOfMap } from './poseTracking.ts'

/**
 * Removes every stored record of a map from the browser.
 *
 * @remarks
 * The history, the pose and the per map settings belong to the value of the map, and a removed map must not leave
 * any of them behind: the next custom map has a new number, so its value can not belong to another map again. The
 * waiting writes of the history and the pose are dropped before the stored values, so a debounced write can not put
 * the deleted map back.
 *
 * The records keyed by the fingerprint of a level (the folds of the source, the edited scripts) are shared by every
 * map that opens the same file: they stay, because another map may still open it.
 *
 * @param id The value of the map, like `custom:0`.
 */
export function forgetMapStorageOf(id: string): void {
  rememberMapHistory(id, { records: [], position: 0 })
  forgetPendingMapHistoryOf(id)
  dropStoredHistory(id)
  dropMapPosesOf(id)
  forgetPendingPoseOfMap(id)
  dropStoredRoomNamesOf(id)
  dropStoredGroupsOf(id)
  dropRoomsDraftOfMap(id)
  forgetMinimapChoiceOf(id)
  forgetAnchorModeOf(id)
}
