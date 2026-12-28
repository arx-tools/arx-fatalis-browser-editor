import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fakeLevel } from '../../../support/historyRecords.ts'
import { commandOf } from '../../../../src/editor/modules/history/commands.ts'
import { labelOf } from '../../../../src/editor/modules/history/records/label.ts'
import { HISTORY_RECORD_VERSION } from '../../../../src/editor/modules/history/records/types.ts'
import { createSetSpawnRecord } from '../../../../src/editor/modules/history/records/spawn.ts'
import { createSetEntityAndSpawnTransformRecord } from '../../../../src/editor/modules/history/records/entitySpawn.ts'
import { PLAYER_EYE_HEIGHT } from '../../../../src/generator/Player.ts'
import {
  createSetEntityPositionRecord,
  createSetEntityTransformRecord,
} from '../../../../src/editor/modules/history/records/entities.ts'

void describe('a move of the spawn', () => {
  void it('copies the two snapshots, so a later edit of the level does not reach them', () => {
    const before = { position: { x: 100, y: 0, z: 200 }, yaw: 90 }
    const after = { position: { x: 150, y: 0, z: 250 }, yaw: 180 }
    const record = createSetSpawnRecord(before, after)

    before.position.x = 0
    after.position.z = 0

    assert.deepEqual(record.before, { position: { x: 100, y: 0, z: 200 }, yaw: 90 })
    assert.deepEqual(record.after, { position: { x: 150, y: 0, z: 250 }, yaw: 180 })
    assert.equal(record.version, HISTORY_RECORD_VERSION)
    assert.equal(record.kind, 'setSpawn')
  })

  void it('writes the feet as the eye of the DLF on apply, and puts them back on revert', () => {
    const { level } = fakeLevel(2)
    const command = commandOf(
      createSetSpawnRecord(
        { position: { x: 100, y: 0, z: 200 }, yaw: 90 },
        { position: { x: 150, y: 10, z: 250 }, yaw: 180 },
      ),
      level,
    )

    assert.notEqual(command, undefined)

    command?.apply()
    // the DLF keeps the eye: the feet are the height of the player above it in the game's Y, which points down
    assert.deepEqual(level.player.position, { x: 150, y: 10 - 170, z: 250 })
    assert.equal(level.player.orientation.b, 180)

    command?.revert()
    assert.deepEqual(level.player.position, { x: 100, y: 0 - 170, z: 200 })
    assert.equal(level.player.orientation.b, 90)
  })

  void it('says whether the step moved the spawn, or only turned it', () => {
    const moved = createSetSpawnRecord(
      { position: { x: 0, y: 0, z: 0 }, yaw: 0 },
      { position: { x: 10, y: 0, z: 0 }, yaw: 0 },
    )
    const turned = createSetSpawnRecord(
      { position: { x: 0, y: 0, z: 0 }, yaw: 0 },
      { position: { x: 0, y: 0, z: 0 }, yaw: 90 },
    )

    assert.equal(labelOf(moved), 'Move the player')
    assert.equal(labelOf(turned), 'Turn the player')
  })
})

void describe('createSetEntityAndSpawnTransformRecord', () => {
  void it('sorts and copies the entities and the two spawns', () => {
    const still = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const moved = { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const beforeSpawn = { position: { x: 1, y: 2, z: 3 }, yaw: 10 }
    const afterSpawn = { position: { x: 4, y: 5, z: 6 }, yaw: 20 }
    const record = createSetEntityAndSpawnTransformRecord(
      [
        { index: 3, before: still, after: moved },
        { index: 1, before: still, after: moved },
      ],
      beforeSpawn,
      afterSpawn,
    )

    assert.deepEqual(record.indices, [1, 3])
    assert.equal(record.kind, 'setEntityAndSpawnTransform')
    assert.equal(record.version, HISTORY_RECORD_VERSION)

    beforeSpawn.position.x = 100
    afterSpawn.yaw = 200

    assert.deepEqual(record.spawnBefore, { position: { x: 1, y: 2, z: 3 }, yaw: 10 })
    assert.deepEqual(record.spawnAfter, { position: { x: 4, y: 5, z: 6 }, yaw: 20 })
  })

  void it('writes the entities and the spawn on apply, and puts both back on revert', () => {
    const { level, entities } = fakeLevel(2, 2)
    const beforeSpawn = { position: { x: 100, y: 0, z: 200 }, yaw: 90 }
    const afterSpawn = { position: { x: 150, y: 10, z: 250 }, yaw: 180 }
    const record = createSetEntityAndSpawnTransformRecord(
      [
        {
          index: 1,
          before: { position: { x: 1, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
          after: { position: { x: 1, y: 0, z: 20 }, orientation: { a: 0, b: 90, g: 0 } },
        },
      ],
      beforeSpawn,
      afterSpawn,
    )
    const command = commandOf(record, level)

    assert.notEqual(command, undefined)

    command?.apply()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 0, z: 20 })
    assert.deepEqual(entities[1]?.orientation, { a: 0, b: 90, g: 0 })
    assert.deepEqual(level.player.position, {
      x: 150,
      y: 10 - PLAYER_EYE_HEIGHT,
      z: 250,
    })
    assert.equal(level.player.orientation.b, 180)

    command?.revert()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 0, z: 0 })
    assert.deepEqual(entities[1]?.orientation, { a: 0, b: 0, g: 0 })
    assert.deepEqual(level.player.position, {
      x: 100,
      y: 0 - PLAYER_EYE_HEIGHT,
      z: 200,
    })
    assert.equal(level.player.orientation.b, 90)
  })

  void it('gives no command when an entity of the record is not in the level', () => {
    const { level } = fakeLevel(2, 1)
    const record = createSetEntityAndSpawnTransformRecord(
      [
        {
          index: 4,
          before: { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
          after: { position: { x: 0, y: 1, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
        },
      ],
      { position: { x: 0, y: 0, z: 0 }, yaw: 0 },
      { position: { x: 0, y: 0, z: 0 }, yaw: 90 },
    )

    assert.equal(commandOf(record, level), undefined)
  })

  void it('names the entities and the spawn, and says turn when an angle or the yaw changed', () => {
    const still = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const moved = { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const turned = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 90, g: 0 } }
    const spawnBefore = { position: { x: 0, y: 0, z: 0 }, yaw: 0 }
    const spawnMoved = { position: { x: 10, y: 0, z: 0 }, yaw: 0 }
    const spawnTurned = { position: { x: 0, y: 0, z: 0 }, yaw: 90 }

    assert.equal(
      labelOf(
        createSetEntityAndSpawnTransformRecord([{ index: 3, before: still, after: moved }], spawnBefore, spawnMoved),
      ),
      'Move entity 3 and the player',
    )
    assert.equal(
      labelOf(
        createSetEntityAndSpawnTransformRecord([{ index: 3, before: still, after: turned }], spawnBefore, spawnTurned),
      ),
      'Turn entity 3 and the player',
    )
    assert.equal(
      labelOf(
        createSetEntityAndSpawnTransformRecord(
          [
            { index: 1, before: still, after: turned },
            { index: 2, before: still, after: turned },
          ],
          spawnBefore,
          spawnTurned,
        ),
      ),
      'Turn 2 entities and the player',
    )
  })
})

void describe('createSetEntityPositionRecord', () => {
  void it('sorts the entities by their index, and reads one twice once', () => {
    const record = createSetEntityPositionRecord([
      { index: 3, before: { x: 0, y: 0, z: 0 }, after: { x: 1, y: 2, z: 3 } },
      { index: 1, before: { x: 4, y: 5, z: 6 }, after: { x: 7, y: 8, z: 9 } },
      { index: 3, before: { x: 1, y: 1, z: 1 }, after: { x: 2, y: 2, z: 2 } },
    ])

    assert.deepEqual(record.indices, [1, 3])
    // the first edit of an entity is the one the step keeps, whatever came after it
    assert.deepEqual(record.after, [
      { x: 7, y: 8, z: 9 },
      { x: 1, y: 2, z: 3 },
    ])
    assert.equal(record.version, HISTORY_RECORD_VERSION)
    assert.equal(record.kind, 'setEntityPosition')
  })

  void it('copies the two places, so a later edit of the level does not reach them', () => {
    const before = { x: 100, y: 0, z: 200 }
    const after = { x: 100, y: -40, z: 200 }
    const record = createSetEntityPositionRecord([{ index: 0, before, after }])

    before.x = 0
    after.y = 0

    assert.deepEqual(record.before, [{ x: 100, y: 0, z: 200 }])
    assert.deepEqual(record.after, [{ x: 100, y: -40, z: 200 }])
  })

  void it('writes the number of the entities in the caption', () => {
    const one = createSetEntityPositionRecord([{ index: 3, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 1, z: 0 } }])
    const many = createSetEntityPositionRecord([
      { index: 1, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 1, z: 0 } },
      { index: 2, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 1, z: 0 } },
    ])

    assert.equal(labelOf(one), 'Move entity 3')
    assert.equal(labelOf(many), 'Move 2 entities')
  })
})

void describe('commandOf an entity move', () => {
  void it('writes the place of the entity on apply, and puts it back on revert', () => {
    const { level, entities } = fakeLevel(2, 2)
    const command = commandOf(
      createSetEntityPositionRecord([{ index: 1, before: { x: 1, y: 0, z: 0 }, after: { x: 1, y: 240, z: 0 } }]),
      level,
    )

    assert.notEqual(command, undefined)

    command?.apply()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 240, z: 0 })
    // the entity the step does not hold stays where it was
    assert.deepEqual(entities[0]?.position, { x: 0, y: 0, z: 0 })

    command?.revert()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 0, z: 0 })
  })

  void it('writes the entities of a step together, so one undo takes them all back', () => {
    const { level, entities } = fakeLevel(2, 2)
    const command = commandOf(
      createSetEntityPositionRecord([
        { index: 0, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 50, z: 0 } },
        { index: 1, before: { x: 1, y: 0, z: 0 }, after: { x: 1, y: 60, z: 0 } },
      ]),
      level,
    )

    command?.apply()
    assert.deepEqual(
      entities.map((object) => {
        return object.position.y
      }),
      [50, 60],
    )

    command?.revert()
    assert.deepEqual(
      entities.map((object) => {
        return object.position.y
      }),
      [0, 0],
    )
  })

  void it('gives no command when an entity of the record is not in the level', () => {
    const { level } = fakeLevel(2, 1)
    const record = createSetEntityPositionRecord([
      { index: 4, before: { x: 0, y: 0, z: 0 }, after: { x: 0, y: 1, z: 0 } },
    ])

    assert.equal(commandOf(record, level), undefined)
  })
})

void describe('createSetEntityTransformRecord', () => {
  void it('sorts the entities by their index, reads one twice once, and copies the two poses', () => {
    const before = { position: { x: 1, y: 2, z: 3 }, orientation: { a: 10, b: 20, g: 30 } }
    const after = { position: { x: 4, y: 5, z: 6 }, orientation: { a: 40, b: 50, g: 60 } }
    const record = createSetEntityTransformRecord([
      { index: 3, before, after },
      { index: 1, before: { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }, after },
      { index: 3, before: { position: { x: 9, y: 9, z: 9 }, orientation: { a: 9, b: 9, g: 9 } }, after },
    ])

    assert.deepEqual(record.indices, [1, 3])
    assert.equal(record.kind, 'setEntityTransform')
    assert.equal(record.version, HISTORY_RECORD_VERSION)
    // the first edit of an entity is the one the step keeps, whatever came after it
    assert.deepEqual(record.after[1], { position: { x: 4, y: 5, z: 6 }, orientation: { a: 40, b: 50, g: 60 } })

    before.position.x = 100
    after.orientation.b = 200

    assert.deepEqual(record.before[1], { position: { x: 1, y: 2, z: 3 }, orientation: { a: 10, b: 20, g: 30 } })
    assert.deepEqual(record.after[1], { position: { x: 4, y: 5, z: 6 }, orientation: { a: 40, b: 50, g: 60 } })
  })

  void it('writes the verb and the number of the entities in the caption', () => {
    const still = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }
    const turned = { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 90, g: 0 } }
    const moved = { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } }

    assert.equal(labelOf(createSetEntityTransformRecord([{ index: 3, before: still, after: turned }])), 'Turn entity 3')
    assert.equal(labelOf(createSetEntityTransformRecord([{ index: 3, before: still, after: moved }])), 'Move entity 3')
    assert.equal(
      labelOf(
        createSetEntityTransformRecord([
          { index: 1, before: still, after: turned },
          { index: 2, before: still, after: turned },
        ]),
      ),
      'Turn 2 entities',
    )

    // a turn of a group around its center moves the places of the entities too, and it is still a turn
    const groupTurned = { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 90, g: 0 } }

    assert.equal(
      labelOf(
        createSetEntityTransformRecord([
          { index: 1, before: still, after: groupTurned },
          { index: 2, before: still, after: groupTurned },
        ]),
      ),
      'Turn 2 entities',
    )

    assert.equal(
      labelOf(
        createSetEntityTransformRecord([
          { index: 1, before: still, after: moved },
          { index: 2, before: still, after: moved },
        ]),
      ),
      'Move 2 entities',
    )
  })
})

void describe('commandOf an entity transform', () => {
  void it('writes the place and the angles on apply, and puts them back on revert', () => {
    const { level, entities } = fakeLevel(2, 2)
    const command = commandOf(
      createSetEntityTransformRecord([
        {
          index: 1,
          before: { position: { x: 1, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
          after: { position: { x: 1, y: 240, z: 0 }, orientation: { a: 10, b: 90, g: 20 } },
        },
      ]),
      level,
    )

    assert.notEqual(command, undefined)

    command?.apply()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 240, z: 0 })
    assert.deepEqual(entities[1]?.orientation, { a: 10, b: 90, g: 20 })
    // the entity the step does not hold stays where it was
    assert.deepEqual(entities[0]?.position, { x: 0, y: 0, z: 0 })
    assert.deepEqual(entities[0]?.orientation, { a: 0, b: 0, g: 0 })

    command?.revert()
    assert.deepEqual(entities[1]?.position, { x: 1, y: 0, z: 0 })
    assert.deepEqual(entities[1]?.orientation, { a: 0, b: 0, g: 0 })
  })

  void it('gives no command when an entity of the record is not in the level', () => {
    const { level } = fakeLevel(2, 1)
    const record = createSetEntityTransformRecord([
      {
        index: 4,
        before: { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
        after: { position: { x: 0, y: 1, z: 0 }, orientation: { a: 0, b: 0, g: 0 } },
      },
    ])

    assert.equal(commandOf(record, level), undefined)
  })
})
