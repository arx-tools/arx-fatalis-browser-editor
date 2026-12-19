<script setup lang="ts">
import { nextTick, onMounted, ref, useTemplateRef } from 'vue'
import type { TextureEntry } from '../../../modules/textures/textureEntry.ts'
import TexturePicker from './TexturePicker.vue'

/**
 * The popup of the picker of a texture of the source: the scrim, the box and the picker.
 *
 * @remarks
 * The list floats over the editor, and the scrim behind it closes it on a click outside of it. The box opens under the
 * thumbnail; a thumbnail near the bottom of the window leaves no room there, and the panel moves above the thumbnail or
 * against the bottom of the window (2026-12-12, the owner).
 */
const props = defineProps<{
  /**
   * The name the face line writes now.
   */
  readonly currentName: string
  /**
   * The source the face line writes now.
   */
  readonly currentSource: 'arx' | 'custom' | 'off'
  /**
   * The left side of the popup, on the screen.
   */
  readonly left: number
  /**
   * The opening top side of the popup, on the screen.
   */
  readonly top: number
}>()

const emit = defineEmits<{
  pick: [entry: TextureEntry]
  close: []
}>()

/**
 * The panel of the picker, so its height can put it back on the screen.
 */
const panel = useTemplateRef<HTMLDivElement>('panel')

/**
 * The top side of the panel after its height put it back on the screen.
 */
const visibleTop = ref(props.top)

/**
 * Moves the panel so its whole box stands on the screen.
 */
async function positionPanel(): Promise<void> {
  await nextTick()

  const element = panel.value

  if (element === null) {
    return
  }

  const { height } = element.getBoundingClientRect()
  let top = Math.max(8, window.innerHeight - height - 8)

  if (props.top + height <= window.innerHeight - 8) {
    top = props.top
  }

  visibleTop.value = top
}

onMounted(() => {
  positionPanel().catch(() => {
    // the panel is not on the screen: there is nothing to put back
  })
})
</script>

<template>
  <Teleport to="body">
    <div class="rooms-texture-picker-scrim" @mousedown.self="emit('close')" />
    <div ref="panel" class="rooms-texture-picker" :style="{ top: `${visibleTop}px`, left: `${left}px` }">
      <TexturePicker
        :current-name="currentName"
        :current-source="currentSource"
        @pick="emit('pick', $event)"
        @close="emit('close')"
      />
    </div>
  </Teleport>
</template>

<style scoped lang="scss">
// the popup of the picker: the list floats over the editor, and the scrim behind it closes it on a click outside of it
.rooms-texture-picker-scrim {
  position: fixed;
  inset: 0;
  z-index: 40;
}

.rooms-texture-picker {
  position: fixed;
  z-index: 41;
  width: min(560px, calc(100vw - 16px));
}
</style>
