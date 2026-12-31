<script setup lang="ts">
import { watch } from 'vue'
import SectionTitle from '../../SectionTitle.vue'
import TextureThumb from '../../TextureThumb.vue'
import { formatCount } from '../../../modules/format.ts'
import { tp } from '../../../modules/i18n/i18n.ts'
import { entryOfName, loadPictures } from '../../../modules/textures/textureCatalog.ts'
import type { TextureListGroup } from '../../../modules/textures/textureGroups.ts'

/**
 * The textures of a list, grouped by the source they come from.
 *
 * @remarks
 * The selection inspector and the clipboard inspector show the textures the same way: a section per source (the game's
 * materials, the game's items, the level's own, and the ones no source has), the faces of the group on its caption, and
 * a row per texture with its picture, its name and the faces that draw with it. The list of the rows is one step deeper
 * than the caption of the group, with a faint line from it to them (2026-11-25, 2026-12-01, the owner).
 *
 * The pictures come from the cache of the texture list: a texture the list showed is free here, and one the level has
 * no file for stays a placeholder.
 */
const props = defineProps<{
  /**
   * The groups of the list, in the order they are shown.
   */
  readonly groups: readonly TextureListGroup[]
}>()

/**
 * The count of the faces of a group, with the word of it.
 *
 * @param faces The number of the faces.
 *
 * @returns The count with the word, plural or not.
 */
function facesLabelOf(faces: number): string {
  return tp('textures.faceCount', faces, { value: formatCount(faces) })
}

/**
 * Reads the pictures of the textures of the list.
 */
async function loadPicturesOf(): Promise<void> {
  const entries = props.groups.flatMap((group) => {
    return group.textures.flatMap((texture) => {
      const entry = entryOfName(texture.name)

      if (entry === undefined) {
        return []
      }

      return [entry]
    })
  })

  await loadPictures(entries)
}

watch(
  () => {
    return props.groups
  },
  async () => {
    await loadPicturesOf()
  },
  { immediate: true },
)
</script>

<template>
  <div class="TextureGroupList">
    <section v-for="group in props.groups" :key="group.source" class="group">
      <SectionTitle :value="facesLabelOf(group.faces)">{{ group.label }}</SectionTitle>
      <ul class="textures">
        <li v-for="texture in group.textures" :key="texture.name">
          <TextureThumb class="thumb" :entry="entryOfName(texture.name)" />
          <span class="name">{{ texture.name }}</span>
          <span class="count">{{ formatCount(texture.count) }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.TextureGroupList {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.group {
  display: flex;
  flex-direction: column;

  // the caption of the group is the shared SectionTitle, so a group reads like the groups of the other widgets
  :deep(.SectionTitle) {
    margin-bottom: 3px;
  }
}

// the rows of a group are one step deeper than the group's own word, with a faint line from it to them
.textures {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 0 0 6px;
  padding: 0 0 0 6px;
  border-left: 1px solid rgba($text-strong, 0.1);
  list-style: none;

  // the list is a read, not a control: a row has no hover, it can not be picked, and the name is not a text to select
  // and copy (2026-11-26, the owner)
  li {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 1px 4px;
    border-radius: 3px;
    user-select: none;

    &:nth-child(even) {
      background: rgba($surface-panel, 0.45);
    }
  }

  .thumb {
    flex: 0 0 auto;
    width: 20px;
    height: 20px;
    border-radius: 2px;
  }

  .name {
    flex: 1;
    overflow: hidden;
    color: $text;
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count {
    flex: none;
    color: $text-muted;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
}
</style>
