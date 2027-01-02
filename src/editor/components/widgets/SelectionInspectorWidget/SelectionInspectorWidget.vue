<script setup lang="ts">
import { computed, reactive, shallowRef, watch } from 'vue'
import { ArrowDownToLine } from 'lucide-vue-next'
import type { ArxPolygon } from 'arx-convert/types'
import { t, tp } from '../../../modules/i18n/i18n.ts'
import { formatCount } from '../../../modules/format.ts'
import { levelRevision, runStep } from '../../../modules/level/edit/editing.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { selectionStore } from '../../../modules/selection/selectionStore.ts'
import { type FloorDropMissing, floorDropOf } from '../../../modules/selection/dropToFloor.ts'
import { commandOf } from '../../../modules/history/commands.ts'
import { entityNameOf } from '../../../../generator/arxMap/entityNames.ts'
import { isExportGridVisible } from '../shared/levelDisplay.ts'
import { lightIndexLabelOf } from '../../../modules/level/edit/lightEditing.ts'
import { lightRowsOf, lightSectionsOf } from '../LightInspectorWidget/lightInspector.ts'
import { ENTITY_CATEGORIES, entityRowsOf } from '../../../modules/level/entities/entityRows.ts'
import { textureGroupOfName } from '../../../modules/textures/textureCatalog.ts'
import TextureGroupList from '../shared/TextureGroupList.vue'
import WidgetHeading from '../../WidgetHeading.vue'
import IconButton from '../../IconButton.vue'
import Notice from '../../Notice.vue'
import AccordionRow from '../../AccordionRow.vue'
import SectionTitle from '../../SectionTitle.vue'
import { selectionSummaryOf, type SelectionSummary } from './selectionInspector.ts'

const props = defineProps<{
  readonly label: string
}>()

/**
 * Whether the spawn of the player is in the selection.
 */
const playerSelected = computed<boolean>(() => {
  return selectionStore.spawn.value
})

/**
 * Whether the drop to the floor has something to move.
 */
const canDrop = computed<boolean>(() => {
  return selectionStore.count.value > 0
})

/**
 * What the last drop said, when it found no floor under a selected thing.
 */
const dropMessage = shallowRef('')

// the message belongs to the selection it was made for: another pick starts without one
watch(
  [selectionStore.faces, selectionStore.lights, selectionStore.entities, selectionStore.spawn, levelStore.map],
  () => {
    dropMessage.value = ''
  },
)

/**
 * The name of a piece without a floor, for the notice of the drop.
 *
 * @param missing The piece that had no floor.
 *
 * @returns The name the notice reads.
 */
function missingNameOf(missing: FloorDropMissing): string {
  if (missing.kind === 'faces') {
    return t('selection.theSelectedFaces')
  }

  if (missing.kind === 'light') {
    return lightIndexLabelOf(missing.index)
  }

  if (missing.kind === 'spawn') {
    return t('entities.thePlayer')
  }

  const map = levelStore.map.value
  const entity = map?.entities[missing.index]

  if (entity === undefined) {
    return missing.index.toString()
  }

  return entityNameOf(entity)
}

/**
 * Puts every picked face, light, entity and the spawn on the floor under it.
 *
 * @remarks
 * The drop is one step of the history, whatever the kinds it moves. A pick without a floor stays where it is and the
 * header says why; the others still move.
 */
function dropSelectionToFloor(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const result = floorDropOf(map, {
    faces: selectionStore.faces.value,
    lights: selectionStore.lights.value,
    entities: selectionStore.entities.value,
    spawn: selectionStore.spawn.value,
  })

  if (result.record !== undefined) {
    const command = commandOf(result.record, map)

    if (command === undefined) {
      return
    }

    runStep(command)
  }

  if (result.missing.length === 0) {
    dropMessage.value = ''
  } else {
    dropMessage.value = t('selection.noFloorBelow', {
      names: result.missing.map(missingNameOf).join(', '),
    })
  }
}

/**
 * The numbers of the selection: the faces, and the textures they draw with, grouped by where they come from.
 *
 * @remarks
 * The polygons of a level are a plain list the edits change **in place**, so the selection alone would not tell the
 * widget that a face changed its texture: the summary follows the revision of the level as well (the statistics and the
 * polygon inspector do the same). A selection of indices the level no longer has (an undo moved them) counts the faces it
 * finds.
 *
 * @returns The rows and the groups of the widget.
 */
function summaryOfLevel(): SelectionSummary {
  const map = levelStore.map.value
  const faces = [...selectionStore.faces.value]

  if (map === undefined) {
    return selectionSummaryOf({
      faces: [],
      polygons: [],
      textureNameOf: () => {
        return undefined
      },
      groupOfName: () => {
        return undefined
      },
    })
  }

  const showModelFaces = !isExportGridVisible.value && map.modelPolygons.length > 0

  return selectionSummaryOf({
    faces,
    polygons: map.polygons,
    faceOf: (polygon) => {
      if (!showModelFaces) {
        return undefined
      }

      return map.modelFaceOf(polygon)
    },
    textureNameOf: (textureContainerId) => {
      return map.textureNameOf(textureContainerId)
    },
    groupOfName: (name) => {
      return textureGroupOfName(name)
    },
  })
}

/**
 * The numbers of the selection, as the widget shows them.
 */
const summary = shallowRef(summaryOfLevel())

/**
 * The rows the inspector can show.
 */
type InspectorKind = 'textures' | 'lights' | 'entities' | 'faces'

/**
 * The rows that are open, by their kind.
 *
 * @remarks
 * The two rows are accordions: the count opens the rows of the selected faces, the textures row opens the materials of
 * those faces. Both can be open at the same time. The textures start open (the widget used to show them), while the
 * face rows start closed: a room selection can hold thousands of indices, and the list is opt-in for the author.
 */
const openRows = reactive(new Set<InspectorKind>(['textures']))

/**
 * The faces of the selection, by their index in the level, in ascending order.
 *
 * @remarks
 * The widget shows the raw indices (the ids the delete, the export and the selection use), not a grouped number: the
 * author compares them with the index of a face. An index the level no longer has is left out, the way the summary
 * counts it.
 */
const selectedFaces = computed<number[]>(() => {
  const map = levelStore.map.value

  if (map === undefined) {
    return [...selectionStore.faces.value].toSorted((first, second) => {
      return first - second
    })
  }

  const showModelFaces = !isExportGridVisible.value && map.modelPolygons.length > 0
  const logical = new Map<ArxPolygon, number>()

  for (const index of selectionStore.faces.value) {
    const polygon = map.polygons[index]

    if (polygon === undefined) {
      continue
    }

    let face = polygon

    if (showModelFaces) {
      face = map.modelFaceOf(polygon) ?? polygon
    }

    if (!logical.has(face)) {
      logical.set(face, index)
    }
  }

  return logical
    .values()
    .toArray()
    .toSorted((first, second) => {
      return first - second
    })
})

/**
 * The selected lights, grouped the way the Light Inspector groups them: the static lights and the dynamic ones.
 *
 * @remarks
 * The label of a row is the one the light inspector gives the light (`light N`), and the group says which kind the light
 * is, so the author reads a pick the way the list of the lights reads it (2026-11-25, the owner). A group without a
 * selected light is left out, the way the texture groups are.
 */
const selectedLightGroups = computed(() => {
  const map = levelStore.map.value
  const lights = selectionStore.lights.value

  if (map === undefined || lights.size === 0) {
    return []
  }

  return lightSectionsOf(lightRowsOf(map.lights, map.scenePosition))
    .map((section) => {
      return {
        ...section,
        rows: section.rows.filter((row) => {
          return lights.has(row.index)
        }),
      }
    })
    .filter((section) => {
      return section.rows.length > 0
    })
})

/**
 * The selected entities, grouped by the folder of the entity list.
 *
 * @remarks
 * An entity is named by its model and its identifier (`light_door_0113`), the way the entity list names it: the rows are
 * read from the level, and an index the level no longer has is left out. The group is the folder of the list (the
 * `system` of a `marker_0098`), so a pick reads with the category it came from (2026-11-25, the owner).
 *
 * The whole **set** of the entity selection is listed, not only its focus (2026-12-03, the owner): a pick of the list and
 * a pick of the walkable view can gather a few entities with Shift or Ctrl, and the inspector says all of them. The
 * spawn of the player is a Player group of its own under the entities, not one of these categories.
 */
const selectedEntityGroups = computed(() => {
  const map = levelStore.map.value
  const selected = selectionStore.entities.value

  if (map === undefined || selected.size === 0) {
    return []
  }

  const rows = entityRowsOf(map).filter((row) => {
    return selected.has(row.index)
  })

  return ENTITY_CATEGORIES.map((category) => {
    return {
      category: category.id,
      label: category.label,
      rows: rows.filter((row) => {
        return row.category === category.id
      }),
    }
  }).filter((group) => {
    return group.rows.length > 0
  })
})

/**
 * How many lights the selection holds.
 */
const selectedLightCount = computed(() => {
  return selectionStore.lights.value.size
})

/**
 * How many entities the selection holds, as the groups list them.
 */
const selectedEntityCount = computed(() => {
  let count = selectedEntityGroups.value.reduce((total, group) => {
    return total + group.rows.length
  }, 0)

  if (playerSelected.value) {
    count = count + 1
  }

  return count
})

/**
 * Picks a light of the list: the view gets the white ring of it.
 *
 * @param index The index of the light in `map.lights`.
 */
function selectLight(index: number): void {
  selectionStore.selectLights([index], 'replace')
}

/**
 * Picks an entity of the list: the view gets the white ring of it.
 *
 * @param index The index of the entity in the DLF list.
 */
function selectEntity(index: number): void {
  selectionStore.selectEntities([index], 'replace')
}

/**
 * One row of the inspector: what it counts, and what the fold under it lists.
 */
type InspectorRow = {
  readonly kind: InspectorKind
  readonly label: string
  readonly value: string
  readonly empty: boolean
}

/**
 * The rows of the inspector, in the order they are read.
 *
 * @remarks
 * The textures come first, then the picks of the view (the lights and the entities), and the ids of the faces close the
 * list: the indices are the raw read the author compares with a face, not the head of the list (2026-11-24, the owner).
 * The spawn of the player is not an entity of the DLF, so it is a Player group under the entities, the way the Player
 * folder of the entity list stands before the entity categories (2026-12-16, the owner). The labels carry no `selected`
 * word, they follow the `Textures` row.
 */
const rows = computed<InspectorRow[]>(() => {
  return [
    {
      kind: 'textures',
      label: t('selection.textures'),
      value: formatCount(summary.value.textureCount),
      empty: summary.value.textureCount === 0,
    },
    {
      kind: 'lights',
      label: t('selection.lights'),
      value: selectedLightCount.value.toString(),
      empty: selectedLightCount.value === 0,
    },
    {
      kind: 'entities',
      label: t('selection.entities'),
      value: selectedEntityCount.value.toString(),
      empty: selectedEntityCount.value === 0,
    },
    {
      kind: 'faces',
      label: t('selection.faceIndices'),
      value: formatCount(summary.value.count),
      empty: summary.value.count === 0,
    },
  ]
})

/**
 * Tells whether a row is open.
 *
 * @param kind Which row to check.
 *
 * @returns True when its content is shown.
 */
function isRowOpen(kind: InspectorKind): boolean {
  return openRows.has(kind)
}

/**
 * Opens or closes a row.
 *
 * @param kind Which row to toggle.
 */
function toggleRow(kind: InspectorKind): void {
  if (openRows.has(kind)) {
    openRows.delete(kind)
  } else {
    openRows.add(kind)
  }
}

// a pick of the view opens the fold that lists it (2026-11-25, the owner): the lights and the entities are what the
// author looks at, so the rows of them are on the screen. The faces stay closed: their indices are a debug read, and a
// room selection is thousands of them.
watch(selectionStore.lights, (lights) => {
  if (lights.size > 0) {
    openRows.add('lights')
  }
})

watch(playerSelected, (selected) => {
  if (selected) {
    openRows.add('entities')
  }
})

watch(
  () => {
    return selectionStore.entityFocus.value
  },
  (entity) => {
    if (entity !== undefined) {
      openRows.add('entities')
    }
  },
)

watch(
  [
    (): number => {
      return levelRevision.value
    },
    (): ReadonlySet<number> => {
      return selectionStore.faces.value
    },
    (): unknown => {
      return levelStore.map.value
    },
    (): boolean => {
      return isExportGridVisible.value
    },
  ],
  () => {
    summary.value = summaryOfLevel()
  },
  { immediate: true },
)
</script>

<template>
  <div class="SelectionInspectorWidget">
    <WidgetHeading :label="props.label">
      <template #actions>
        <IconButton class="drop" :label="t('selection.drop')" :disabled="!canDrop" @click="dropSelectionToFloor">
          <ArrowDownToLine :size="14" />
        </IconButton>
      </template>
    </WidgetHeading>
    <Notice v-if="dropMessage !== ''" class="drop-notice">{{ dropMessage }}</Notice>

    <div class="rows">
      <AccordionRow
        v-for="row in rows"
        :key="row.kind"
        :label="row.label"
        :value="row.value"
        :empty="row.empty"
        :open="isRowOpen(row.kind)"
        @toggle="toggleRow(row.kind)"
      >
        <ul v-if="row.kind === 'faces'" class="faces">
          <li v-for="face in selectedFaces" :key="face">{{ face }}</li>
        </ul>

        <div v-else-if="row.kind === 'lights'" class="groups">
          <section v-for="group in selectedLightGroups" :key="group.section" class="group">
            <SectionTitle
              :value="tp('selection.lightCount', group.rows.length, { value: formatCount(group.rows.length) })"
            >
              {{ group.label }}
            </SectionTitle>
            <ul class="faces">
              <li v-for="light in group.rows" :key="light.index" @click="selectLight(light.index)">
                {{ lightIndexLabelOf(light.index) }}
              </li>
            </ul>
          </section>
        </div>

        <div v-else-if="row.kind === 'entities'" class="groups">
          <section v-if="playerSelected" class="group">
            <SectionTitle :value="tp('selection.entityCount', 1, { value: formatCount(1) })">
              {{ t('selection.player') }}
            </SectionTitle>
            <ul class="faces">
              <li>{{ t('selection.playerLower') }}</li>
            </ul>
          </section>
          <section v-for="group in selectedEntityGroups" :key="group.category" class="group">
            <SectionTitle
              :value="tp('selection.entityCount', group.rows.length, { value: formatCount(group.rows.length) })"
            >
              {{ group.label }}
            </SectionTitle>
            <ul class="faces">
              <li v-for="entity in group.rows" :key="entity.index" @click="selectEntity(entity.index)">
                {{ entity.entityName }}
              </li>
            </ul>
          </section>
        </div>

        <TextureGroupList v-else class="groups" :groups="summary.groups" />
      </AccordionRow>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;
@use '../shared/infoRows' as *;

// The selection, read as an inspector: the count of the faces and the textures under the title, both as accordions.
// The count opens the ids of the selected faces, the textures row opens the materials they draw with. The widget fills
// the space it is given and scrolls: a selection may hold thousands of faces or forty textures, and the columns of the
// dock must not grow for them.
.SelectionInspectorWidget {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0 8px 8px;
  overflow: hidden;

  @include info-list;

  .drop-notice {
    flex: none;
    margin: 0 0 6px;
  }
}

// the rows and their content: the part that scrolls when the selection is a big one
.rows {
  flex: 1;
  min-height: 0;
  padding-right: 10px;
  overflow-y: auto;
  // the head of a fold sticks to the top of the box while its rows scroll under it, with the color of the widget behind
  // it (2026-11-25, the owner: the fold of a big selection kept its head out of the screen)
  --row-head-color: #{$surface-app};

  :deep(.AccordionRow > .head) {
    position: sticky;
    top: 0;
    z-index: 1;
  }

  // the fold is indented under its head, so the author reads what belongs to which row (2026-11-25, the owner)
  :deep(.AccordionRow > .content) {
    padding-left: 14px;
  }
}

.faces {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 0;
  padding: 0;
  color: $text;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  list-style: none;

  // the rows of the fold read like the rows of the entity list: a stripe keeps the eye on the line
  li {
    padding: 1px 4px;

    &:nth-child(even) {
      background: rgba($surface-panel, 0.45);
    }
  }
}

.groups {
  padding-top: 2px;
}

// the rows of a group are one step deeper than the group's own word, with a faint line from it to them: the accent of a
// pushed row is not the only thing that says where it belongs (2026-11-25, the owner)
.group .faces {
  margin-left: 6px;
  padding-left: 6px;
  border-left: 1px solid rgba($text-strong, 0.1);
}

.group {
  margin-top: 8px;

  // the caption of the group is the shared SectionTitle, so a group of the selection reads like the groups of the other
  // widgets; the number it carries is the count of its rows (2026-11-25, the owner)
  :deep(.SectionTitle) {
    margin-bottom: 3px;
  }
}
</style>
