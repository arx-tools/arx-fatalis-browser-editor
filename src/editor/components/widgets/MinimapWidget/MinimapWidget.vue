<script setup lang="ts">
import { Power } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import ToggleButton from '../../ToggleButton.vue'
import { cameraStore } from '../camera/cameraStore.ts'
import { levelRevision } from '../../../modules/level/edit/editing.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import {
  boundsOfPolygonsOf,
  bmpSizeOf,
  minimapDrawPolygonsOf,
  minimapExportPathOf,
  minimapFilePathOf,
  minimapHasFixedOffsetOf,
  minimapMarkerOf,
  minimapMarkerRotationOf,
  readMinimapImageOf,
  readMinimapOffsetOf,
  type MinimapBounds,
  type MinimapOffset,
  type MinimapSize,
  type MinimapSource,
} from '../../../modules/level/minimap/minimap.ts'
import { cachedGeneratedMinimapOf } from '../../../modules/level/minimap/minimapCache.ts'
import type { GeneratedMinimap } from '../../../modules/level/minimap/minimapGenerate.ts'
import { minimapEnabled, minimapSource } from '../../../modules/level/minimap/minimapSettings.ts'
import { guardPolygonsOf } from '../../../modules/level/mapGuards.ts'
import { dataDirKind, dataDirSettled, dataDirState } from '../../../modules/level/source/dataDir.ts'
import { levelZipData } from '../../../modules/level/source/levelZip.ts'
import { currentMapId, isBlankMapOf } from '../../../modules/level/source/maps.ts'

/**
 * The smallest source a minimap can be: the scale of the marker and the framing of the map.
 */
const MAX_ZOOM = 20

/**
 * How much one pixel of the wheel turns the zoom, the same step the fixed views use.
 */
const WHEEL_STEP = 0.0015

/**
 * The map the widget shows and the zoom of the view.
 */
const host = ref<HTMLDivElement | null>(null)
const viewport = ref<HTMLDivElement | null>(null)
const viewportWidth = ref(0)
const viewportHeight = ref(0)
const imageSrc = ref<string | undefined>(undefined)
const imageSize = shallowRef<MinimapSize | undefined>(undefined)
const bounds = shallowRef<MinimapBounds | undefined>(undefined)
const offset = shallowRef<MinimapOffset>({ x: 0, y: 0 })
const loading = ref(false)
const failure = ref('')

/**
 * The view: `1` fits the whole map, and the wheel walks in from there.
 */
const zoom = ref(1)
const pan = ref({ x: 0, y: 0 })

/**
 * The state the component reads.
 */
const source = computed<MinimapSource>(() => {
  return minimapSource.value
})

const enabled = computed<boolean>(() => {
  return minimapEnabled.value
})

const currentMap = computed(() => {
  return levelStore.map.value
})

const currentLevel = computed<number>(() => {
  return currentMap.value?.dlf.header.levelIdx ?? 0
})

const imagePath = computed<string | undefined>(() => {
  if (currentMap.value === undefined) {
    return undefined
  }

  return minimapFilePathOf(currentLevel.value, source.value)
})

const gamePath = computed<string>(() => {
  return minimapFilePathOf(currentLevel.value, 'game')
})

const levelPath = computed<string>(() => {
  return minimapFilePathOf(currentLevel.value, 'level')
})

const exportPath = computed<string>(() => {
  return minimapExportPathOf(currentLevel.value)
})

const gameSourceTooltip = computed<string>(() => {
  return `The map the game loads for this level: ${gamePath.value}`
})

const levelSourceTooltip = computed<string>(() => {
  return `The map beside the level's own files: ${levelPath.value}`
})

const generatedSourceTooltip = computed<string>(() => {
  return `The map generated from the current mesh; the export writes it to ${exportPath.value}`
})

const powerTooltip = computed<string>(() => {
  if (enabled.value) {
    return `The minimap is on. Switch it off: the export writes a black ${exportPath.value}. Affects the export.`
  }

  return `The minimap is off. Switch it on: the export writes the selected map to ${exportPath.value}. Affects the export.`
})

/**
 * The label of the zoom in the corner of the view.
 */
const zoomLabel = computed<string>(() => {
  return `${zoom.value.toFixed(1)}×`
})

/**
 * The framing of the map: the fit of the bitmap at zoom 1, the zoom, and the pan of a zoomed view.
 */
const view = computed(() => {
  const size = imageSize.value
  const width = viewportWidth.value
  const height = viewportHeight.value

  if (size === undefined || width <= 0 || height <= 0) {
    return { left: 0, top: 0, scale: 1 }
  }

  const fit = Math.min(width / size.width, height / size.height)
  const scale = fit * zoom.value
  const imageWidth = size.width * scale
  const imageHeight = size.height * scale
  const centeredLeft = (width - imageWidth) / 2
  const centeredTop = (height - imageHeight) / 2

  return {
    left: centeredLeft + pan.value.x,
    top: centeredTop + pan.value.y,
    scale,
  }
})

const imageStyle = computed<Record<string, string>>(() => {
  const size = imageSize.value

  if (size === undefined) {
    return { width: '0px', height: '0px', transform: 'none' }
  }

  return {
    width: `${size.width}px`,
    height: `${size.height}px`,
    transform: `translate(${view.value.left}px, ${view.value.top}px) scale(${view.value.scale})`,
  }
})

/**
 * Where the walkable camera stands on the map.
 *
 * @remarks
 * The camera pose is the 3D view's; before a view reports one, the spawn of the level stands in for it, the same way
 * the fixed views read the marker. The arrow turns with the yaw of the camera.
 */
const marker = computed(() => {
  const map = currentMap.value
  const size = imageSize.value
  const box = bounds.value

  if (map === undefined || size === undefined || box === undefined || imageSrc.value === undefined) {
    return { visible: false, x: 0, y: 0, degrees: 0 }
  }

  const pose = cameraStore.pose.value
  const position = pose?.position ?? map.player.position
  const yaw = pose?.angle.yaw ?? map.player.orientation.b
  const pixel = minimapMarkerOf(position, box, offset.value)
  const x = Math.min(Math.max(pixel.x, 0), size.width)
  const y = Math.min(Math.max(pixel.y, 0), size.height)
  const framing = view.value
  const screenX = x * framing.scale
  const screenY = y * framing.scale

  return {
    visible: true,
    x: framing.left + screenX,
    y: framing.top + screenY,
    degrees: minimapMarkerRotationOf(yaw),
  }
})

const markerStyle = computed<Record<string, string>>(() => {
  return {
    left: `${marker.value.x}px`,
    top: `${marker.value.y}px`,
    transform: `translate(-50%, -50%) rotate(${marker.value.degrees}deg)`,
  }
})

/**
 * The bytes of the bitmap, and the URL of the image the browser draws from them.
 */
let imageUrl: string | undefined
let loadToken = 0
let resizeObserver: ResizeObserver | undefined
let stopWatching: (() => void) | undefined
let stopWatchingRevision: (() => void) | undefined
let revisionTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Drops the image of the previous source.
 */
function releaseImage(): void {
  if (imageUrl !== undefined) {
    URL.revokeObjectURL(imageUrl)
    imageUrl = undefined
  }

  imageSrc.value = undefined
  imageSize.value = undefined
}

/**
 * Resets the view to the whole map.
 */
function resetView(): void {
  zoom.value = 1
  pan.value = { x: 0, y: 0 }
}

/**
 * Reads the selected map and the bounds and offset the marker needs.
 *
 * @remarks
 * The image comes from the level's assets, its zip, or the game's data directory; a generated map comes from the
 * current mesh. When the selected file is missing the viewer switches to the generated map, so a custom level without
 * a bitmap still shows its layout. The marker needs the bounds of the current level, the way the game computes it from
 * the active background, even when the map belongs to another level; a generated map uses its own bounds, and its
 * natural offset, because the export writes the corrected offsets beside it. A failed read leaves the viewer empty, not
 * the editor broken.
 */
async function load(): Promise<void> {
  const token = loadToken + 1

  loadToken = token
  releaseImage()
  resetView()
  loading.value = true
  failure.value = ''
  bounds.value = undefined
  offset.value = { x: 0, y: 0 }

  const map = levelStore.map.value

  if (map === undefined) {
    loading.value = false
    return
  }

  const level = map.dlf.header.levelIdx
  const zipData = levelZipData.value
  const chosen = source.value

  try {
    let bytes: ArrayBuffer | undefined
    let generated: GeneratedMinimap | undefined
    let generatedShown = false

    if (chosen === 'generated') {
      const allPolygons = map.visiblePolygons
      const drawPolygons = minimapDrawPolygonsOf(allPolygons, (textureContainerId) => {
        return map.textureNameOf(textureContainerId)
      })
      // a blank map starts near the middle of the world, and the export centers it in the game's map with two guard
      // quads: the same corners set the bounds of the generated map already while editing, so the plane is not in the
      // top left corner of the 160 meter grid (2026-12-24, the owner)
      let boundsPolygons = allPolygons

      if (isBlankMapOf(currentMapId.value)) {
        boundsPolygons = [...allPolygons, ...guardPolygonsOf(0)]
      }

      generated = cachedGeneratedMinimapOf(drawPolygons, { bounds: boundsOfPolygonsOf(boundsPolygons) })

      if (generated !== undefined) {
        bytes = generated.bytes
        generatedShown = true
      }
    } else {
      bytes = await readMinimapImageOf(level, chosen, map, zipData)

      if (bytes === undefined && dataDirSettled.value && map.visiblePolygons.length > 0) {
        minimapSource.value = 'generated'
        return
      }
    }

    if (token !== loadToken) {
      return
    }

    if (bytes === undefined) {
      bounds.value = boundsOfPolygonsOf(map.polygons)

      if (chosen === 'generated') {
        failure.value = 'The level has no mesh to generate a minimap from.'
      } else {
        failure.value = 'No minimap image for this level.'
      }

      return
    }

    const size = bmpSizeOf(bytes)

    if (size === undefined) {
      failure.value = 'The minimap file is not a bitmap.'
      return
    }

    let nextOffset: MinimapOffset

    if (generatedShown && !minimapHasFixedOffsetOf(level)) {
      nextOffset = { x: 0, y: 0 }
    } else {
      nextOffset = await readMinimapOffsetOf(level, map, zipData)
    }

    if (token !== loadToken) {
      return
    }

    let nextBounds = boundsOfPolygonsOf(map.polygons)

    if (generatedShown && generated !== undefined) {
      nextBounds = generated.bounds
    }

    bounds.value = nextBounds
    offset.value = nextOffset
    imageSize.value = size
    imageUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/bmp' }))
    imageSrc.value = imageUrl
  } catch {
    if (token === loadToken) {
      failure.value = 'The minimap could not be read.'
    }
  } finally {
    if (token === loadToken) {
      loading.value = false
    }
  }
}

/**
 * Reads the size of an image the browser decoded, when the header did not give one.
 *
 * @param event The load of the image element.
 */
function onImageLoad(event: Event): void {
  if (imageSize.value !== undefined) {
    return
  }

  const image = event.currentTarget

  if (image instanceof HTMLImageElement && image.naturalWidth > 0) {
    imageSize.value = { width: image.naturalWidth, height: image.naturalHeight }
  }
}

/**
 * Shows the failure of a bitmap the browser cannot decode.
 */
function onImageError(): void {
  if (imageSrc.value === undefined) {
    return
  }

  releaseImage()
  failure.value = 'The minimap image cannot be read.'
  loading.value = false
}

/**
 * Chooses the map source of the widget.
 *
 * @param next The source to show.
 */
function chooseSource(next: MinimapSource): void {
  minimapSource.value = next
}

/**
 * Switches the minimap on or off for the map.
 *
 * @param next Whether the minimap is on.
 */
function setEnabled(next: boolean): void {
  minimapEnabled.value = next
}

/**
 * Zooms the view with the wheel.
 *
 * @param event The wheel event of the pointer.
 */
function onWheel(event: WheelEvent): void {
  event.preventDefault()

  const next = zoom.value * Math.exp(-event.deltaY * WHEEL_STEP)

  zoom.value = Math.min(Math.max(next, 1), MAX_ZOOM)

  if (zoom.value <= 1) {
    pan.value = { x: 0, y: 0 }
  }
}

/**
 * The drag of a zoomed view: the map follows the pointer.
 */
const dragging = ref(false)
let dragPointer = -1
let lastPointer = { x: 0, y: 0 }

/**
 * Starts a pan of the zoomed view.
 *
 * @param event The pointer event of the view.
 */
function onPointerDown(event: PointerEvent): void {
  if (zoom.value <= 1 || event.button !== 0) {
    return
  }

  event.preventDefault()
  dragging.value = true
  dragPointer = event.pointerId
  lastPointer = { x: event.clientX, y: event.clientY }
  viewport.value?.setPointerCapture(event.pointerId)
}

/**
 * Follows the pointer of a pan.
 *
 * @param event The pointer event of the view.
 */
function onPointerMove(event: PointerEvent): void {
  if (!dragging.value || event.pointerId !== dragPointer) {
    return
  }

  pan.value = {
    x: pan.value.x + event.clientX - lastPointer.x,
    y: pan.value.y + event.clientY - lastPointer.y,
  }
  lastPointer = { x: event.clientX, y: event.clientY }
}

/**
 * Ends a pan.
 *
 * @param event The pointer event of the view.
 */
function onPointerUp(event: PointerEvent): void {
  if (!dragging.value || event.pointerId !== dragPointer) {
    return
  }

  dragging.value = false
  dragPointer = -1

  if (viewport.value?.hasPointerCapture(event.pointerId) === true) {
    viewport.value.releasePointerCapture(event.pointerId)
  }
}

/**
 * Measures the view, so the map fits the size the dock gives it.
 */
function measure(): void {
  const element = viewport.value

  if (element === null) {
    return
  }

  viewportWidth.value = element.clientWidth
  viewportHeight.value = element.clientHeight
}

onMounted(() => {
  const element = host.value

  if (element !== null) {
    resizeObserver = new ResizeObserver(measure)
    resizeObserver.observe(element)
  }

  measure()

  stopWatching = watch(
    () => {
      return [
        levelStore.map.value,
        levelZipData.value,
        minimapSource.value,
        dataDirState.value,
        dataDirKind.value,
        dataDirSettled.value,
      ] as const
    },
    () => {
      load()
    },
    { immediate: true },
  )

  stopWatchingRevision = watch(levelRevision, () => {
    if (minimapSource.value !== 'generated') {
      return
    }

    if (revisionTimer !== undefined) {
      clearTimeout(revisionTimer)
    }

    revisionTimer = setTimeout(() => {
      revisionTimer = undefined
      load()
    }, 300)
  })
})

onBeforeUnmount(() => {
  loadToken = loadToken + 1
  releaseImage()

  if (revisionTimer !== undefined) {
    clearTimeout(revisionTimer)
    revisionTimer = undefined
  }

  stopWatching?.()
  stopWatching = undefined
  stopWatchingRevision?.()
  stopWatchingRevision = undefined
  resizeObserver?.disconnect()
  resizeObserver = undefined
})
</script>

<template>
  <div
    ref="host"
    class="MinimapWidget"
    :data-minimap-source="source"
    :data-minimap-path="imagePath ?? ''"
    :data-minimap-enabled="enabled ? 'true' : 'false'"
  >
    <div
      ref="viewport"
      class="viewport"
      :class="{ 'is-zoomed': zoom > 1, 'is-dragging': dragging }"
      @wheel="onWheel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <img
        v-if="imageSrc !== undefined"
        class="minimap-image"
        :src="imageSrc"
        alt="Minimap"
        draggable="false"
        :style="imageStyle"
        @load="onImageLoad"
        @error="onImageError"
      />
      <svg v-if="marker.visible" class="camera-mark" viewBox="0 0 11 16" :style="markerStyle" aria-hidden="true">
        <polygon points="5.5,1 10,15 1,15" />
      </svg>
      <div v-if="loading && imageSrc === undefined" class="empty">Loading minimap...</div>
      <div v-else-if="failure !== '' && imageSrc === undefined" class="empty">{{ failure }}</div>
    </div>

    <div class="sources" role="group" aria-label="Minimap source">
      <button
        type="button"
        class="source"
        :class="{ 'is-active': source === 'game' }"
        :aria-pressed="source === 'game'"
        v-tooltip="gameSourceTooltip"
        @click="chooseSource('game')"
      >
        Game map
      </button>
      <button
        type="button"
        class="source"
        :class="{ 'is-active': source === 'level' }"
        :aria-pressed="source === 'level'"
        v-tooltip="levelSourceTooltip"
        @click="chooseSource('level')"
      >
        Level map
      </button>
      <button
        type="button"
        class="source"
        :class="{ 'is-active': source === 'generated' }"
        :aria-pressed="source === 'generated'"
        v-tooltip="generatedSourceTooltip"
        @click="chooseSource('generated')"
      >
        Generated map
      </button>
    </div>

    <div class="tools">
      <span v-if="!enabled" class="off-chip">Minimap off</span>
      <span class="zoom">{{ zoomLabel }}</span>
      <ToggleButton :pressed="enabled" label="Minimap" :tooltip="powerTooltip" @update:pressed="setEnabled">
        <Power :size="14" aria-hidden="true" />
      </ToggleButton>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.MinimapWidget {
  position: relative;
  height: 100%;
  overflow: hidden;
  background: $surface-widget;

  .viewport {
    position: absolute;
    inset: 0;
    overflow: hidden;
    touch-action: none;

    &.is-zoomed {
      cursor: grab;
    }

    &.is-dragging {
      cursor: grabbing;
    }
  }

  // The raw stock maps are negative colored, because the engine blends them with inverse source color. The widget
  // shows the map the way the game draws it: the untouched bytes stay in the image, and the browser inverts the
  // pixels on the screen.
  .minimap-image {
    position: absolute;
    top: 0;
    left: 0;
    max-width: none;
    transform-origin: 0 0;
    pointer-events: none;
    user-select: none;
    filter: invert(1);
  }

  // The camera marker of the fixed views: the red arrowhead of the game, in a constant screen size.
  .camera-mark {
    position: absolute;
    // above the controls: a marker that stands under the source selector would read as a missing marker
    z-index: 3;
    width: 11px;
    height: 16px;
    overflow: visible;
    pointer-events: none;

    polygon {
      fill: $marker;
      stroke: $ink;
      stroke-width: 1;
      stroke-linejoin: round;
    }
  }

  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 12px;
    font-size: 12px;
    line-height: 1.4;
    text-align: center;
    color: $text-muted;
  }

  // The source selector, on the left, and the zoom and power on the right, over the map.
  .sources,
  .tools {
    position: absolute;
    top: 6px;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .sources {
    left: 6px;
    gap: 2px;
    padding: 2px;
    background: rgba($surface-app, 0.72);
    border-radius: 3px;
  }

  .tools {
    right: 6px;
  }

  .source {
    padding: 2px 6px;
    border: 0;
    border-radius: 2px;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.4;
    color: $text-muted;
    background: transparent;
    cursor: pointer;

    &:hover {
      color: $text;
    }

    &:focus-visible {
      outline: 1px solid $interactive;
    }

    &.is-active {
      color: $text-strong;
      background: $surface-raised;
    }
  }

  .zoom,
  .off-chip {
    padding: 2px 6px;
    font-family: monospace;
    font-size: 11px;
    line-height: 1.4;
    color: $text;
    background: rgba($surface-app, 0.72);
    border-radius: 3px;
    pointer-events: none;
  }

  .off-chip {
    color: $text-strong;
  }
}
</style>
