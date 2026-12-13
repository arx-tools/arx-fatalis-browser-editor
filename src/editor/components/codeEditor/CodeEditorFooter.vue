<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Check, ChevronRight, Clipboard, Pilcrow } from 'lucide-vue-next'
import type { CodeDiagnostic } from '../../modules/editorText/diagnostics.ts'

/**
 * The line under a code editor: the count of the source, the show whitespace switch, and the list of the problems.
 *
 * @remarks
 * The `.rooms` editor and the ASL panels end with the same line, so the two hosts share it: the host gives the problems
 * and the summary, and the footer draws them. The count of the problems is a button: it opens the footer, and the list
 * of the problems follows under the count with the place and the message of each one, so a source of many errors can be
 * read and copied from one place, not from the tooltip of a word (2026-12-07, the owner).
 *
 * A source without a diagnostic shows the summary of its host (the lines and the characters of the `.rooms` draft, the
 * lines and the characters of a script). A source with a problem shows the count instead, and the footer of a source
 * that could not be built at all shows the message of the build.
 */
const props = withDefaults(
  defineProps<{
    /**
     * The problems of the source, in the order the parser found them.
     */
    readonly diagnostics?: readonly CodeDiagnostic[]
    /**
     * The line of the host when the source has no problem: the count of its lines and characters.
     */
    readonly summary?: string
    /**
     * The whole sentence of the summary, when the line it shows is too narrow for it.
     */
    readonly summaryTooltip?: string
    /**
     * The message of a build that failed without a diagnostic (a source that is no level).
     */
    readonly error?: string
    /**
     * Whether the marks of the whitespace are drawn.
     */
    readonly whitespaceVisible?: boolean
    /**
     * The tooltip and the name of the whitespace switch.
     */
    readonly whitespaceLabel?: string
    /**
     * Whether the level was built from the valid parts of a source with problems.
     */
    readonly partial?: boolean
  }>(),
  {
    diagnostics: () => {
      return []
    },
    summary: '',
    summaryTooltip: undefined,
    error: '',
    whitespaceVisible: false,
    whitespaceLabel: 'Show whitespace',
    partial: false,
  },
)

const emit = defineEmits<{
  'toggle-whitespace': []
  'go-to': [diagnostic: CodeDiagnostic]
}>()

/**
 * Whether the list of the problems is open: the footer is an accordion, closed by default.
 */
const isOpen = ref(false)

/**
 * Whether the copy of the list just happened: the button says so for a moment.
 */
const isCopied = ref(false)

/**
 * The index of the problem whose popup is open, when one is.
 */
const hoveredIndex = ref<number | undefined>(undefined)

/**
 * The place of the popup, in the coordinates of the window: the top left corner of the row it belongs to.
 */
const popupAt = ref<{ readonly left: number; readonly top: number } | undefined>(undefined)

/**
 * How long the popup waits before it closes, in milliseconds.
 *
 * @remarks
 * The pointer has to walk from the row into the popup, and the two are a few pixels apart: the wait is the time of
 * that walk. The `pointerenter` of the other side cancels it, so the popup closes only when the pointer leaves both
 * (2026-12-07, the owner: the hover of a problem, like the one of an editor).
 */
const CLOSE_DELAY_IN_MS = 200

/**
 * The wait of the close of the popup, while the pointer is away.
 */
let closeTimer: ReturnType<typeof setTimeout> | undefined

/**
 * The number of the problems.
 */
const count = computed(() => {
  return props.diagnostics.length
})

/**
 * The number of the errors, the problems the level can not be built around.
 */
const errorCount = computed(() => {
  return props.diagnostics.filter((diagnostic) => {
    return diagnostic.severity === 'error'
  }).length
})

/**
 * The number of the warnings, the problems the level is built around.
 */
const warningCount = computed(() => {
  return count.value - errorCount.value
})

/**
 * Whether the list has an error.
 */
const hasErrors = computed(() => {
  return errorCount.value > 0
})

/**
 * Whether the list has a warning.
 */
const hasWarnings = computed(() => {
  return warningCount.value > 0
})

/**
 * The count of one kind of problem, as the button says it.
 *
 * @param number The number of the problems.
 * @param noun The name of one problem, like `error`.
 *
 * @returns The count with its noun, in the plural when it is not one.
 */
function countTextOf(number: number, noun: string): string {
  if (number === 1) {
    return `1 ${noun}`
  }

  return `${number} ${noun}s`
}

/**
 * The number of the problems, as the button says it: the errors first, the warnings after them.
 */
const countLabel = computed(() => {
  let label = ''

  if (hasErrors.value) {
    label = countTextOf(errorCount.value, 'error')
  }

  if (hasWarnings.value) {
    if (label !== '') {
      label = `${label}, `
    }

    label = `${label}${countTextOf(warningCount.value, 'warning')}`
  }

  return label
})

/**
 * The problems, one line each, as the list shows them and the copy writes them.
 */
const problemLines = computed(() => {
  return props.diagnostics.map((diagnostic) => {
    return `${diagnostic.line}:${diagnostic.column}: ${diagnostic.message}`
  })
})

/**
 * The problem whose popup is open, when one is.
 */
const hoveredDiagnostic = computed(() => {
  if (hoveredIndex.value === undefined) {
    return undefined
  }

  return props.diagnostics[hoveredIndex.value]
})

/**
 * The place of the popup, as the style of its box.
 */
const popupStyle = computed(() => {
  if (popupAt.value === undefined) {
    return undefined
  }

  return { left: `${popupAt.value.left}px`, top: `${popupAt.value.top}px` }
})

/**
 * Copies the list of the problems to the clipboard.
 *
 * @remarks
 * The list is selectable as it stands, so a browser that refuses the clipboard (the permission, or a page that is not
 * secure) still lets the author copy it by hand: the button is the shortcut, not the only way.
 */
async function copyProblems(): Promise<void> {
  const text = problemLines.value.join('\n')

  try {
    await navigator.clipboard.writeText(text)
    isCopied.value = true

    setTimeout(() => {
      isCopied.value = false
    }, 1500)
  } catch {
    // the list is selectable: the author copies it by hand
  }
}

/**
 * Sends the place of a problem to the host, which puts the caret on it.
 *
 * @remarks
 * The footer does not know the field of its host (the `.rooms` widget has one, the ASL dialog two), so the host wires
 * the jump: the footer says which problem was picked, and the host calls its own editor (2026-12-07, the owner).
 *
 * @param diagnostic The problem the author clicked.
 */
function goTo(diagnostic: CodeDiagnostic): void {
  emit('go-to', diagnostic)
}

/**
 * Stops the wait of the close of the popup.
 */
function cancelClose(): void {
  if (closeTimer !== undefined) {
    clearTimeout(closeTimer)
    closeTimer = undefined
  }
}

/**
 * Puts the popup away right now.
 */
function closePopup(): void {
  cancelClose()
  hoveredIndex.value = undefined
  popupAt.value = undefined
}

/**
 * Waits a little before the popup goes away, so the pointer can cross the gap between the row and it.
 */
function scheduleClose(): void {
  cancelClose()

  closeTimer = setTimeout(() => {
    closeTimer = undefined
    hoveredIndex.value = undefined
    popupAt.value = undefined
  }, CLOSE_DELAY_IN_MS)
}

/**
 * Opens the popup of a problem over its row.
 *
 * @param index The index of the problem in the list.
 * @param event The pointer or the focus of the row.
 */
function openPopup(index: number, event: Event): void {
  const row = event.currentTarget

  if (!(row instanceof HTMLElement)) {
    return
  }

  cancelClose()

  if (hoveredIndex.value === index && popupAt.value !== undefined) {
    cancelClose()

    return
  }

  const box = row.getBoundingClientRect()

  hoveredIndex.value = index
  popupAt.value = { left: box.left, top: box.top - 6 }
}

/**
 * Jumps to the problem of the open popup, and puts the popup away.
 *
 * @remarks
 * The row jumps on a click of its own; the button of the popup is the same step with a name, the place a later round
 * can put another action beside (2026-12-07, the owner).
 */
function goToFromPopup(): void {
  const diagnostic = hoveredDiagnostic.value

  if (diagnostic === undefined) {
    return
  }

  goTo(diagnostic)
  closePopup()
}

// the list and its problems move under the popup: it has no place to stand on any more
watch(count, closePopup)
watch(isOpen, (open) => {
  if (!open) {
    closePopup()
  }
})

onBeforeUnmount(cancelClose)
</script>

<template>
  <footer class="CodeEditorFooter" :class="{ 'is-open': isOpen }">
    <div class="status">
      <button
        v-if="count > 0"
        type="button"
        class="toggle"
        :class="{ 'is-warning': hasWarnings && !hasErrors }"
        :aria-expanded="isOpen"
        @click="isOpen = !isOpen"
      >
        <ChevronRight class="chevron" :class="{ 'is-open': isOpen }" :size="11" />
        {{ countLabel }}
        <span v-if="partial" class="partial">partial</span>
      </button>
      <span v-else-if="error !== ''" class="error" v-tooltip="error">{{ error }}</span>
      <span v-else-if="summary !== ''" class="summary" :title="summaryTooltip">{{ summary }}</span>
      <!-- the actions of the host at the right edge, before the switch of the whitespace: the footer is the bar of the
      field, and a host that has an action of its own (the reset of the source of a blank level) puts it here -->
      <div class="tail">
        <slot name="actions" />
        <button
          type="button"
          class="whitespace"
          :aria-pressed="whitespaceVisible"
          :aria-label="whitespaceLabel"
          v-tooltip="whitespaceLabel"
          @click="emit('toggle-whitespace')"
        >
          <Pilcrow :size="12" />
        </button>
      </div>
    </div>
    <div v-if="isOpen && count > 0" class="problems">
      <div class="problems-head">
        <span>{{ countLabel }}</span>
        <button type="button" class="copy" aria-label="Copy the problems" @click="copyProblems">
          <Check v-if="isCopied" :size="11" />
          <Clipboard v-else :size="11" />
          <span>{{ isCopied ? 'Copied' : 'Copy' }}</span>
        </button>
      </div>
      <ol class="problem-list">
        <li
          v-for="(diagnostic, index) in diagnostics"
          :key="index"
          role="button"
          :class="{ 'is-warning': diagnostic.severity === 'warning' }"
          tabindex="0"
          @pointermove="openPopup(index, $event)"
          @pointerleave="scheduleClose"
          @focus="openPopup(index, $event)"
          @blur="scheduleClose"
          @click="goTo(diagnostic)"
          @keydown.enter.prevent="goTo(diagnostic)"
          @keydown.space.prevent="goTo(diagnostic)"
        >
          <span class="place">{{ diagnostic.line }}:{{ diagnostic.column }}</span>
          <span class="message">{{ diagnostic.message }}</span>
        </li>
      </ol>
    </div>
  </footer>
  <!-- the popup of a problem: it stands over the list, and the pointer can walk from the row into it, so its text is
  selectable and a later action has a place (2026-12-07, the owner) -->
  <Teleport to="body">
    <div
      v-if="hoveredDiagnostic !== undefined && popupStyle !== undefined"
      class="problem-popup"
      :style="popupStyle"
      @pointerenter="cancelClose"
      @pointerleave="scheduleClose"
    >
      <div class="problem-popup-place">{{ hoveredDiagnostic?.line }}:{{ hoveredDiagnostic?.column }}</div>
      <p class="problem-popup-message">{{ hoveredDiagnostic?.message }}</p>
      <div class="problem-popup-actions">
        <button type="button" class="problem-popup-go" @click="goToFromPopup">Go to problem</button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped lang="scss">
@use '../../palette' as *;

// the line of the status is one row, and the list of the problems opens under it: the footer grows, and the field above
// it gives up the room, the way an accordion of an editor does
.CodeEditorFooter {
  display: flex;
  flex: none;
  flex-direction: column;
  padding: 4px 10px;
  color: $text-muted;
  font-size: 10px;
  border-top: 1px solid $border-dark;
}

.status {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.summary,
.error {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.error {
  color: $diagnostic-error;
}

.toggle {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  padding: 0;
  color: $diagnostic-error;
  font: inherit;
  background: transparent;
  border: 0;
  cursor: pointer;

  // a source with warnings alone is not an error: the count is orange, the way the underlines of the words are
  &.is-warning {
    color: $diagnostic-warning;
  }
}

.partial {
  padding-left: 4px;
  color: $text-subtle;
  font-size: 9px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.chevron {
  transition: transform 120ms ease;
}

.chevron.is-open {
  transform: rotate(90deg);
}

.tail {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.whitespace {
  flex: none;
  padding: 0;
  color: $text-muted;
  background: transparent;
  border: 0;
  cursor: pointer;

  &:hover {
    color: $text;
  }

  &[aria-pressed='true'] {
    color: $syntax-label;
  }
}

.problems {
  margin-top: 4px;
  border-top: 1px solid $border-dark;
}

.problems-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 4px;
}

.copy {
  display: flex;
  flex: none;
  align-items: center;
  gap: 3px;
  padding: 0;
  color: $text-muted;
  font: inherit;
  background: transparent;
  border: 0;
  cursor: pointer;

  &:hover {
    color: $text;
  }
}

// the list is the place the author copies the errors from: it keeps the message whole, and it scrolls in the footer
.problem-list {
  max-height: 120px;
  margin: 4px 0 0;
  padding: 0;
  overflow: auto;
  list-style: none;
  user-select: text;
  scrollbar-width: thin;

  li {
    display: flex;
    gap: 6px;
    padding: 2px 4px;
    line-height: 1.35;
    border-radius: 2px;
    cursor: pointer;

    // the zebra of the list: the rows alternate, so the eye follows a line across the two columns of the message
    &:nth-child(even) {
      background: rgba($text, 0.04);
    }

    &:hover,
    &:focus-visible {
      background: rgba($accent, 0.16);
      outline: none;
    }
  }
}

.place {
  flex: none;
  color: $diagnostic-error;
  font-variant-numeric: tabular-nums;
}

// the place of a warning keeps the orange of the underline of its word
.problem-list li.is-warning .place {
  color: $diagnostic-warning;
}

.message {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

// the popup of a problem: it stands above the row, in the place of the window, and the pointer can walk from the row
// into it without closing it: the text stays selectable, and the actions of a later round have a place (2026-12-07)
.problem-popup {
  position: fixed;
  z-index: 10000;
  width: max-content;
  max-width: 380px;
  padding: 7px 9px;
  color: $text;
  font-size: 11px;
  line-height: 1.4;
  background: $surface-float;
  border: 1px solid $border-dark;
  border-radius: 3px;
  box-shadow: 0 4px 12px rgba($ink, 0.4);
  transform: translateY(-100%);
  user-select: text;
}

.problem-popup-place {
  color: $text-subtle;
  font-variant-numeric: tabular-nums;
}

.problem-popup-message {
  margin: 2px 0 0;
  white-space: normal;
  word-break: break-word;
}

.problem-popup-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 6px;
}

.problem-popup-go {
  padding: 2px 6px;
  color: $syntax-command;
  font: inherit;
  background: transparent;
  border: 1px solid rgba($syntax-command, 0.4);
  border-radius: 2px;
  cursor: pointer;

  &:hover {
    background: rgba($syntax-command, 0.12);
  }
}
</style>
