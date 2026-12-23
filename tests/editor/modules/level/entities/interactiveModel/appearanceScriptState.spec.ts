import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxInteractiveObject } from 'arx-convert/types'
import {
  appearanceOfScriptsOf,
  type EntityAppearance,
} from '../../../../../../src/editor/modules/level/entities/interactiveModel/appearance.ts'
import type {
  AppearanceEntityFacts,
  AppearanceSystemValue,
  AppearanceWorld,
} from '../../../../../../src/editor/modules/level/entities/interactiveModel/appearanceWorld.ts'

/**
 * The model of the human base, without a tweak.
 */
const HUMAN_BASE = 'graph/obj3d/interactive/npc/human_base/human_base.ftl'

/**
 * The tweak folder of the human base.
 */
const HUMAN_TWEAKS = 'graph/obj3d/interactive/npc/human_base/tweaks'

/**
 * The model of the human female base.
 */
const FEMALE_BASE = 'graph/obj3d/interactive/npc/human_female_base/human_female_base.ftl'

/**
 * The tweak folder of the human female base.
 */
const FEMALE_TWEAKS = 'graph/obj3d/interactive/npc/human_female_base/tweaks'

/**
 * An entity of the tests.
 *
 * @param name The name of the entity in the DLF.
 * @param identifier The identifier of the entity in the DLF.
 * @param position The position of the entity in the level.
 * @param yaw The yaw of the entity in degrees.
 *
 * @returns The entity the scripts run for.
 */
function entityOf(
  name = 'npc/human_base',
  identifier = 1,
  position?: ArxInteractiveObject['position'],
  yaw = 0,
): Pick<ArxInteractiveObject, 'name' | 'identifier' | 'position' | 'orientation'> {
  return { name, identifier, position: position ?? { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: yaw, g: 0 } }
}

/**
 * A world of the tests, with the entities of the lookup.
 *
 * @param entities The facts of the other entities, keyed by their id.
 * @param extra The sender, the parameters, the current entity and the system variable provider.
 *
 * @returns The world the scripts of the test read.
 */
function worldOf(
  entities: Readonly<Record<string, AppearanceEntityFacts>> = {},
  extra: Omit<AppearanceWorld, 'entityOf'> = {},
): AppearanceWorld {
  return {
    entityOf: (id): AppearanceEntityFacts | undefined => {
      return entities[id]
    },
    ...extra,
  }
}

/**
 * Runs an instance script of the human base.
 *
 * @param script The text of the instance script.
 * @param world The world of the events, when the test has one.
 * @param entity The entity of the script.
 *
 * @returns The appearance the script leaves.
 */
function appearanceOf(script: string, world?: AppearanceWorld, entity = entityOf()): EntityAppearance {
  return appearanceOfScriptsOf(entity, { instance: script }, world)
}

/**
 * Reads the parts of the partial tweaks of an appearance.
 *
 * @param appearance The appearance whose partial tweaks are read.
 *
 * @returns The parts of each partial tweak, in order.
 */
function partsOf(appearance: EntityAppearance): ReadonlyArray<readonly string[]> {
  return appearance.partialTweaks.map((tweak) => {
    return tweak.parts
  })
}

/**
 * The state of an appearance back at the model of the entity, without partial tweaks or skins.
 */
const RESTORED = { modelPath: HUMAN_BASE, parts: [], textures: [] }

/**
 * Reads the state of an appearance that should be restored.
 *
 * @param appearance The appearance to read.
 *
 * @returns The model, the partial tweak parts and the texture swaps.
 */
function restoredStateOf(appearance: EntityAppearance): {
  readonly modelPath: string
  readonly parts: ReadonlyArray<readonly string[]>
  readonly textures: ReadonlyArray<readonly [string, string]>
} {
  return {
    modelPath: appearance.modelPath,
    parts: partsOf(appearance),
    textures: [...appearance.textureReplacements],
  }
}

void describe('appearanceOfScriptsOf typed system variables and event context', () => {
  void it('reads the default values and types of the first-load system variables', () => {
    const script = [
      'on game_ready {',
      '  IF (^TARGET == NONE) TWEAK HEAD "target"',
      '  IF (^SENDER == NONE) TWEAK TORSO "sender"',
      '  IF (^$PARAM1 == "") TWEAK LEGS "param1"',
      '  IF (^&PARAM2 == 0) TWEAK SKIN "a" "b"',
      '  IF (^#PARAM3 == 0) TWEAK SKIN "c" "d"',
      '  IF (^FOCAL == 0) TWEAK SKIN "e" "f"',
      '  IF (^LIFE == 0) TWEAK SKIN "g" "h"',
      '  IF (^GORE == 1) TWEAK SKIN "i" "j"',
      '  IF (^DEMO == 0) TWEAK SKIN "k" "l"',
      '  IF (^ME == HUMAN_BASE_0001) TWEAK SKIN "m" "n"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script)

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual(
      [...appearance.textureReplacements],
      [
        ['a', 'b'],
        ['c', 'd'],
        ['e', 'f'],
        ['g', 'h'],
        ['i', 'j'],
        ['k', 'l'],
        ['m', 'n'],
      ],
    )
  })

  void it('reads the sender and the parameters of an event with their types', () => {
    const world = worldOf(
      {},
      {
        sender: 'marker_0001',
        parameters: ['marker_0001', '3.5', '7.9'],
      },
    )
    const script = [
      'on game_ready {',
      '  IF (^SENDER == MARKER_0001) TWEAK HEAD "sender"',
      '  IF (^SENDER != PLAYER) TWEAK TORSO "not-player"',
      '  IF (^$PARAM1 == MARKER_0001) TWEAK LEGS "text"',
      '  IF (^&PARAM2 == 3.5) TWEAK SKIN "a" "b"',
      '  IF (^#PARAM3 == 7) TWEAK SKIN "c" "d"',
      '  IF (^$PARAM2 == "3.5") TWEAK SKIN "e" "f"',
      '  IF (^#PARAM2 == 3) TWEAK SKIN "g" "h"',
      '  IF (^&PARAM3 == 7.9) TWEAK SKIN "i" "j"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script, world)

    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual(
      [...appearance.textureReplacements],
      [
        ['a', 'b'],
        ['c', 'd'],
        ['e', 'f'],
        ['g', 'h'],
        ['i', 'j'],
      ],
    )
  })

  void it('tracks SETTARGET in ^TARGET, compares it as text and keeps the state across events', () => {
    const world = worldOf({ marker_0001: {}, marker_0002: {} }, { sender: 'marker_0001' })
    const script = [
      'on init {',
      '  SETTARGET MARKER_0001',
      '  ACCEPT',
      '}',
      'on game_ready {',
      '  IF (^TARGET == MARKER_0001) TWEAK HEAD "init"',
      '  IF (^TARGET == 0) TWEAK ALL "bad-text"',
      '  IF (0 == ^TARGET) TWEAK ALL "bad-number"',
      '  SETTARGET -a OBJECT MARKER_0002',
      '  IF (^TARGET == MARKER_0002) TWEAK TORSO "object"',
      '  SETTARGET PLAYER',
      '  IF (^TARGET == PLAYER) TWEAK LEGS "player"',
      '  SETTARGET SELF',
      '  IF (^TARGET == HUMAN_BASE_0001) TWEAK SKIN "a" "b"',
      '  SETTARGET NONE',
      '  IF (^TARGET == NONE) TWEAK SKIN "c" "d"',
      '  SETTARGET PATH',
      '  IF (^TARGET == NONE) TWEAK SKIN "e" "f"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script, world)

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual(
      [...appearance.textureReplacements],
      [
        ['a', 'b'],
        ['c', 'd'],
        ['e', 'f'],
      ],
    )
  })

  void it('keeps the old target on an unknown id and resolves targets through variables and the sender', () => {
    const world = worldOf({ marker_0001: {}, marker_0002: {} }, { sender: 'marker_0001' })
    const script = [
      'on game_ready {',
      '  SETTARGET MARKER_0001',
      '  SETTARGET MISSING_9999',
      '  IF (^TARGET == MARKER_0001) TWEAK HEAD "kept"',
      '  SET $target "marker_0002"',
      '  SETTARGET ~$target~',
      '  IF (^TARGET == MARKER_0002) TWEAK TORSO "interpolated"',
      '  SETTARGET ^SENDER',
      '  IF (^TARGET == MARKER_0001) TWEAK LEGS "sender"',
      '  SETTARGET NONE',
      '  SETTARGET NODE MARKER_0002',
      '  IF (^TARGET == NONE) TWEAK SKIN "a" "b"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script, world)

    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual([...appearance.textureReplacements], [['a', 'b']])
  })

  void it('reads the typed system variables into the script variables of each kind', () => {
    const world = worldOf(
      { marker_0001: {} },
      {
        sender: 'marker_0001',
        parameters: ['marker_0001', '3.5', '7.9'],
      },
    )
    const script = [
      'on init {',
      '  SETTARGET MARKER_0001',
      '  SET $t ^TARGET',
      '  IF ($t == MARKER_0001) TWEAK HEAD "text-target"',
      '  SET #n ^TARGET',
      '  IF (#n == 0) TWEAK TORSO "number-target"',
      '  SET &f ^&PARAM2',
      '  IF (&f == 3.5) TWEAK LEGS "float-param"',
      '  SET $s ^#PARAM3',
      '  IF ($s == "7") TWEAK SKIN "a" "b"',
      '  SET $sender ^SENDER',
      '  IF ($sender == MARKER_0001) TWEAK SKIN "c" "d"',
      '  SET #p ^#PARAM2',
      '  IF (#p == 3) TWEAK SKIN "e" "f"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script, world)

    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual(
      [...appearance.textureReplacements],
      [
        ['a', 'b'],
        ['c', 'd'],
        ['e', 'f'],
      ],
    )
  })

  void it('reads an optional provider for the other runtime system variables', () => {
    const values: Readonly<Record<string, AppearanceSystemValue>> = {
      class: { type: 'text', value: 'human_villager' },
      focal: { type: 'number', value: 350 },
      life: { type: 'number', value: 80 },
      player_attribute_strength: { type: 'number', value: 12, integer: true },
    }
    const world: AppearanceWorld = {
      systemVariableOf: (name) => {
        return values[name]
      },
    }
    const script = [
      'on game_ready {',
      '  IF (^FOCAL == 350) TWEAK HEAD "focal"',
      '  IF (^LIFE == 80) TWEAK TORSO "life"',
      '  IF (^PLAYER_ATTRIBUTE_STRENGTH == 12) TWEAK LEGS "strength"',
      '  IF (^CLASS == "human_villager") TWEAK SKIN "a" "b"',
      '  IF (^NOT_A_VARIABLE == 0) TWEAK SKIN "c" "d"',
      '  IF (^$param4 == 0) TWEAK SKIN "e" "f"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script, world)

    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual(
      [...appearance.textureReplacements],
      [
        ['a', 'b'],
        ['c', 'd'],
        ['e', 'f'],
      ],
    )
  })

  void it('seeds the groups, the types and the target from the facts of the current entity, preferring self', () => {
    const ownEntityWorld = worldOf({
      human_base_0001: { groups: ['undead'], types: ['ring'], target: 'marker_0002' },
    })
    const selfWorld = worldOf(
      {
        human_base_0001: { groups: ['food'], types: ['weapon'], target: 'marker_0001' },
      },
      {
        self: { groups: ['undead'], types: ['ring'], target: 'marker_0002' },
      },
    )
    const script = [
      'on game_ready {',
      '  IF (SELF ISGROUP UNDEAD) TWEAK HEAD "group"',
      '  IF (SELF ISGROUP FOOD) TWEAK ALL "bad-group"',
      '  IF (SELF ISTYPE RING) TWEAK TORSO "type"',
      '  IF (SELF ISTYPE WEAPON) TWEAK ALL "bad-type"',
      '  IF (^TARGET == MARKER_0002) TWEAK LEGS "target"',
      '  IF (^TARGET == MARKER_0001) TWEAK ALL "bad-target"',
      '  ACCEPT',
      '}',
    ].join('\n')
    const ownAppearance = appearanceOf(script, ownEntityWorld)
    const selfAppearance = appearanceOf(script, selfWorld)

    assert.equal(ownAppearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(ownAppearance), [['head'], ['torso'], ['legs']])
    assert.equal(selfAppearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(selfAppearance), [['head'], ['torso'], ['legs']])
  })
})

void describe('appearanceOfScriptsOf groups and object types', () => {
  void it('matches ISGROUP and !ISGROUP against the current groups across events', () => {
    const main = [
      'on game_ready {',
      '  IF (SELF ISGROUP UNDEAD) TWEAK HEAD "undead"',
      '  IF (SELF !ISGROUP UNDEAD) TWEAK ALL "bad-negated"',
      '  SETGROUP -r UNDEAD',
      '  IF (SELF !ISGROUP UNDEAD) TWEAK TORSO "removed"',
      '  IF (SELF ISGROUP UNDEAD) TWEAK ALL "bad-still"',
      '  SET £group "Kingdom"',
      '  SETGROUP £group',
      '  IF (SELF ISGROUP "kingdom") TWEAK LEGS "kingdom"',
      '  ACCEPT',
      '}',
    ].join('\n')
    const instance = ['on init {', '  SET_GROUP UNDEAD', '  ACCEPT', '}'].join('\n')

    const appearance = appearanceOfScriptsOf(entityOf(), { main, instance })

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
  })

  void it('answers both ISGROUP forms false for a missing entity and reads another entity from the world', () => {
    const world = worldOf(
      {
        marker_0001: { groups: ['undead', 'food'] },
        player: { groups: ['undead'] },
      },
      { parameters: ['marker_0001'] },
    )
    const script = [
      'on game_ready {',
      '  IF (marker_9999 ISGROUP undead) TWEAK ALL "bad-missing"',
      '  IF (marker_9999 !ISGROUP undead) TWEAK ALL "bad-negated"',
      '  IF (marker_0001 ISGROUP undead) TWEAK HEAD "other"',
      '  IF (marker_0001 !ISGROUP undead) TWEAK ALL "bad-other"',
      '  IF (marker_0001 !ISGROUP food) TWEAK ALL "bad-food"',
      '  IF (marker_0001 ISGROUP FOOD) TWEAK TORSO "other-food"',
      '  IF (^$PARAM1 ISGROUP FOOD) TWEAK LEGS "parameter"',
      '  IF (player ISGROUP undead) TWEAK SKIN "a" "b"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script, world)

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual([...appearance.textureReplacements], [['a', 'b']])
  })

  void it('matches ISTYPE on the first letter of the type and removes flags with -r', () => {
    const script = [
      'on init {',
      '  SETOBJECTTYPE WEAPON',
      '  SETOBJECTTYPE 1H',
      '  ACCEPT',
      '}',
      'on game_ready {',
      '  IF (SELF ISTYPE WEAPON) TWEAK HEAD "weapon"',
      '  IF (SELF ISTYPE 1H) TWEAK TORSO "one-hand"',
      '  IF (SELF ISTYPE BLADE) TWEAK ALL "bad-bow"',
      '  IF (SELF ISTYPE RING) TWEAK ALL "bad-ring"',
      '  IF (SELF ISTYPE UNKNOWN) TWEAK ALL "bad-unknown"',
      '  SETOBJECTTYPE -r WEAPON',
      '  IF (SELF ISTYPE WEAPON) TWEAK ALL "bad-removed"',
      '  IF (SELF ISTYPE 1H) TWEAK LEGS "still-one-hand"',
      '  SETOBJECTTYPE BOW',
      '  IF (SELF ISTYPE BLADE) TWEAK SKIN "a" "b"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script)

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual([...appearance.textureReplacements], [['a', 'b']])
  })

  void it('reads the type names and the type flags of another entity from the world', () => {
    const world = worldOf({
      marker_0001: { types: ['ring'] },
      marker_0002: { typeFlags: 1 << 1 },
    })
    const script = [
      'on game_ready {',
      '  IF (marker_0001 ISTYPE RING) TWEAK HEAD "ring"',
      '  IF (marker_0001 ISTYPE WEAPON) TWEAK ALL "bad-weapon"',
      '  IF (marker_0002 ISTYPE DAGGER) TWEAK TORSO "dagger"',
      '  IF (ghost ISTYPE RING) TWEAK ALL "bad-missing"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script, world)

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head'], ['torso']])
  })

  void it('runs a text-only operator on numbers with the warning truth of the engine', () => {
    const script = [
      'on game_ready {',
      '  SET #one 1',
      '  IF (#one ISGROUP undead) TWEAK HEAD "group"',
      '  IF (#one ISTYPE weapon) TWEAK TORSO "type"',
      '  IF (#one == 1) TWEAK LEGS "equal"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script)

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
  })
})

void describe('appearanceOfScriptsOf IFEXISTINTERNAL and IFVISIBLE', () => {
  void it('runs IFEXISTINTERNAL for the special handles, the current id and the world, and skips a missing id', () => {
    const world = worldOf({ marker_0001: {} })
    const script = [
      'on game_ready {',
      '  IFEXISTINTERNAL SELF TWEAK HEAD "self"',
      '  IFEXISTINTERNAL ME TWEAK TORSO "me"',
      '  IFEXISTINTERNAL PLAYER TWEAK LEGS "player"',
      '  IFEXISTINTERNAL HUMAN_BASE_0001 TWEAK SKIN "a" "b"',
      '  IFEXISTINTERNAL MARKER_0001 TWEAK SKIN "c" "d"',
      '  IFEXISTINTERNAL ("MIRROR1") {',
      '    TWEAK ALL "bad-mirror"',
      '  }',
      '  ELSE {',
      '    TWEAK SKIN "e" "f"',
      '  }',
      '  IFEXISTINTERNAL NONE TWEAK ALL "bad-none"',
      '  IFEXISTINTERNAL GHOST TWEAK ALL "bad-ghost"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script, world)

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual(
      [...appearance.textureReplacements],
      [
        ['a', 'b'],
        ['c', 'd'],
        ['e', 'f'],
      ],
    )
  })

  void it('tests the distance, the cone and the self target of IFVISIBLE', () => {
    const world = worldOf({
      ahead: { position: { x: 0, y: 0, z: 1000 } },
      edge: { position: { x: 0, y: 0, z: 20_000 } },
      inside: { position: { x: -999.8474, y: 0, z: 17.452 } },
      boundary: { position: { x: -1000, y: 0, z: 0 } },
      right: { position: { x: 1000, y: 0, z: 0 } },
      behind: { position: { x: 0, y: 0, z: -1000 } },
      far: { position: { x: 0, y: 0, z: 20_001 } },
      high: { position: { x: 0, y: 20_001, z: 0 } },
      player: { position: { x: 0, y: 0, z: 500 } },
    })
    const script = [
      'on game_ready {',
      '  IFVISIBLE AHEAD TWEAK HEAD "ahead"',
      '  IFVISIBLE EDGE TWEAK TORSO "edge"',
      '  IFVISIBLE INSIDE TWEAK LEGS "inside"',
      '  IFVISIBLE RIGHT TWEAK ALL "bad-right"',
      '  IFVISIBLE BEHIND TWEAK ALL "bad-behind"',
      '  IFVISIBLE FAR TWEAK ALL "bad-far"',
      '  IFVISIBLE HIGH TWEAK ALL "bad-high"',
      '  IFVISIBLE BOUNDARY TWEAK ALL "bad-boundary"',
      '  IFVISIBLE SELF TWEAK ALL "bad-self"',
      '  IFVISIBLE PLAYER TWEAK SKIN "a" "b"',
      '  IFVISIBLE MISSING TWEAK ALL "bad-missing"',
      '  ACCEPT',
      '}',
    ].join('\n')

    const appearance = appearanceOf(script, world)

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head'], ['torso'], ['legs']])
    assert.deepEqual([...appearance.textureReplacements], [['a', 'b']])
  })

  void it("keeps the engine's non-wrapping cone at a yaw near 360", () => {
    const world = worldOf({
      wrapped: { position: { x: -173.648, y: 0, z: 984.808 } },
      visible: { position: { x: 1000, y: 0, z: 577.35 } },
    })
    const script = [
      'on game_ready {',
      '  IFVISIBLE WRAPPED TWEAK ALL "bad-wrap"',
      '  IFVISIBLE VISIBLE TWEAK HEAD "visible"',
      '  ACCEPT',
      '}',
    ].join('\n')
    const entity = entityOf('npc/human_base', 1, { x: 0, y: 0, z: 0 }, 350)

    const appearance = appearanceOf(script, world, entity)

    assert.equal(appearance.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(appearance), [['head']])
  })
})

void describe('appearanceOfScriptsOf TWEAK REMOVE, tweaky and ICON', () => {
  // ARX 1.2.1's EERIE_MESH_TWEAK_Do misses the empty path of REMOVE on its file guard, so the engine restore is dead
  // in practice. The ticket asks for the tweaky restore, so the editor follows the ticket intent; the guard is documented
  // in tweakCommandOf.
  void it('restores the model before the first geometric tweak, and ignores REMOVE when there is no backup', () => {
    const allThenRemove = appearanceOf(
      ['on initend {', '  TWEAK ALL "human_chainmail"', '  TWEAK REMOVE', '  ACCEPT', '}'].join('\n'),
    )
    const headThenRemove = appearanceOf(
      ['on initend {', '  TWEAK HEAD "human_villager_head2"', '  TWEAK REMOVE', '  ACCEPT', '}'].join('\n'),
    )
    const noBackup = appearanceOf(
      ['on initend {', '  TWEAK HEAD "human_villager_head2"', '  TWEAK REMOVE', '  TWEAK REMOVE', '  ACCEPT', '}'].join(
        '\n',
      ),
    )
    const acrossEvents = appearanceOf(
      [
        'on initend {',
        '  TWEAK HEAD "human_villager_head2"',
        '  ACCEPT',
        '}',
        'on game_ready {',
        '  TWEAK REMOVE',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )
    const onlyRemove = appearanceOf(['on initend {', '  TWEAK REMOVE', '  ACCEPT', '}'].join('\n'))

    assert.deepEqual(restoredStateOf(allThenRemove), RESTORED)
    assert.deepEqual(restoredStateOf(headThenRemove), RESTORED)
    assert.deepEqual(restoredStateOf(noBackup), RESTORED)
    assert.deepEqual(restoredStateOf(acrossEvents), RESTORED)
    assert.deepEqual(restoredStateOf(onlyRemove), RESTORED)
  })

  void it('restores the mesh before the first tweak, even after more tweaks and a second TWEAK ALL', () => {
    const oneLine = appearanceOf(
      [
        'on initend {',
        '  TWEAK HEAD "human_villager_head2" TWEAK TORSO "human_villager_chest2"',
        '  TWEAK REMOVE',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )
    const secondAll = appearanceOf(
      [
        'on initend {',
        '  TWEAK ALL "human_chainmail"',
        '  TWEAK ALL "human_female_villager"',
        '  TWEAK REMOVE',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )

    assert.deepEqual(restoredStateOf(oneLine), RESTORED)
    assert.deepEqual(restoredStateOf(secondAll), RESTORED)
  })

  void it('restores the texture swaps of the backup and drops the ones of a later tweak', () => {
    const beforeAndAfter = appearanceOf(
      [
        'on initend {',
        '  TWEAK SKIN "npc_human_base_hero_head" "before_head"',
        '  TWEAK HEAD "human_villager_head2"',
        '  TWEAK SKIN "npc_human_base_hero_head" "after_head"',
        '  TWEAK REMOVE',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )
    const afterOnly = appearanceOf(
      [
        'on initend {',
        '  TWEAK HEAD "human_villager_head2"',
        '  TWEAK SKIN "npc_human_base_hero_head" "after_head"',
        '  TWEAK REMOVE',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )

    assert.equal(beforeAndAfter.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(beforeAndAfter), [])
    assert.deepEqual([...beforeAndAfter.textureReplacements], [['npc_human_base_hero_head', 'before_head']])
    assert.equal(afterOnly.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(afterOnly), [])
    assert.deepEqual([...afterOnly.textureReplacements], [])
  })

  void it('keeps the USE_MESH path outside the backup and restores the old mesh', () => {
    const useBefore = appearanceOf(
      [
        'on initend {',
        '  USE_MESH "human_female_base\\\\human_female_base.teo"',
        '  TWEAK HEAD "human_villager_head2"',
        '  TWEAK REMOVE',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )
    const useAfter = appearanceOf(
      [
        'on initend {',
        '  TWEAK HEAD "human_villager_head2"',
        '  USE_MESH "human_female_base\\\\human_female_base.teo"',
        '  TWEAK REMOVE',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )
    const useWithoutTweak = appearanceOf(
      [
        'on initend {',
        '  USE_MESH "human_female_base\\\\human_female_base.teo"',
        '  TWEAK REMOVE',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )
    const geometryAfterRestore = appearanceOf(
      [
        'on initend {',
        '  TWEAK HEAD "human_villager_head2"',
        '  USE_MESH "human_female_base\\\\human_female_base.teo"',
        '  TWEAK REMOVE',
        '  TWEAK TORSO "human_villager_chest2"',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )

    assert.equal(useBefore.modelPath, FEMALE_BASE)
    assert.deepEqual(partsOf(useBefore), [])
    assert.equal(useAfter.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(useAfter), [])
    assert.equal(useWithoutTweak.modelPath, FEMALE_BASE)
    assert.deepEqual(partsOf(useWithoutTweak), [])
    assert.equal(geometryAfterRestore.modelPath, HUMAN_BASE)
    assert.deepEqual(geometryAfterRestore.partialTweaks, [
      {
        parts: ['torso'],
        modelPath: `${FEMALE_TWEAKS}/human_villager_chest2.ftl`,
      },
    ])
  })

  void it('consumes the icon argument without changing the mesh, the partials or the skins', () => {
    const spaced = appearanceOf(
      [
        'on initend {',
        '  TWEAK ALL "human_chainmail"',
        '  TWEAK ICON "some icon with spaces"',
        '  TWEAK HEAD "human_villager_head2"',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )
    const sameLine = appearanceOf(
      ['on initend {', '  TWEAK ICON "some_icon" TWEAK HEAD "human_villager_head2"', '  ACCEPT', '}'].join('\n'),
    )
    const interpolated = appearanceOf(
      [
        'on initend {',
        '  SET £rune "aam"',
        '  TWEAK ICON rune_~£rune~[icon]',
        '  TWEAK HEAD "human_villager_head2"',
        '  ACCEPT',
        '}',
      ].join('\n'),
    )

    assert.equal(spaced.modelPath, `${HUMAN_TWEAKS}/human_chainmail.ftl`)
    assert.deepEqual(partsOf(spaced), [['head']])
    assert.deepEqual([...spaced.textureReplacements], [])
    assert.equal(sameLine.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(sameLine), [['head']])
    assert.equal(interpolated.modelPath, HUMAN_BASE)
    assert.deepEqual(partsOf(interpolated), [['head']])
  })
})
