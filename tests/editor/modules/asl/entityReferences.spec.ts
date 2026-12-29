import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxMap } from '../../../../src/generator/ArxMap.ts'
import { entityReferenceAtOf, entityReferencesOf } from '../../../../src/editor/modules/asl/entityReferences.ts'

/**
 * Builds a level with the interactive objects the reference reader reads.
 *
 * @param objects The name and identifier pairs of the objects.
 *
 * @returns A level with those entities.
 */
function mapWith(objects: ReadonlyArray<readonly [string, number]>): ArxMap {
  return {
    dlf: {
      interactiveObjects: objects.map(([name, identifier]) => {
        return {
          name,
          identifier,
          position: { x: 0, y: 0, z: 0 },
          orientation: { a: 0, b: 0, g: 0 },
        }
      }),
    },
  } as unknown as ArxMap
}

void describe('entityReferencesOf', () => {
  void it('reads the instance names of the level and the player, without case', () => {
    const references = entityReferencesOf(
      mapWith([
        ['npc/human_base', 82],
        ['fix_inter/light_door', 113],
      ]),
    )

    assert.deepStrictEqual(references.get('human_base_0082'), {
      kind: 'entity',
      index: 0,
      name: 'human_base_0082',
    })
    assert.deepStrictEqual(references.get('light_door_0113'), {
      kind: 'entity',
      index: 1,
      name: 'light_door_0113',
    })
    assert.deepStrictEqual(references.get('player'), { kind: 'player', name: 'player' })
  })

  void it('keeps the first entity when the same name stands in the level more than once', () => {
    const references = entityReferencesOf(
      mapWith([
        ['npc/human_base', 82],
        ['npc/human_base', 82],
      ]),
    )

    assert.deepStrictEqual(references.get('human_base_0082'), {
      kind: 'entity',
      index: 0,
      name: 'human_base_0082',
    })
  })

  void it('has no references without a level', () => {
    assert.strictEqual(entityReferencesOf(undefined).size, 0)
  })
})

void describe('entityReferenceAtOf', () => {
  const source = `ON INIT {
  SENDEVENT CUSTOM human_base_0082 "OK"
  // human_base_0081
  HEROSAY "human_base_0080 player"
  SENDEVENT CUSTOM player "OK"
}
`

  void it('reads a plain entity name with its range', () => {
    const at = source.indexOf('human_base_0082')
    const reference = entityReferenceAtOf(source, at + 3)

    assert.deepStrictEqual(reference, {
      name: 'human_base_0082',
      from: at,
      to: at + 'human_base_0082'.length,
    })
  })

  void it('reads the player word as a reference too', () => {
    const at = source.indexOf('player', source.indexOf('SENDEVENT CUSTOM player'))

    assert.strictEqual(entityReferenceAtOf(source, at)?.name, 'player')
  })

  void it('leaves commands, comments and strings alone', () => {
    assert.strictEqual(entityReferenceAtOf(source, source.indexOf('SENDEVENT')), undefined)
    assert.strictEqual(entityReferenceAtOf(source, source.indexOf('// human_base_0081') + 5), undefined)
    assert.strictEqual(entityReferenceAtOf(source, source.indexOf('"human_base_0080') + 3), undefined)
  })

  void it('reads the quoted entity name of INVENTORY ADD_FROM_SCENE', () => {
    const inventory = '  INVENTORY ADD_FROM_SCENE "note_0020"\n'
    const at = inventory.indexOf('note_0020')

    assert.deepStrictEqual(entityReferenceAtOf(inventory, at), {
      name: 'note_0020',
      from: at,
      to: at + 'note_0020'.length,
    })
  })

  void it('leaves the string of another inventory command alone', () => {
    const inventory = '  INVENTORY ADD "note_0020"\n'

    assert.strictEqual(entityReferenceAtOf(inventory, inventory.indexOf('note_0020')), undefined)
  })
})
