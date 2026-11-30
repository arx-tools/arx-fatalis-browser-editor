<script setup lang="ts">
import { ArrowDownToLine } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import Button from '../../Button.vue'
import Notice from '../../Notice.vue'
import WidgetHeading from '../../WidgetHeading.vue'
import { commandOf } from '../../../modules/history/commands.ts'
import { createSetEntityPositionRecord } from '../../../modules/history/records/entities.ts'
import { createSetSpawnRecord } from '../../../modules/history/records/spawn.ts'
import { floorBelow } from '../../../../generator/meshes.ts'
import { entityNameOf } from '../../../../generator/arxMap/entityNames.ts'
import { isPlayerSelected, playerSpawnOf } from '../../../modules/level/entities/playerSpawn.ts'
import { runStep } from '../../../modules/level/edit/editing.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { entitySelectionStore } from '../../../modules/selection/entitySelectionStore.ts'

/**
 * The editor of the picked entity, and of the spawn of the player.
 *
 * @remarks
 * The first slice of the entity work (TODO 320) and the first write of an entity: the **drop to floor** of TODO 199, on
 * one picked entity (the multiselect is TODO 240) and on the spawn of the player, which is the same gesture on the
 * other roll of the list. The widget goes in the Controls category and sits over the entity inspector in the Entities
 * preset (350 wide, 200 high, locked by the preset).
 *
 * The place of an entity is the one of the DLF (`map.dlf.interactiveObjects[index].position`), in the local space of the
 * level, and the drop finds the highest face under it with {@link floorBelow} and writes the y of the place. The write is
 * a step of the history, so the undo puts the entity back where it was.
 */
const props = defineProps<{
  readonly label: string
}>()

/**
 * The entity the level has selected, or the one of the player.
 *
 * @remarks
 * The two picks of the list exclude each other (the store and the row of the player keep it so), so the widget reads one
 * of them: the spawn when the player is picked, the entity otherwise.
 */
const picked = computed(() => {
  const map = levelStore.map.value

  if (map === undefined) {
    return undefined
  }

  if (isPlayerSelected.value) {
    return { kind: 'player' as const }
  }

  const index = entitySelectionStore.entity.value

  if (index === undefined) {
    return undefined
  }

  const entity = map.entities[index]

  if (entity === undefined) {
    return undefined
  }

  return { kind: 'entity' as const, index, entity }
})

/**
 * The name of the pick for the middle of the heading: the name of the entity (the identifier is the end of it), or the
 * spawn, and `undefined` when nothing is picked.
 *
 * @remarks
 * The name the game gives an entity carries its identifier (`goblin_base_0040`), so the heading does not spell the number
 * again (2026-11-28, the owner). The empty selection says nothing in the heading: the disabled button is what tells the
 * author there is nothing to drop (2026-11-30, the owner).
 */
const pickedLabel = computed<string | undefined>(() => {
  const pick = picked.value

  if (pick === undefined) {
    return undefined
  }

  if (pick.kind === 'player') {
    return 'Player spawn'
  }

  return entityNameOf(pick.entity)
})

/**
 * Whether there is something to drop, and the level to drop it on.
 */
const canDrop = computed<boolean>(() => {
  return levelStore.map.value !== undefined && picked.value !== undefined
})

/**
 * What the last drop said, when it found nothing under the pick.
 *
 * @remarks
 * A drop that found a floor says nothing (2026-11-26, the owner): the entity moves in the view, which is the feedback. A
 * drop that found no floor says so, because the entity stays where it is and the author would not know why.
 */
const message = ref<string>('')

// the message belongs to the pick it was made for: another entity, or the spawn, starts without one
watch([picked, levelStore.map], () => {
  message.value = ''
})

/**
 * Puts the picked entity, or the spawn of the player, on the highest floor under it.
 *
 * @remarks
 * The ray goes down from the x/z of the pick (see {@link floorBelow}); the place of an entity is its feet, and the spawn
 * of the player is read as its feet too (`playerSpawnOf`), so the y of the hit is the y the pick takes. The step keeps
 * the place before and after it, so the undo moves the entity back.
 */
function dropToFloor(): void {
  const map = levelStore.map.value
  const pick = picked.value

  if (map === undefined || pick === undefined) {
    return
  }

  // the solid mesh is the level's own: the faces of the polygons, in the space the picks are in
  const mesh = map.solidMeshes[0]

  if (mesh === undefined) {
    return
  }

  if (pick.kind === 'player') {
    const spawn = playerSpawnOf(map)
    const floor = floorBelow(mesh, spawn.position)

    if (floor === undefined) {
      message.value = 'No floor below the player spawn'

      return
    }

    const command = commandOf(
      createSetSpawnRecord(spawn, { position: { ...spawn.position, y: floor }, yaw: spawn.yaw }),
      map,
    )

    if (command === undefined) {
      return
    }

    message.value = ''
    runStep(command)

    return
  }

  const floor = floorBelow(mesh, pick.entity.position)

  if (floor === undefined) {
    message.value = `No floor below ${entityNameOf(pick.entity)}`

    return
  }

  const command = commandOf(
    createSetEntityPositionRecord([
      {
        index: pick.index,
        before: { ...pick.entity.position },
        after: { ...pick.entity.position, y: floor },
      },
    ]),
    map,
  )

  if (command === undefined) {
    return
  }

  message.value = ''
  runStep(command)
}
</script>

<template>
  <div class="EntityEditorWidget" :data-picked="picked === undefined ? 'none' : picked.kind">
    <WidgetHeading :label="props.label" :selection="pickedLabel" />

    <Button
      class="drop"
      label="Drop to floor"
      :disabled="!canDrop"
      data-action="drop-to-floor"
      v-tooltip="'Move the picked entity or the player spawn to the highest floor under it'"
      @click="dropToFloor"
    >
      <ArrowDownToLine :size="14" aria-hidden="true" />
    </Button>

    <Notice v-if="message !== ''" class="message">{{ message }}</Notice>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.EntityEditorWidget {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: 100%;
  // the same inset as the other widgets of the work: the heading's rule and the content start at the same place
  padding: 0 8px 8px;
  overflow: auto;

  .drop {
    flex: none;
  }

  .message {
    margin: 0;
    font-size: 12px;
    line-height: 1.4;
  }
}
</style>
