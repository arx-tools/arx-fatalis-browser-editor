import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxInteractiveObject } from 'arx-convert/types'
import { categoryOf, entityKindOf, entityNameOf } from '../../../src/generator/arxMap/entityNames.ts'

/**
 * An interactive object of the test, of the fields the name needs.
 *
 * @param name The path of the object in the DLF.
 * @param identifier The number of the object in the game.
 *
 * @returns The object, at the origin of the level and without a turn: only its name and its number matter.
 */
function objectOf(name: string, identifier: number): ArxInteractiveObject {
  return {
    name,
    identifier,
    position: { x: 0, y: 0, z: 0 },
    orientation: { a: 0, b: 0, g: 0 },
  }
}

void describe('categoryOf', () => {
  void it('reads the first segment of the name', () => {
    assert.strictEqual(categoryOf('fix_inter/light_door'), 'fix_inter')
    assert.strictEqual(categoryOf('items/provisions/pie'), 'items')
    assert.strictEqual(categoryOf('npc/goblin_base'), 'npc')
  })

  void it('has no category for a name the game does not use', () => {
    // the game works with the five folders, so a name outside them is not an entity the list can place
    assert.strictEqual(categoryOf('weird/thing'), undefined)
    assert.strictEqual(categoryOf('light_door'), undefined)
  })
})

void describe('entityKindOf', () => {
  void it('keeps the last segment of a deep name', () => {
    assert.strictEqual(entityKindOf('items/provisions/pie'), 'pie')
  })

  void it('drops the asl a name carries', () => {
    assert.strictEqual(entityKindOf('items/flour_bag.asl'), 'flour_bag')
  })
})

void describe('entityNameOf', () => {
  void it('names an entity the way the game does, with the identifier on four digits', () => {
    assert.strictEqual(entityNameOf(objectOf('system/marker', 17)), 'marker_0017')
  })

  void it('drops the asl of the name', () => {
    assert.strictEqual(entityNameOf(objectOf('items/flour_bag.asl', 3)), 'flour_bag_0003')
  })
})
