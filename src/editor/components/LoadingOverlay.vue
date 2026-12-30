<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { levelStore } from '../modules/level/edit/levelStore.ts'
import { entityModelsLoad } from '../modules/level/entities/entityModelsLoad.ts'
import { t } from '../modules/i18n/i18n.ts'
import { LOAD_STEPS } from '../modules/level/loadProgress.ts'

/**
 * The wait of a level load, over the whole editor.
 *
 * @remarks
 * A level of the game takes a while (the textures of the data directory are read one by one, and the palette is baked
 * with the profile of the author), and the editor is not usable until it arrives: the cover takes the clicks away from
 * the surface behind it and dims it, and the words sit **on** the cover, in white, where the eye finds them. It is a
 * `Teleport` to the body because the header is positioned with a transform, which would keep a fixed overlay under the
 * dock.
 *
 * The words under the title are the step the load is on and its percentage, and a thin bar fills with it (2026-11-27,
 * the owner: the worst case is a big level, the data directory of the game and the `Realistic` profile, where the load
 * takes ten seconds and the title alone says nothing). The steps and their weights are in `loadProgress.ts`. The
 * second pass of the load, the entity models, shows how many of them are in.
 *
 * The words are placed on the **walkable view** (2026-11-09, the owner): the level arrives for that view, and a line in
 * the middle of the whole window sits over the numbers and the panels, where nothing is coming. The view is looked up by
 * its kind, and the words fall back to the middle of the window while the dock has no such widget.
 *
 * The cover stays up while the entity models arrive too: the level mesh is already on the screen then, but its
 * entities are not, and the static model load is a second wait the author sees (2026-12-29, the owner).
 */

const levelProgress = computed(() => {
  return levelStore.progress.value
})

const isLevelLoading = computed(() => {
  return levelStore.status.value === 'loading'
})

/**
 * The progress of the entity models while they load, after the level itself is ready.
 */
const entityProgress = computed(() => {
  if (isLevelLoading.value) {
    return undefined
  }

  return entityModelsLoad.value
})

/**
 * The title of the cover: the level comes first, the models are the second pass.
 */
const title = computed(() => {
  if (entityProgress.value === undefined) {
    return t('loading.level')
  }

  return t('loading.entityModels')
})

/**
 * The step under the title.
 */
const step = computed(() => {
  if (entityProgress.value === undefined) {
    return `${levelProgress.value.label} ${levelProgress.value.percent}%`
  }

  const { done, total } = entityProgress.value

  return t('loading.entityModelsCount', { done, total })
})

/**
 * The percentage of the bar.
 */
const percent = computed(() => {
  if (entityProgress.value === undefined) {
    return levelProgress.value.percent
  }

  const { done, total } = entityProgress.value

  if (total === 0) {
    return 100
  }

  return Math.round((done / total) * 100)
})

/**
 * Whether the load is at the step that swaps the textures of the two levels.
 *
 * @remarks
 * The paint of a new level writes its materials into the material array the mesh of the level on the screen still
 * holds, so from the paint step until the new level replaces it the old level draws with the textures of the new one
 * (TODO 242). The dim of the whole editor goes away there: the view hides the swap with a black cover of its own,
 * under its compass and camera readout, so the header and the panels stay clear.
 */
const isSwapping = computed(() => {
  return isLevelLoading.value && levelProgress.value.percent >= LOAD_STEPS.paint.percent
})

/**
 * The middle of the walkable view, in the pixels of the window.
 */
const spot = shallowRef<{ x: number; y: number } | undefined>(undefined)

/**
 * An observer of the widget, for a drag of the dock while the level loads.
 */
let observer: ResizeObserver | undefined

/**
 * Reads the middle of the walkable view.
 */
function measure(): void {
  const view = document.querySelector('[data-widget-kind="3d-view"]')
  const box = view?.getBoundingClientRect()

  if (box === undefined) {
    spot.value = undefined

    return
  }

  const halfWidth = box.width / 2
  const halfHeight = box.height / 2

  spot.value = { x: box.x + halfWidth, y: box.y + halfHeight }
}

onMounted(() => {
  measure()

  const view = document.querySelector('[data-widget-kind="3d-view"]')

  if (view !== null && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      measure()
    })
    observer.observe(view)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = undefined
})
</script>

<template>
  <Teleport to="body">
    <div class="LoadingOverlay" role="status" aria-live="polite">
      <div v-if="!isSwapping" class="cover" />
      <div class="words" :style="spot === undefined ? {} : { left: `${spot.x}px`, top: `${spot.y}px` }">
        <p class="title">{{ title }}</p>
        <p class="step">{{ step }}</p>
        <div class="bar">
          <div class="fill" :style="{ width: `${percent}%` }" />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.LoadingOverlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: grid;
  place-items: center;

  // the cover dims the level of before: the new one is built and baked in memory, and it replaces the old when it is
  // ready (2026-11-16, the owner: the old level stays, the new arrives with its light)
  .cover {
    position: absolute;
    inset: 0;
    background: $ink;
    opacity: 0.45;
  }

  // the words sit over the walkable view: the widget gives them a middle in the pixels of the window, and the words
  // fall back to the middle of the cover while the dock has no such widget
  .words {
    position: fixed;
    width: 24rem;
    max-width: 70vw;
    margin: 0;
    transform: translate(-50%, -50%);
    color: $on-veil;
    text-align: center;
    text-shadow: 0 1px 3px $ink;
  }

  .title {
    margin: 0;
    font-size: 1.5rem;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  // the step and the percentage under the title: quieter than it, and the digits keep their place as the number grows
  .step {
    margin: 6px 0 0;
    color: rgba($on-veil, 0.8);
    font-size: 0.95rem;
    font-variant-numeric: tabular-nums;
  }

  .bar {
    height: 3px;
    margin-top: 10px;
    overflow: hidden;
    background: rgba($on-veil, 0.25);
    border-radius: 2px;

    .fill {
      height: 100%;
      background: $on-veil;
      transition: width 120ms linear;
    }
  }
}
</style>
