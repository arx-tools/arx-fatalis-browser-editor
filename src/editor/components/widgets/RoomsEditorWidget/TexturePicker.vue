<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { computed, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { t } from '../../../modules/i18n/i18n.ts'
import { materialFilterLabelOf, TEXTURE_MATERIALS, type TextureMaterial } from '../../../modules/textures/material.ts'
import { ANY_TEXTURE, TEXTURE_GROUPS, type TextureFilter, type TextureGroup } from '../../../modules/textures/search.ts'
import { loadPictures, stemOf, textureCatalog } from '../../../modules/textures/textureCatalog.ts'
import type { TextureEntry } from '../../../modules/textures/textureEntry.ts'
import EmptyMessage from '../../EmptyMessage.vue'
import Pager from '../../Pager.vue'
import SearchField from '../../SearchField.vue'
import TextureThumb from '../../TextureThumb.vue'
import { pageOfTextureOf, texturePageOf } from '../TextureMapperWidget/textureMapper.ts'

const props = defineProps<{
  /**
   * The name the face line writes now, so the list marks the tile of it.
   */
  readonly currentName?: string
  /**
   * The source the face line writes now, so the mark of the current tile reads the source too.
   */
  readonly currentSource?: 'arx' | 'custom' | 'off'
}>()

const emit = defineEmits<{
  /**
   * The texture the user picked.
   */
  pick: [entry: TextureEntry]
  /**
   * The close of the popup.
   */
  close: []
}>()

/**
 * What the user typed into the search field.
 */
const query = ref('')

/**
 * The material the list is narrowed to, or `all`.
 */
const material = ref<TextureMaterial | 'all'>('all')

/**
 * The source of the list, or `all`.
 */
const group = ref<TextureGroup | 'all'>('all')

/**
 * How many textures a page of the picker holds: the five columns of the five rows of the grid, one page without a
 * scroll of its own (2026-12-12, the owner).
 */
const PICKER_PAGE_SIZE = 25

/**
 * The page of the list, counted from one: the page of the texture the face writes now, so the popup opens where the
 * current texture stands.
 */
const page = shallowRef(1)

if (props.currentName !== undefined && props.currentSource !== undefined && props.currentSource !== 'off') {
  page.value = pageOfTextureOf(
    textureCatalog.entries.value,
    ANY_TEXTURE,
    { name: props.currentName, source: props.currentSource },
    PICKER_PAGE_SIZE,
  )
}

/**
 * The filter the list is read with.
 */
const filter = computed<TextureFilter>(() => {
  return { query: query.value, material: material.value, group: group.value }
})

/**
 * What the list shows now: the filter, and the page of it.
 */
const shown = computed(() => {
  return texturePageOf(textureCatalog.entries.value, filter.value, page.value, PICKER_PAGE_SIZE)
})

/**
 * How many tiles a row of the grid holds.
 */
const COLUMNS = 5

/**
 * How many rows a page of the grid holds.
 */
const ROWS = 5

/**
 * The tile of the page the keyboard stands on.
 *
 * @remarks
 * The picker opens on the tile of the texture the face writes now, so the first arrow press moves from there. The
 * arrows pick the texture of the tile they land on, the way a click does (2026-12-12, the owner).
 */
const active = ref(0)

/**
 * The keys of the arrows, which walk the tiles of the page.
 */
const ARROW_KEYS = new Set(['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'])

/**
 * The box of the picker, so it takes the keyboard from the editor while it is open.
 */
const root = useTemplateRef<HTMLElement>('root')

/**
 * The box of the search field, so `Ctrl+F` can put the caret into its input.
 */
const searchBox = useTemplateRef<HTMLElement>('searchBox')

/**
 * Goes to a page of the row: the page starts on its first tile.
 *
 * @param targetPage The page to go to.
 */
function goPage(targetPage: number): void {
  page.value = targetPage
  active.value = 0
}

/**
 * Picks the texture of a tile of the page.
 *
 * @param index The index of the tile in the page.
 */
function pickTileOf(index: number): void {
  const { entries } = shown.value
  const place = Math.min(Math.max(0, index), Math.max(0, entries.length - 1))
  const entry = entries[place]

  active.value = place

  if (entry !== undefined) {
    emit('pick', entry)
  }
}

/**
 * Walks the tiles of the page with an arrow key: an edge of the page steps to the page on that side, on the same row
 * (the left and the right keys) or the same column (the up and the down keys).
 *
 * @param direction The arrow of the keyboard.
 */
function moveOf(direction: 'left' | 'right' | 'up' | 'down'): void {
  const { entries } = shown.value
  const index = Math.min(active.value, Math.max(0, entries.length - 1))
  const row = Math.floor(index / COLUMNS)
  const column = index % COLUMNS
  const firstOfRow = row * COLUMNS
  const lastRowFirst = (ROWS - 1) * COLUMNS
  let nextPage = page.value
  let nextIndex = index

  switch (direction) {
    case 'right': {
      if (column < COLUMNS - 1 && index + 1 < entries.length) {
        nextIndex = index + 1
      } else if (page.value < shown.value.pageCount) {
        nextPage = page.value + 1
        nextIndex = firstOfRow
      }

      break
    }

    case 'left': {
      if (column > 0) {
        nextIndex = index - 1
      } else if (page.value > 1) {
        nextPage = page.value - 1
        nextIndex = firstOfRow + COLUMNS - 1
      }

      break
    }

    case 'down': {
      if (row < ROWS - 1 && index + COLUMNS < entries.length) {
        nextIndex = index + COLUMNS
      } else if (page.value < shown.value.pageCount) {
        nextPage = page.value + 1
        nextIndex = column
      }

      break
    }

    default: {
      if (row > 0) {
        nextIndex = index - COLUMNS
      } else if (page.value > 1) {
        nextPage = page.value - 1
        nextIndex = lastRowFirst + column
      }
    }
  }

  page.value = nextPage
  pickTileOf(nextIndex)
}

/**
 * Reads the keys the picker takes: the arrows walk the tiles, `Ctrl+F` goes to the search field.
 *
 * @param event The key of the keyboard.
 */
function onKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault()
    searchBox.value?.querySelector('input')?.focus()

    return
  }

  if (ARROW_KEYS.has(event.key)) {
    event.preventDefault()
    event.stopPropagation()
    moveOf(event.key.slice(5).toLowerCase() as 'left' | 'right' | 'up' | 'down')
  }
}

/**
 * The materials of the filter, with the aliases the game gives them.
 */
const materials = computed(() => {
  return [
    { value: 'all' as const, label: t('textures.allMaterials') },
    ...TEXTURE_MATERIALS.map((name) => {
      return { value: name, label: materialFilterLabelOf(name) }
    }),
  ]
})

// a new filter starts at the first page: a page of the old list has no place in the new one
watch(filter, () => {
  page.value = 1
  active.value = 0
})

// the thumbnails of the page are read when the page is shown: a hundred of them, a few at a time
watch(
  shown,
  async (shownPage) => {
    await loadPictures(shownPage.entries)
  },
  { immediate: true },
)

/**
 * Whether the tile is the texture the face line writes now.
 *
 * @param entry The texture of the tile.
 *
 * @returns Whether the name and the source of the entry are the ones of the line.
 */
function isCurrent(entry: TextureEntry): boolean {
  if (props.currentName === undefined || props.currentSource === 'off') {
    return false
  }

  return stemOf(entry.name) === stemOf(props.currentName) && entry.source === props.currentSource
}

/**
 * The place of the current texture in the page, or the first tile when it is not on the page.
 *
 * @returns The index of the tile.
 */
function activeOfCurrent(): number {
  const index = shown.value.entries.findIndex((entry) => {
    return isCurrent(entry)
  })

  if (index === -1) {
    return 0
  }

  return index
}

/**
 * Focuses the picker, so the editor behind it does not see the keys of the keyboard.
 */
onMounted(() => {
  active.value = activeOfCurrent()
  root.value?.focus()
})
</script>

<template>
  <div
    ref="root"
    class="TexturePicker"
    role="dialog"
    :aria-label="t('textures.pick')"
    tabindex="-1"
    @keydown="onKeydown"
  >
    <div class="head">
      <span class="title">{{ t('textures.pick') }}</span>
      <button type="button" class="close" :aria-label="t('textures.close')" @click="emit('close')">
        <X :size="14" />
      </button>
    </div>
    <div class="filters">
      <div ref="searchBox" class="search">
        <SearchField v-model="query" :placeholder="t('textures.search')" :label="t('textures.search')" />
      </div>
      <select v-model="material" :aria-label="t('textures.filterMaterial')">
        <option v-for="option in materials" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <select v-model="group" :aria-label="t('textures.filterSource')">
        <option v-for="option in TEXTURE_GROUPS" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
    </div>
    <div class="grid">
      <div
        v-for="(entry, index) in shown.entries"
        :key="`${entry.source}:${entry.name}`"
        class="tile"
        :class="{ 'is-current': isCurrent(entry) }"
        role="button"
        tabindex="0"
        @click="pickTileOf(index)"
        @keydown.enter.prevent="pickTileOf(index)"
      >
        <TextureThumb class="thumb" :entry="entry" />
        <span class="name">{{ entry.name }}</span>
        <span class="source">{{ entry.source }}</span>
      </div>
    </div>
    <EmptyMessage v-if="shown.total === 0 && textureCatalog.entries.value.length > 0">
      {{ t('textures.emptySearch') }}
    </EmptyMessage>
    <EmptyMessage v-else-if="textureCatalog.entries.value.length === 0">{{ t('textures.empty') }}</EmptyMessage>
    <Pager :page="shown.page" :page-count="shown.pageCount" @go="goPage" />
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

// the popup of the picker: the list of the texture mapper, in a box the pointer opens beside the thumbnail of a
// texture (2026-12-12, the owner)
.TexturePicker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: $surface-widget;
  border: 1px solid $border-dark;
  border-radius: 4px;
  box-shadow: 0 10px 30px rgba($ink, 0.5);

  .head,
  .filters,
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;

    .title {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: $text-muted;
    }

    .close {
      display: flex;
      padding: 2px;
      color: $text-muted;
      background: transparent;
      border: 0;

      &:hover {
        color: $text;
      }
    }
  }

  .filters {
    display: flex;
    gap: 6px;

    .search {
      flex: 1;
    }

    select {
      max-width: 170px;
    }
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 6px;
    align-content: start;
  }

  .tile {
    display: flex;
    flex-direction: column;
    gap: 3px;
    align-items: center;
    min-width: 0;
    padding: 4px;
    cursor: pointer;
    border: 1px solid transparent;
    border-radius: 3px;

    &:hover,
    &:focus-visible {
      background: $surface-panel;
    }

    &.is-current {
      border-color: $accent;
      background: $surface-panel;
    }

    .thumb {
      width: 44px;
      height: 44px;
    }

    .name {
      max-width: 100%;
      overflow: hidden;
      font-size: 9px;
      color: $text-muted;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .source {
      font-size: 8px;
      color: $text-subtle;
      text-transform: uppercase;
    }
  }
}
</style>
