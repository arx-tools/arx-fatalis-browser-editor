import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { appearanceOfScriptsOf } from '../../../../../../src/editor/modules/level/entities/interactiveModel/appearance.ts'

/**
 * An entity of the tests.
 *
 * @param name The name of the entity in the DLF.
 * @param identifier The identifier of the entity in the DLF.
 *
 * @returns The entity the scripts run for.
 */
function entityOf(name: string, identifier = 1): { readonly name: string; readonly identifier: number } {
  return { name, identifier }
}

void describe('appearanceOfScriptsOf', () => {
  void it('reads a usemesh without underscores from the ON LOAD of the instance script', () => {
    // the GoblinVeryLightDoor prefab of arx-level-generator writes `usemesh` without the underscore
    const instance = [
      'on init {',
      '  set §open 0',
      '  set §unlock 1',
      '  set §lockpickability 100',
      '  set £type "light_door"',
      '  set £key "none"',
      '  accept',
      '}',
      'on load {',
      'usemesh "door_goblin_light_very/door_goblin_light_very.teo"',
      '  accept',
      '}',
    ].join('\n')

    const appearance = appearanceOfScriptsOf(entityOf('fix_inter/light_door'), {
      instance,
    })

    assert.equal(
      appearance.modelPath,
      'graph/obj3d/interactive/fix_inter/door_goblin_light_very/door_goblin_light_very.ftl',
    )
    assert.deepEqual([...appearance.textureReplacements], [])
    assert.deepEqual([...appearance.partialTweaks], [])
    assert.equal(appearance.scale, 1)
    assert.equal(appearance.opacity, 1)
    assert.equal(appearance.hidden, false)
  })

  void it('reads USE_MESH, use_mesh and usemesh as one command', () => {
    const modelPaths = ['USE_MESH', 'use_mesh', 'usemesh'].map((command) => {
      return appearanceOfScriptsOf(entityOf('fix_inter/light_door'), {
        instance: `on load {\n  ${command} "door_goblin_light_very\\\\door_goblin_light_very.teo"\n  accept\n}`,
      }).modelPath
    })

    assert.deepEqual(modelPaths, [
      'graph/obj3d/interactive/fix_inter/door_goblin_light_very/door_goblin_light_very.ftl',
      'graph/obj3d/interactive/fix_inter/door_goblin_light_very/door_goblin_light_very.ftl',
      'graph/obj3d/interactive/fix_inter/door_goblin_light_very/door_goblin_light_very.ftl',
    ])
  })

  void it('runs the ON LOAD of the instance script before the one of the main script', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      main: 'on load {\n  USE_MESH "human_king\\human_king.teo"\n  accept\n}',
      instance: 'on load {\n  USE_MESH "human_female_base\\human_female_base.teo"\n  accept\n}',
    })

    assert.equal(appearance.modelPath, 'graph/obj3d/interactive/npc/human_king/human_king.ftl')
  })

  void it('runs the ON INITEND of the main script before the one of the instance script', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      main: 'on initend {\n  TWEAK ALL "human_chainmail"\n  accept\n}',
      instance: 'on initend {\n  TWEAK ALL "human_female_villager"\n  accept\n}',
    })

    assert.equal(appearance.modelPath, 'graph/obj3d/interactive/npc/human_base/tweaks/human_female_villager.ftl')
  })

  void it('applies the TWEAK ALL and the TWEAK SKIN of the human_base_0139 instance script', () => {
    const main = [
      'on initend {',
      '  IF (£type ISCLASS "human_guard") {',
      '    TWEAK ALL "human_chainmail"',
      '  }',
      '  accept',
      '}',
    ].join('\n')
    const instance = [
      'on init {',
      '  SET £type "human_female_base"',
      '  accept',
      '}',
      'on initend {',
      '  TWEAK ALL "human_female_villager"',
      '  TWEAK SKIN "npc_human_villager_female_anon1" "npc_human_villager_female_anon3"',
      '  OBJECT_HIDE -m SELF ON',
      '  accept',
      '}',
      'on load {',
      '  USE_MESH "HUMAN_FEMALE_BASE\\HUMAN_FEMALE_BASE.TEO"',
      '  accept',
      '}',
    ].join('\n')

    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 139), { main, instance })

    assert.equal(appearance.modelPath, 'graph/obj3d/interactive/npc/human_female_base/tweaks/human_female_villager.ftl')
    assert.deepEqual(
      [...appearance.textureReplacements],
      [['npc_human_villager_female_anon1', 'npc_human_villager_female_anon3']],
    )
    assert.equal(appearance.hidden, true)
  })

  void it('reads a body-part TWEAK beside the model of the name when no USE_MESH ran', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      instance: 'on initend {\n  TWEAK ALL "human_chainmail"\n  accept\n}',
    })

    assert.equal(appearance.modelPath, 'graph/obj3d/interactive/npc/human_base/tweaks/human_chainmail.ftl')
  })

  void it('keeps the parts of the partial TWEAK commands in the order of the script', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      instance: [
        'on initend {',
        '  TWEAK HEAD "human_villager_head2"',
        '  TWEAK TORSO "human_villager_chest2"',
        '  TWEAK LEGS "human_villager_legs1"',
        '  accept',
        '}',
      ].join('\n'),
    })

    assert.deepEqual(
      appearance.partialTweaks.map((tweak) => {
        return [tweak.parts, tweak.modelPath]
      }),
      [
        [['head'], 'graph/obj3d/interactive/npc/human_base/tweaks/human_villager_head2.ftl'],
        [['torso'], 'graph/obj3d/interactive/npc/human_base/tweaks/human_villager_chest2.ftl'],
        [['legs'], 'graph/obj3d/interactive/npc/human_base/tweaks/human_villager_legs1.ftl'],
      ],
    )
  })

  void it('reads the body-part combinations of TWEAK UPPER, LOWER and UP_LO', () => {
    const productions = ['UPPER', 'LOWER', 'UP_LO'].map((command) => {
      const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
        instance: `on initend {\n  TWEAK ${command} "human_ylside"\n  accept\n}`,
      })

      return appearance.partialTweaks[0]?.parts
    })

    assert.deepEqual(productions, [
      ['head', 'torso'],
      ['torso', 'legs'],
      ['head', 'legs'],
    ])
  })

  void it('keys the texture swaps by the stem of the old texture, without the extension', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      instance:
        'on initend {\n  TWEAK SKIN "npc_human_villager_female_anon1.bmp" "npc_human_villager_female_anon3.jpg"\n  accept\n}',
    })

    assert.deepEqual(
      [...appearance.textureReplacements],
      [['npc_human_villager_female_anon1', 'npc_human_villager_female_anon3']],
    )
  })

  void it('runs the SET and IF of the INIT before the type branch of the class INITEND', () => {
    const main = [
      'on init {',
      '  SET £type "human_villager"',
      '  accept',
      '}',
      'on initend {',
      '  IF (£type == "human_ylside") {',
      '    TWEAK LOWER "human_ylside"',
      '    TWEAK SKIN "npc_human_base_hero_head" "npc_human_ylside_head"',
      '  }',
      '  accept',
      '}',
    ].join('\n')
    const instance = [
      'on init {',
      '  SET £type "HUMAN_YLSIDE"',
      '  accept',
      '}',
      'on initend {',
      '  OBJECT_HIDE -m SELF ON',
      '  accept',
      '}',
    ].join('\n')

    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 91), { main, instance })

    assert.deepEqual(
      appearance.partialTweaks.map((tweak) => {
        return [tweak.parts, tweak.modelPath]
      }),
      [[['torso', 'legs'], 'graph/obj3d/interactive/npc/human_base/tweaks/human_ylside.ftl']],
    )
    assert.deepEqual([...appearance.textureReplacements], [['npc_human_base_hero_head', 'npc_human_ylside_head']])
    assert.equal(appearance.hidden, true)
  })

  void it('reads the nested type branches of the guards', () => {
    const main = [
      'on init {',
      '  SET £type "human_villager"',
      '  accept',
      '}',
      'on initend {',
      '  IF (£type ISCLASS "human_guard") {',
      '    TWEAK ALL "human_chainmail"',
      '    IF (£type == "human_guard_ss") {',
      '      TWEAK SKIN "npc_human_chainmail_body" "npc_human_chainmail_sacred_body"',
      '    }',
      '    accept',
      '  }',
      '}',
    ].join('\n')
    const instance = ['on init {', '  SET £type "human_guard_ss"', '  accept', '}'].join('\n')

    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 51), { main, instance })

    assert.equal(appearance.modelPath, 'graph/obj3d/interactive/npc/human_base/tweaks/human_chainmail.ftl')
    assert.deepEqual(
      [...appearance.textureReplacements],
      [['npc_human_chainmail_body', 'npc_human_chainmail_sacred_body']],
    )
  })

  void it('runs the ELSE block of a false IF, and skips it when the IF is true', () => {
    const scripts = ['IF (1 == 0)', 'IF (1 == 1)'].map((condition) => {
      return appearanceOfScriptsOf(entityOf('npc/human_base'), {
        instance: [
          'on initend {',
          `  ${condition} {`,
          '    TWEAK HEAD "human_villager_head2"',
          '  }',
          '  ELSE {',
          '    TWEAK LOWER "human_ylside"',
          '  }',
          '  accept',
          '}',
        ].join('\n'),
      })
    })

    assert.deepEqual(
      scripts.map((appearance) => {
        return appearance.partialTweaks[0]?.parts
      }),
      [['torso', 'legs'], ['head']],
    )
  })

  void it('reads the numeric, ISIN and != comparisons, and runs a RANDOM block that always wins', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      instance: [
        'on initend {',
        '  SET £type "human_villager"',
        '  SET §count 128',
        '  IF (§count > 100) {',
        '    TWEAK HEAD "human_villager_head2"',
        '  }',
        '  IF ("guard" ISIN "human_guard_ss") {',
        '    TWEAK TORSO "human_villager_chest2"',
        '  }',
        '  IF (£type != "human_ylside") {',
        '    TWEAK LEGS "human_villager_legs1"',
        '  }',
        '  IF (§count <= 128) {',
        '    TWEAK SKIN "old" "new"',
        '  }',
        '  RANDOM 100 {',
        '    TWEAK SKIN "random" "yes"',
        '  }',
        '  accept',
        '}',
      ].join('\n'),
    })

    assert.deepEqual(
      appearance.partialTweaks.map((tweak) => {
        return tweak.parts
      }),
      [['head'], ['torso'], ['legs']],
    )
    assert.deepEqual(
      [...appearance.textureReplacements],
      [
        ['old', 'new'],
        ['random', 'yes'],
      ],
    )
  })

  void it('leaves out the commands of an IF block and the ones after ACCEPT', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      instance: [
        'on initend {',
        '  IF (1 == 0) {',
        '    TWEAK ALL "guarded"',
        '  }',
        '  TWEAK ALL "open"',
        '  ACCEPT',
        '  TWEAK ALL "after"',
        '}',
      ].join('\n'),
    })

    assert.equal(appearance.modelPath, 'graph/obj3d/interactive/npc/human_base/tweaks/open.ftl')
  })

  void it('applies SETSCALE in the INITEND and again in the ON GAME_READY of the main script after the instance', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      main: 'on game_ready {\n  SETSCALE 50\n  accept\n}',
      instance: 'on game_ready {\n  SETSCALE 80\n  accept\n}',
    })

    // the engine runs the instance GAME_READY first and the main script after it
    assert.equal(appearance.scale, 0.5)
  })

  void it('draws the random scale of the human base deterministically', () => {
    const instance = [
      'on initend {',
      '  SET §scale 98',
      '  SET §rnd ~^RND_4~',
      '  INC §scale §rnd',
      '  SETSCALE §scale',
      '  accept',
      '}',
    ].join('\n')
    const first = appearanceOfScriptsOf(entityOf('npc/human_base', 139), { instance })
    const second = appearanceOfScriptsOf(entityOf('npc/human_base', 139), { instance })

    assert.ok(first.scale >= 0.98)
    assert.ok(first.scale <= 1.01)
    assert.equal(first.scale, second.scale)
  })

  void it('reads the current scale and the gore flag of the engine in SETSCALE and IF', () => {
    const scaled = appearanceOfScriptsOf(entityOf('items/special/body_chunk'), {
      instance: ['on initend {', '  SETSCALE 50', '  SET §scale ^SCALE', '  SETSCALE §scale', '  accept', '}'].join(
        '\n',
      ),
    })
    const gore = appearanceOfScriptsOf(entityOf('npc/human_base', 138), {
      instance: ['on initend {', '  IF (^GORE == 0) {', '    TWEAK ALL "human_chainmail"', '  }', '  accept', '}'].join(
        '\n',
      ),
    })

    assert.equal(scaled.scale, 0.5)
    assert.equal(gore.modelPath, 'graph/obj3d/interactive/npc/human_base/human_base.ftl')
    assert.deepEqual([...gore.partialTweaks], [])
  })

  void it('marks the entity with OBJECT_HIDE', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      instance: 'on initend {\n  OBJECT_HIDE -m SELF ON\n  accept\n}',
    })

    assert.equal(appearance.hidden, true)
    assert.equal(appearance.opacity, 1)
  })

  void it('hides the entity when OBJECT_HIDE names its own entity id', () => {
    const hangedGob = appearanceOfScriptsOf(entityOf('npc/hanged_gob', 1), {
      instance: 'on init {\n  OBJECT_HIDE -m HANGED_GOB_0001 YES\n  accept\n}',
    })
    const stool = appearanceOfScriptsOf(entityOf('items/movable/seat_stool1', 2), {
      instance: 'on init {\n  OBJECT_HIDE seat_stool1_0002 yes\n  accept\n}',
    })
    const withSuffix = appearanceOfScriptsOf(entityOf('fix_inter/floor_bag/flour_bag.asl', 2), {
      instance: 'on init {\n  OBJECT_HIDE flour_bag_0002 yes\n  accept\n}',
    })

    assert.equal(hangedGob.hidden, true)
    assert.equal(stool.hidden, true)
    assert.equal(withSuffix.hidden, true)
  })

  void it('reads me and leaves the target of another entity alone', () => {
    const withMe = appearanceOfScriptsOf(entityOf('npc/hanged_gob', 1), {
      instance: 'on init {\n  OBJECT_HIDE me yes\n  accept\n}',
    })
    const other = appearanceOfScriptsOf(entityOf('npc/hanged_gob', 1), {
      instance: 'on init {\n  OBJECT_HIDE hanged_gob_0002 yes\n  accept\n}',
    })
    const off = appearanceOfScriptsOf(entityOf('npc/hanged_gob', 1), {
      instance: 'on init {\n  OBJECT_HIDE hanged_gob_0001 no\n  accept\n}',
    })

    assert.equal(withMe.hidden, true)
    assert.equal(other.hidden, false)
    assert.equal(off.hidden, false)
  })

  void it('reads SETTRANSPARENCY into the opacity, including a variable value', () => {
    const transparency = appearanceOfScriptsOf(entityOf('fix_inter/mirror_on_wall'), {
      instance: 'on init {\n  SET_TRANSPARENCY 15\n  accept\n}',
    })
    const fullyTransparent = appearanceOfScriptsOf(entityOf('fix_inter/light_door', 148), {
      instance: ['on init {', '  SET §t 100', '  SETTRANSPARENCY §t', '  accept', '}'].join('\n'),
    })
    const opaque = appearanceOfScriptsOf(entityOf('fix_inter/blue_cube'), {
      instance: 'on init {\n  set_transparency 0\n  accept\n}',
    })

    assert.equal(Math.round(transparency.opacity * 100), 85)
    assert.equal(Math.round(fullyTransparent.opacity * 100), 0)
    assert.equal(opaque.opacity, 1)
  })

  void it('reads an event whose opening brace stands on the next line', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      instance: ['on load', '{', '  USE_MESH "human_female_base\\human_female_base.teo"', '  accept', '}'].join('\n'),
    })

    assert.equal(appearance.modelPath, 'graph/obj3d/interactive/npc/human_female_base/human_female_base.ftl')
  })

  void it('keeps the model of the name when the source has no script at all', () => {
    const appearance = appearanceOfScriptsOf(entityOf('npc/goblin_base'), {})

    assert.equal(appearance.modelPath, 'graph/obj3d/interactive/npc/goblin_base/goblin_base.ftl')
    assert.deepEqual([...appearance.textureReplacements], [])
  })
})

/**
 * The tweak folder of the human base model.
 */
const HUMAN_TWEAKS = 'graph/obj3d/interactive/npc/human_base/tweaks'

void describe('appearanceOfScriptsOf jumps and limits', () => {
  void it('jumps to a label in the same event and leaves the skipped commands out', () => {
    const instance = [
      'on initend {',
      '  TWEAK ALL "before"',
      '  GOTO TARGET',
      '  TWEAK ALL "skipped"',
      '  ACCEPT',
      '  >>TARGET',
      '  TWEAK ALL "target"',
      '  ACCEPT',
      '}',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/target.ftl`)
  })

  void it('jumps to a top-level label and continues past the closing brace of the event', () => {
    const instance = [
      'on initend {',
      '  TWEAK ALL "before"',
      '  GOTO TOP',
      '  ACCEPT',
      '}',
      'TWEAK ALL "top-before"',
      '>>TOP',
      'TWEAK ALL "top-after"',
      'ACCEPT',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/top-after.ftl`)
  })

  void it('jumps out of a block to a label after the event', () => {
    const instance = [
      'on initend {',
      '  IF (1 == 1) {',
      '    TWEAK ALL "block-before"',
      '    GOTO OUT',
      '    TWEAK ALL "block-skipped"',
      '  }',
      '  TWEAK ALL "event-skipped"',
      '  ACCEPT',
      '}',
      'TWEAK ALL "out-before"',
      '>>OUT',
      'TWEAK ALL "out"',
      'ACCEPT',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/out.ftl`)
  })

  void it('reads an inline IF GOTO and the ELSE GOTO of the false branch', () => {
    const paths = [0, 1].map((go) => {
      const instance = [
        'on init {',
        `  SET #go ${go}`,
        '  IF (#go == 0) goto suite',
        '  ELSE goto suite2',
        '  ACCEPT',
        '}',
        '>>suite',
        '  TWEAK ALL "suite"',
        '  ACCEPT',
        '>>suite2',
        '  TWEAK ALL "suite2"',
        '  ACCEPT',
      ].join('\n')

      return appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance }).modelPath
    })

    assert.deepEqual(paths, [`${HUMAN_TWEAKS}/suite.ftl`, `${HUMAN_TWEAKS}/suite2.ftl`])
  })

  void it('reads an inline IF body and skips its inline ELSE when the condition holds', () => {
    const instances = ['1 == 1', '1 == 0'].map((condition) => {
      return [
        'on initend {',
        `  IF (${condition}) TWEAK HEAD "head"`,
        '  ELSE TWEAK LOWER "lower"',
        '  ACCEPT',
        '}',
      ].join('\n')
    })
    const parts = instances.map((instance) => {
      return appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance }).partialTweaks[0]?.parts
    })

    assert.deepEqual(parts, [['head'], ['torso', 'legs']])
  })

  void it('runs a GOSUB, returns to the rest of its line, and continues after the call', () => {
    const instance = [
      'on initend {',
      '  GOSUB BASE TWEAK TORSO "torso"',
      '  ACCEPT',
      '}',
      '>>BASE',
      '  TWEAK HEAD "head"',
      '  RETURN',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, 'graph/obj3d/interactive/npc/human_base/human_base.ftl')
    assert.deepEqual(
      appearance.partialTweaks.map((tweak) => {
        return tweak.parts
      }),
      [['head'], ['torso']],
    )
  })

  void it('nests GOSUB calls and returns from each', () => {
    const instance = [
      'on initend {',
      '  GOSUB OUTER',
      '  TWEAK HEAD "caller"',
      '  ACCEPT',
      '}',
      '>>OUTER',
      '  GOSUB INNER',
      '  TWEAK TORSO "outer"',
      '  RETURN',
      '>>INNER',
      '  TWEAK LEGS "inner"',
      '  RETURN',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.deepEqual(
      appearance.partialTweaks.map((tweak) => {
        return tweak.parts
      }),
      [['legs'], ['torso'], ['head']],
    )
  })

  void it('leaves a subroutine with GOTO and accepts the event', () => {
    const instance = [
      'on initend {',
      '  GOSUB CALL',
      '  TWEAK ALL "after"',
      '  ACCEPT',
      '}',
      '>>CALL',
      '  GOTO OTHER',
      '  RETURN',
      '>>OTHER',
      '  TWEAK ALL "other"',
      '  ACCEPT',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/other.ftl`)
  })

  void it('does not let the closing brace of the event stop the flow after a GOSUB', () => {
    const instance = [
      'on initend {',
      '  GOSUB BASE',
      '}',
      'TWEAK ALL "after-event"',
      'ACCEPT',
      '>>BASE',
      '  TWEAK ALL "sub"',
      '  RETURN',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/after-event.ftl`)
  })

  void it('stops the event on an unknown label and lets the next event run', () => {
    const instance = [
      'on initend {',
      '  GOTO MISSING',
      '  TWEAK ALL "bad"',
      '}',
      'on game_ready {',
      '  TWEAK ALL "ready"',
      '  ACCEPT',
      '}',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/ready.ftl`)
  })

  void it('stops the event on an empty RETURN stack and lets the next event run', () => {
    const instance = [
      'on initend {',
      '  RETURN',
      '  TWEAK ALL "bad"',
      '}',
      'on game_ready {',
      '  TWEAK ALL "ready"',
      '  ACCEPT',
      '}',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/ready.ftl`)
  })

  void it('matches labels case-insensitively and through an interpolated target', () => {
    const instance = [
      'on initend {',
      '  SET £target "MiXeD"',
      '  GOTO ~£target~',
      '  TWEAK ALL "bad"',
      '  ACCEPT',
      '}',
      '>>MiXeD',
      'TWEAK ALL "ok"',
      'ACCEPT',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/ok.ftl`)
  })

  void it('takes the first of duplicate labels and finds a label inside a repeated event block', () => {
    const duplicated = [
      'on initend {',
      '  GOTO L',
      '  ACCEPT',
      '}',
      '>>L',
      'TWEAK ALL "first"',
      'GOTO END',
      '>>L',
      'TWEAK ALL "second"',
      '>>END',
      'ACCEPT',
    ].join('\n')
    const repeated = [
      'on initend {',
      '  GOTO LATER',
      '  ACCEPT',
      '}',
      'on initend {',
      '  >>LATER',
      '  TWEAK ALL "later"',
      '  ACCEPT',
      '}',
    ].join('\n')

    assert.equal(
      appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance: duplicated }).modelPath,
      `${HUMAN_TWEAKS}/first.ftl`,
    )
    assert.equal(
      appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance: repeated }).modelPath,
      `${HUMAN_TWEAKS}/later.ftl`,
    )
  })

  void it('ends a normal event at its closing brace after an IF and ELSE', () => {
    const instance = [
      'on initend {',
      '  IF (1 == 1) {',
      '    TWEAK ALL "chosen"',
      '  }',
      '  ELSE {',
      '    TWEAK ALL "else"',
      '  }',
      '}',
      'TWEAK ALL "after-event"',
      'ACCEPT',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/chosen.ftl`)
  })

  void it('does not run a GOTO after an unknown command such as TIMER', () => {
    const instance = [
      'on initend {',
      '  TIMERfoo 1 1 GOTO TARGET',
      '  TWEAK ALL "before"',
      '  ACCEPT',
      '}',
      '>>TARGET',
      'TWEAK ALL "bad"',
      'ACCEPT',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/before.ftl`)
  })

  void it('aborts a loop at the step limit and lets the next event run', () => {
    const instance = [
      'on initend {',
      '  TWEAK ALL "before"',
      '  >>LOOP',
      '  GOTO LOOP',
      '}',
      'on game_ready {',
      '  TWEAK ALL "ready"',
      '  ACCEPT',
      '}',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/ready.ftl`)
  })

  void it('aborts a recursive GOSUB at the call depth limit and lets the next event run', () => {
    const instance = [
      'on initend {',
      '  GOSUB LOOP',
      '}',
      '>>LOOP',
      '  GOSUB LOOP',
      '  RETURN',
      'on game_ready {',
      '  TWEAK ALL "ready"',
      '  ACCEPT',
      '}',
    ].join('\n')
    const appearance = appearanceOfScriptsOf(entityOf('npc/human_base', 1), { instance })

    assert.equal(appearance.modelPath, `${HUMAN_TWEAKS}/ready.ftl`)
  })
  void it('reads the HALO flags and the SETSHADOW switch of the first load', () => {
    const halo = appearanceOfScriptsOf(entityOf('items/quest_item/koltk_sample'), {
      instance: ['on init {', '  HALO -os 60', '  accept', '}'].join('\n'),
    })
    const colored = appearanceOfScriptsOf(entityOf('items/weapons/sabre_meteor'), {
      instance: ['on init {', '  HALO -ocs 1 0.5 0 30', '  accept', '}'].join('\n'),
    })
    const shadow = appearanceOfScriptsOf(entityOf('items/movable/flee_marker'), {
      instance: ['on init {', '  SETSHADOW OFF', '  accept', '}'].join('\n'),
    })

    assert.deepEqual(halo.halo, {
      active: true,
      negative: false,
      color: { r: 0.2, g: 0.5, b: 1 },
      radius: 60,
    })
    assert.equal(halo.shadow, true)
    assert.deepEqual(colored.halo, {
      active: true,
      negative: false,
      color: { r: 1, g: 0.5, b: 0 },
      radius: 30,
    })
    assert.equal(shadow.shadow, false)
  })

  void it('records the unknown commands and the interpreter errors of the first load', () => {
    const unknown = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      instance: ['on init {', '  SPEAK "hello"', '  NOT_A_COMMAND 1', '  accept', '}'].join('\n'),
    })
    const broken = appearanceOfScriptsOf(entityOf('npc/human_base'), {
      instance: ['on init {', '  GOTO MISSING_LABEL', '  accept', '}'].join('\n'),
    })

    assert.deepEqual(unknown.issues, [
      { kind: 'unknown-command', script: 'instance', event: 'init', command: 'notacommand' },
    ])
    assert.deepEqual(broken.issues, [{ kind: 'script-error', script: 'instance', event: 'init' }])
  })
})
