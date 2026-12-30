<script setup lang="ts">
// the mark of the source: the brand icons of lucide are deprecated, so this one comes from Simple Icons,
// which is what the lucide docs point at (https://simpleicons.org/?q=github)
import { siGithub } from 'simple-icons'
import { t } from '../modules/i18n/i18n.ts'
import DataDirPicker from './DataDirPicker.vue'
import ExportMap from './ExportMap.vue'
import ImportMap from './ImportMap.vue'
import LanguageSelect from './LanguageSelect.vue'
import MapsToOpen from './MapsToOpen.vue'
import WidgetManager from './WidgetManager.vue'

/**
 * The version of this build, like `v0.23.1`.
 *
 * @remarks
 * The header shows it at every width, and the commit and the date beside it only when the window is wide enough for the
 * brand to keep them: the middle of the bar and the tools of the layout need the room first (2026-11-14, the owner).
 */
const version = `v${EDITOR_INFO.version}`

/**
 * The commit and the build date of this build, like `(local, 2026-11-14)`, with the space before them.
 */
const build = ` (${EDITOR_INFO.commit}, ${EDITOR_INFO.builtAt})`
</script>

<template>
  <header class="EditorHeader">
    <div class="brand">
      <span class="title">{{ t('app.title') }}</span>
      <span class="version"
        >{{ version }}<span class="build">{{ build }}</span></span
      >
      <span class="dot" aria-hidden="true">·</span>
      <a
        class="source"
        href="https://github.com/arx-tools/arx-fatalis-browser-editor"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="t('header.sourceLabel')"
        v-tooltip="t('header.sourceTooltip')"
      >
        <svg class="source-mark" viewBox="0 0 24 24" aria-hidden="true">
          <path :d="siGithub.path" fill="currentColor" />
        </svg>
      </a>
      <span class="dot" aria-hidden="true">·</span>
      <a
        class="support"
        href="https://github.com/sponsors/meszaros-lajos-gyorgy"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="t('header.supportLabel')"
      >
        <span class="support-text">{{ t('header.supportText') }}</span>
      </a>
    </div>

    <div class="levels">
      <ImportMap />
      <span class="dot" aria-hidden="true">·</span>
      <DataDirPicker />
      <span class="dot" aria-hidden="true">·</span>
      <MapsToOpen />
      <span class="dot" aria-hidden="true">·</span>
      <ExportMap />
    </div>

    <LanguageSelect />
    <WidgetManager />
  </header>
</template>

<style scoped lang="scss">
@use '../palette' as *;

// The header is scoped: the root class is the component name, the nested names stay short, and the
// nesting only follows the elements of this component.
.EditorHeader {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  border-bottom: 1px solid $border-dark;
  background: $surface-float;

  // the import dialog, the data directory of the game, the map of the document and the export sit in the middle of the
  // header: they are what the editor does with the level, and the widget tools on the right are about the view of it.
  // The box is out of the row of the flex, so the middle is the middle of the header and not the middle of the space
  // the brand leaves
  .levels {
    position: absolute;
    left: 50%;
    display: flex;
    align-items: center;
    gap: 8px;
    transform: translateX(-50%);
  }

  // the separator between the sections of the middle bar (2026-11-06, the owner's request): a quiet dot, and not a
  // border, so it reads as a divider without drawing a line between the groups
  .levels .dot {
    color: $text-subtle;
    user-select: none;
  }

  // the brand takes the free space, so the widget manager ends up on the right side
  .brand {
    display: flex;
    flex: 1;
    align-items: baseline;
    gap: 8px;
    min-width: 0;

    .title {
      color: $text;
      white-space: nowrap;
    }

    // the version, the commit and the build date: muted, so the title stays the loud one
    .version {
      color: $text-subtle;
      font-size: 11px;
      white-space: nowrap;

      // the commit and the date of the build: the same line as the version, and the first to go when the window is
      // narrow (the media query under the header)
      .build {
        white-space: nowrap;
      }
    }

    // the mark of the source: it reads as a part of the version line, so it takes its color, and it lights
    // up to the color of the title when the pointer is over it
    .source,
    .support {
      display: inline-flex;
      align-items: center;
      color: $text-subtle;
      text-decoration: none;

      // the brand is a baseline aligned row, and a replaced element has its bottom edge on that baseline:
      // centering this one on the line puts the mark level with the text instead of riding above it
      align-self: center;

      &:hover {
        color: $text;
      }
    }

    // the separator between the version, the source and the tip jar: it is a plain dot, so it reads as a
    // quiet divider and not as a link
    .dot {
      color: $text-subtle;
    }

    // the way to the tip jar: a quiet line of text, the same weight as the version next to it, so the
    // header keeps the title as the loud one
    .support {
      white-space: nowrap;

      .support-text {
        font-size: 11px;
      }
    }

    // the mark is a touch bigger than the text of the version, so it reads as big as the title next to it
    .source-mark {
      width: 14px;
      height: 14px;
    }
  }

  // A window narrower than 1510 keeps the title and the version of the brand, and nothing else of it: the middle of the
  // bar (the level and the folder) and the tools of the layout are what the header is for, and they were the ones that
  // a long brand squeezed (2026-11-14, the owner). The dots between the gone parts go with them, so no separator is left
  // hanging. The `1509.98` is the half pixel of a zoomed window: the query is "below 1510".
  @media (max-width: 1509.98px) {
    .brand {
      .build,
      .dot,
      .source,
      .support {
        display: none;
      }
    }
  }

  // Below 1270 the middle of the bar and the tools of the layout no longer fit with every label: the rare labels step
  // aside and the icon, its tooltip and its aria-label carry the name. The boxes keep their order and their place, so
  // the bar stays one line, and the labels come back as soon as the window gives them room (TODO 140/340).
  @media (max-width: 1269.98px) {
    .levels {
      :deep(.ImportMap .label),
      :deep(.DataDirPicker .name),
      :deep(.MapsToOpen > .label),
      :deep(.ExportMap .label) {
        display: none;
      }
    }

    :deep(.WidgetManager > .label),
    :deep(.WidgetManager .presets > .label) {
      display: none;
    }
  }
}
</style>
