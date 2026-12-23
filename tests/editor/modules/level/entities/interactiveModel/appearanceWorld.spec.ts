import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxInteractiveObject } from 'arx-convert/types'
import { appearanceOfScriptsOf } from '../../../../../../src/editor/modules/level/entities/interactiveModel/appearance.ts'
import { appearanceWorldOfMap } from '../../../../../../src/editor/modules/level/entities/interactiveModel/appearanceWorld.ts'

/**
 * An entity of a level for the world lookup.
 *
 * @param name The name of the entity in the DLF.
 * @param identifier The identifier of the entity in the DLF.
 * @param position The position of the entity in the level.
 * @param yaw The yaw of the entity in degrees.
 *
 * @returns The interactive object of the DLF.
 */
function entityOf(
  name: string,
  identifier: number,
  position: ArxInteractiveObject['position'],
  yaw: number,
): ArxInteractiveObject {
  return {
    name,
    identifier,
    position,
    orientation: { a: 0, b: yaw, g: 0 },
  }
}

void describe('appearanceWorldOfMap', () => {
  void it('looks up the entities by their lower case game id, with the position and the yaw of the DLF', () => {
    const world = appearanceWorldOfMap({
      entities: [
        entityOf('npc/human_base', 1, { x: 1, y: 2, z: 3 }, 350),
        entityOf('fix_inter/light_door.asl', 2, { x: 4, y: 5, z: 6 }, 40),
      ],
    })

    assert.deepEqual(world.entityOf?.('human_base_0001'), { position: { x: 1, y: 2, z: 3 }, yaw: 350 })
    assert.deepEqual(world.entityOf?.('HUMAN_BASE_0001'), { position: { x: 1, y: 2, z: 3 }, yaw: 350 })
    assert.deepEqual(world.entityOf?.('light_door_0002'), { position: { x: 4, y: 5, z: 6 }, yaw: 40 })
    assert.equal(world.entityOf?.('missing_0001'), undefined)
    assert.equal(world.self, undefined)
  })

  void it('keeps the first entity for a duplicated id, the way the engine reads the first', () => {
    const world = appearanceWorldOfMap({
      entities: [
        entityOf('npc/human_base', 1, { x: 1, y: 2, z: 3 }, 350),
        entityOf('npc/human_base', 1, { x: 9, y: 9, z: 9 }, 10),
      ],
    })

    assert.deepEqual(world.entityOf?.('human_base_0001'), { position: { x: 1, y: 2, z: 3 }, yaw: 350 })
  })

  void it('answers the existence, the target and the visibility of the mapped entities', () => {
    const world = appearanceWorldOfMap({
      entities: [
        entityOf('npc/human_base', 1, { x: 0, y: 0, z: 0 }, 0),
        entityOf('system/marker', 1, { x: 0, y: 0, z: 1000 }, 0),
      ],
    })
    const script = [
      'on init {',
      '  IFEXISTINTERNAL MARKER_0001 {',
      '    SETTARGET MARKER_0001',
      '  }',
      '  ACCEPT',
      '}',
      'on game_ready {',
      '  IF (^TARGET == MARKER_0001) TWEAK HEAD "target"',
      '  IFVISIBLE MARKER_0001 TWEAK TORSO "visible"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOfScriptsOf(
      entityOf('npc/human_base', 1, { x: 0, y: 0, z: 0 }, 0),
      { instance: script },
      world,
    )

    assert.deepEqual(
      appearance.partialTweaks.map((tweak) => {
        return tweak.parts
      }),
      [['head'], ['torso']],
    )
  })
})
