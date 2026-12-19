<script setup lang="ts">
import { Check, Copy, Share2 } from 'lucide-vue-next'
import { computed, onBeforeUnmount, ref } from 'vue'
import { shareLinkOf, shareParametersOf, type ShareParameter } from '../modules/share/shareLink.ts'
import Button from './Button.vue'
import Modal from './Modal.vue'

/**
 * How long the copy button says that the link is in the clipboard, in milliseconds.
 */
const COPIED_LINGER_MS = 2000

const isOpen = ref(false)
const copied = ref(false)
const href = ref('')
const parameters = ref<ShareParameter[]>([])
const selected = ref<ReadonlySet<string>>(new Set())
const linkInput = ref<HTMLInputElement>()
let copiedTimer: ReturnType<typeof setTimeout> | undefined

const link = computed(() => {
  if (href.value !== '') {
    return shareLinkOf(href.value, selected.value)
  }

  return shareLinkOf(globalThis.location.href, selected.value)
})

function open(): void {
  const current = globalThis.location.href
  const currentParameters = shareParametersOf(current)

  href.value = current
  parameters.value = currentParameters
  selected.value = new Set(
    currentParameters
      .filter((parameter) => {
        return parameter.selected
      })
      .map((parameter) => {
        return parameter.key
      }),
  )
  copied.value = false
  isOpen.value = true
}

function close(): void {
  isOpen.value = false
}

/**
 * Turns one parameter of the link on or off.
 *
 * @param key The parameter the checkbox names.
 */
function toggleParameter(key: string): void {
  const next = new Set(selected.value)

  if (next.has(key)) {
    next.delete(key)
  } else {
    next.add(key)
  }

  selected.value = next
  copied.value = false
}

/**
 * Puts the built link into the clipboard, and says that it is there.
 */
async function copyLink(): Promise<void> {
  if (copiedTimer !== undefined) {
    clearTimeout(copiedTimer)
  }

  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = true
  } catch {
    const input = linkInput.value

    if (input === undefined) {
      return
    }

    input.select()
    copied.value = document.execCommand('copy')
  }

  copiedTimer = setTimeout(() => {
    copied.value = false
  }, COPIED_LINGER_MS)
}

onBeforeUnmount(() => {
  if (copiedTimer !== undefined) {
    clearTimeout(copiedTimer)
  }
})
</script>

<template>
  <div class="ShareLink">
    <button
      class="open"
      type="button"
      aria-label="Share the link"
      v-tooltip="'Build a link with the chosen parameters'"
      @click="open"
    >
      <Share2 :size="14" />
      <span class="label">Share</span>
    </button>

    <Modal v-if="isOpen" title="Share the link" wide trap-focus @close="close">
      <p class="intro">Choose the parameters the link carries.</p>

      <div v-if="parameters.length === 0" class="empty">The link has no parameter to choose.</div>
      <div v-else class="parameters">
        <label v-for="parameter in parameters" :key="parameter.key" class="parameter">
          <input
            type="checkbox"
            :checked="selected.has(parameter.key)"
            :aria-label="`Include ${parameter.label}`"
            @change="toggleParameter(parameter.key)"
          />
          <span class="text">
            <span class="line">
              <code class="key">{{ parameter.key }}</code>
              <span class="value">{{ parameter.value }}</span>
            </span>
            <span class="description">{{ parameter.description }}</span>
          </span>
        </label>
      </div>

      <div class="field">
        <label for="share-link">Link</label>
        <div class="link-row">
          <input id="share-link" ref="linkInput" class="value" type="text" readonly :value="link" />
          <Button class="copy" :label="copied ? 'Copied' : 'Copy'" :tone="copied ? 'ok' : 'plain'" @click="copyLink">
            <Check v-if="copied" :size="14" />
            <Copy v-else :size="14" />
          </Button>
        </div>
      </div>
    </Modal>
  </div>
</template>

<style scoped lang="scss">
@use '../palette' as *;

// The button of the header and its dialog: the open button takes the frame of the other tools of the header, and the
// dialog lists the current parameters of the link with a checkbox for every one.
.ShareLink {
  display: inline-flex;
  align-items: center;

  .open {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 8px;
    color: $text-icon;
    font: inherit;
    background: transparent;
    border: 1px solid $border;
    border-radius: 4px;
    cursor: pointer;

    &:hover {
      background: $surface-panel;
    }

    .label {
      white-space: nowrap;
    }
  }
}

.intro,
.empty {
  margin: 0 0 8px;
  color: $text-muted;
  font-size: 12px;
}

.parameters {
  display: grid;
  gap: 6px;
  margin-bottom: 12px;
  max-height: 45vh;
  overflow: auto;
}

.parameter {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 4px 6px;
  border: 1px solid $border;
  border-radius: 4px;
  cursor: pointer;

  input {
    margin-top: 2px;
  }
}

.text {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.key {
  flex: none;
  color: $text-strong;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.value {
  color: $text;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.description {
  color: $text-muted;
  font-size: 11px;
}

.field {
  display: grid;
  gap: 4px;
  margin-top: 8px;
}

.link-row {
  display: flex;
  align-items: stretch;
  gap: 6px;

  .value {
    flex: 1;
    min-width: 0;
    padding: 4px 6px;
    color: $text;
    font: inherit;
    background: $surface-widget;
    border: 1px solid $border;
    border-radius: 4px;
  }

  .copy {
    width: auto;
    flex: none;
    white-space: nowrap;
  }
}
</style>
