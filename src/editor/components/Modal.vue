<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { t } from '../modules/i18n/i18n.ts'

/**
 * A dialog over the whole editor, with a cover that keeps the clicks away from what is under it.
 *
 * @remarks
 * The editor is a dense surface of small targets, so a dialog is not a card that floats: the cover takes every click
 * (nothing behind it reacts while it is open) and dims the screen a little, so the dialog is what the eye finds. It
 * closes with the **X** of its corner, with **Escape**, or with a click on the **cover** (2026-11-06: a dialog that does
 * not wait for a critical answer gets out of the way by a click) — and a dialog that needs an answer puts its buttons in
 * the `actions` slot.
 */
const props = defineProps<{
  readonly title: string
  /**
   * Whether the dialog needs the wider box: a long path in an input has to be read whole (2026-11-10, the owner).
   */
  readonly wide?: boolean
  /**
   * Whether the dialog needs the widest box: two side by side text panels, each holding a line of eighty characters
   * (2026-12-03, the owner's script viewer).
   */
  readonly wider?: boolean
  /**
   * Whether the focus stays in the dialog while it is open, and returns to the element that opened it on close.
   */
  readonly trapFocus?: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const dialog = useTemplateRef<HTMLDivElement>('dialog')
let previousFocus: HTMLElement | undefined

/**
 * The elements of the dialog the Tab key can reach.
 *
 * @returns The focusable elements that are on the screen.
 */
function focusablesOf(): HTMLElement[] {
  const root = dialog.value

  if (root === null) {
    return []
  }

  const elements = root.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
  )

  return [...elements].filter((element) => {
    return !element.hasAttribute('disabled') && element.getClientRects().length > 0
  })
}

/**
 * Keeps the Tab key of the dialog inside it.
 *
 * @param event The key press of the window.
 */
function onTab(event: KeyboardEvent): void {
  if (event.key !== 'Tab') {
    return
  }

  const root = dialog.value

  if (root === null) {
    return
  }

  const items = focusablesOf()
  const first = items[0]
  const last = items.at(-1)

  if (first === undefined || last === undefined) {
    event.preventDefault()
    root.focus()

    return
  }

  const active = document.activeElement

  if (event.shiftKey && (active === first || !(active instanceof Node && root.contains(active)))) {
    event.preventDefault()
    last.focus()

    return
  }

  if (!event.shiftKey && (active === last || !(active instanceof Node && root.contains(active)))) {
    event.preventDefault()
    first.focus()
  }
}

/**
 * Tells whether a completion list of a code field is open.
 *
 * @remarks
 * The list is a tooltip in the body, and the Escape of the list is the opposite of the keys that open it (`Ctrl+Space`).
 * The list takes the key first: a dialog around the field closes on the next Escape only (2026-12-14, the owner).
 *
 * @returns True while a completion list is visible.
 */
function hasCompletionOfOpen(): boolean {
  const tooltip = document.querySelector('.cm-tooltip.cm-tooltip-autocomplete')

  if (tooltip === null) {
    return false
  }

  return tooltip.getClientRects().length > 0
}

/**
 * Tells whether the rename input of a name is open.
 *
 * @remarks
 * The rename popup stands in the body of the page, outside the dialog, and its input takes the Escape to cancel the
 * rename. The dialog closes on the next Escape only.
 *
 * @returns True while a rename popup is visible.
 */
function hasRenameOfOpen(): boolean {
  const popup = document.querySelector('.rename-popup')

  if (popup === null) {
    return false
  }

  return popup.getClientRects().length > 0
}

/**
 * Tells whether an inline name field of a row has the keyboard.
 *
 * @remarks
 * The group, room and layout rows rename in the row itself. Their Escape cancels the name, so the dialog around them
 * waits for the next Escape, the way it does for the popup of a rename.
 *
 * @returns True while an inline rename field has the keyboard.
 */
function hasInlineRenameOfOpen(): boolean {
  const active = document.activeElement

  return active instanceof HTMLElement && active.matches('[data-inline-rename]')
}

/**
 * Closes the dialog on Escape, when the completion list or a rename popup is not open.
 *
 * @remarks
 * The listener runs in the capture phase, before the keymap of the code mirror: the list is still on the screen when the
 * dialog reads the key, and its own Escape closes only the list. The rename input has the same key: the dialog waits
 * for the next Escape.
 *
 * @param event The key press of the window.
 */
function onKey(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || hasCompletionOfOpen() || hasRenameOfOpen() || hasInlineRenameOfOpen()) {
    return
  }

  emit('close')
}

onMounted(() => {
  globalThis.addEventListener('keydown', onKey, { capture: true })

  if (props.trapFocus) {
    if (document.activeElement instanceof HTMLElement) {
      previousFocus = document.activeElement
    } else {
      previousFocus = undefined
    }

    globalThis.addEventListener('keydown', onTab, { capture: true })
    focusablesOf()[0]?.focus()
  }
})

onBeforeUnmount(() => {
  globalThis.removeEventListener('keydown', onKey, { capture: true })

  if (props.trapFocus) {
    globalThis.removeEventListener('keydown', onTab, { capture: true })
    previousFocus?.focus()
  }
})
</script>

<template>
  <!-- the dialog goes to the body: the header of the editor is positioned with a transform, and a `fixed` child of it
       would be laid out inside the header instead of over the page (the dock would paint over the dialog) -->
  <Teleport to="body">
    <div class="Modal">
      <div class="cover" @click="emit('close')" />
      <div
        ref="dialog"
        class="dialog"
        :class="{ 'is-wide': wide === true, 'is-wider': wider === true }"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
      >
        <header class="head">
          <h2>{{ title }}</h2>
          <div v-if="$slots['title-actions']" class="title-actions">
            <slot name="title-actions" />
          </div>
          <button class="close" type="button" :aria-label="t('common.close')" @click="emit('close')">
            <X :size="14" />
          </button>
        </header>
        <div class="body">
          <slot />
        </div>
        <footer v-if="$slots.actions" class="actions">
          <slot name="actions" />
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped lang="scss">
@use '../palette' as *;

.Modal {
  position: fixed;
  z-index: 1000;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;

  // the cover is under the dialog and over everything else: a click that is not on the dialog gets nothing
  .cover {
    position: absolute;
    inset: 0;
    background: $ink;
    opacity: 0.45;
  }

  .dialog {
    position: relative;
    display: flex;
    flex-direction: column;
    width: min(520px, 90vw);

    // a dialog with a long value in it (a path): a hundred pixels wider, so the input fits the whole of it
    &.is-wide {
      width: min(620px, 90vw);
    }

    // a dialog of two text panels: the pair fits eighty characters of the monospace font on every line
    &.is-wider {
      // the lane of the diagnostics took room in the gutter: the box keeps the eighty characters of the scripts
      width: min(1272px, 96vw);
    }
    max-height: 80vh;
    color: $text;
    background: $surface-float;
    border: 1px solid $border-dark;
    border-radius: 6px;
    box-shadow: 0 8px 30px $ink;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-bottom: 1px solid $border-dark;
  }

  // the links that belong to the title: the icons of the subject of the dialog, right after the title
  .title-actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
  }

  h2 {
    margin: 0;
    font-size: 1em;
    font-weight: 600;
  }

  // the right edge is the button's own, so a dialog without title actions keeps it too (the free space goes before it)
  .close {
    display: inline-flex;
    margin-left: auto;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 22px;
    padding: 0;
    color: $text-icon;
    background: transparent;
    border: 0;
    border-radius: 4px;
    cursor: pointer;

    &:hover {
      background: $surface-panel;
    }
  }

  .body {
    overflow: auto;
    padding: 10px 12px;
    font-size: 0.92em;
    line-height: 1.45;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 8px 12px;
    border-top: 1px solid $border-dark;
  }
}
</style>
