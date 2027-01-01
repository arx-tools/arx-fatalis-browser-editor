<script setup lang="ts">
import { shallowRef, watch } from 'vue'
import { levelRevision } from '../../../modules/level/edit/editing.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { isExportGridVisible } from '../../../modules/level/edit/modelFaceView.ts'
import { portalRevision } from '../../../modules/rooms/portalSync.ts'
import WidgetHeading from '../../WidgetHeading.vue'
import { mapStatisticsRowsOfViewOf } from './mapStatistics.ts'

const props = defineProps<{
  readonly label: string
}>()

/**
 * The numbers of the loaded level.
 *
 * @remarks
 * They come from the three files of the level (the FTS holds the polygons, the anchors and the portals, the LLF
 * the lights), so the widget follows the level store: it shows `…` until the level is parsed, then the real counts.
 *
 * The counts of the faces are worked out **once**, when the mesh is built, and an edit changes them in place: the
 * revision of the level is the signal that they moved, so a delete and an undo both land on the widget.
 */
const rows = shallowRef(mapStatisticsRowsOfViewOf(levelStore.map.value, !isExportGridVisible.value))

watch(
  [
    (): number | undefined => {
      return levelStore.map.value?.statistics.faceCount
    },
    (): number => {
      return levelRevision.value
    },
    (): number => {
      return portalRevision.value
    },
    (): boolean => {
      return isExportGridVisible.value
    },
  ],
  () => {
    rows.value = mapStatisticsRowsOfViewOf(levelStore.map.value, !isExportGridVisible.value)
  },
  { immediate: true },
)
</script>

<template>
  <div class="MapStatisticsWidget">
    <WidgetHeading :label="props.label" />
    <dl>
      <template v-for="row in rows" :key="row.label">
        <dt>{{ row.label }}</dt>
        <dd>{{ row.value }}</dd>
      </template>
    </dl>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;
@use '../shared/infoRows' as *;

.MapStatisticsWidget {
  height: 100%;
  padding: 0 8px 8px;

  @include info-list;
}
</style>
