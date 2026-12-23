import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  entityScriptAssetReferencesOf,
  entityScriptAssetsOf,
} from '../../../../../../src/editor/modules/level/entities/interactiveModel/scriptAssets.ts'

/**
 * The bytes of a script of the test, as ISO 8859-15 would read them.
 *
 * @param text The script text to turn into the bytes.
 *
 * @returns The bytes of the text.
 */
function scriptOf(text: string): ArrayBuffer {
  const bytes = new Uint8Array(text.length)

  for (let index = 0; index < text.length; index = index + 1) {
    bytes[index] = text.codePointAt(index) ?? 0
  }

  return bytes.buffer
}

/**
 * Reads the place of a text in a script.
 *
 * @param source The script of the test.
 * @param text The text to find.
 *
 * @returns The line and the column of the text.
 */
function placeOf(source: string, text: string): { readonly line: number; readonly column: number } {
  const offset = source.indexOf(text)
  const before = source.slice(0, offset)
  const line = before.split('\n').length
  const lineStart = before.lastIndexOf('\n') + 1

  return { line, column: offset - lineStart + 1 }
}

void describe('entityScriptAssetsOf', () => {
  void it('keeps the model of the name, and every model of a USE_MESH of the two scripts', () => {
    const assets = entityScriptAssetsOf({ name: 'npc/human_base' }, [
      scriptOf('ON INIT { USE_MESH "HUMAN_KING\\HUMAN_KING.TEO" }'),
      scriptOf(
        '// USE_MESH "ignored\\ignored.teo"\nON INIT { USE_MESH "HUMAN_FEMALE_BASE\\TWEAKS\\human_female_villager.TEO" }',
      ),
    ])

    assert.deepEqual([...assets.models].toSorted(), [
      'graph/obj3d/interactive/npc/human_base/human_base.ftl',
      'graph/obj3d/interactive/npc/human_female_base/tweaks/human_female_villager.ftl',
      'graph/obj3d/interactive/npc/human_king/human_king.ftl',
    ])
    assert.deepEqual([...assets.textureNames], [])
    assert.deepEqual([...assets.icons], [])
  })

  void it('collects the body-part tweaks under the model of the name and under every USE_MESH model', () => {
    const assets = entityScriptAssetsOf({ name: 'npc/human_base' }, [
      scriptOf(
        'ON INIT { USE_MESH "HUMAN_FEMALE_BASE\\TWEAKS\\human_female_villager.TEO" TWEAK HEAD "human_villager_head2" TWEAK ALL "human_chainmail" }',
      ),
    ])

    assert.deepEqual([...assets.models].toSorted(), [
      'graph/obj3d/interactive/npc/human_base/human_base.ftl',
      'graph/obj3d/interactive/npc/human_base/tweaks/human_chainmail.ftl',
      'graph/obj3d/interactive/npc/human_base/tweaks/human_villager_head2.ftl',
      'graph/obj3d/interactive/npc/human_female_base/tweaks/human_female_villager.ftl',
      'graph/obj3d/interactive/npc/human_female_base/tweaks/tweaks/human_chainmail.ftl',
      'graph/obj3d/interactive/npc/human_female_base/tweaks/tweaks/human_villager_head2.ftl',
    ])
  })

  void it('collects the texture names of a skin tweak and the icon beside the model', () => {
    const assets = entityScriptAssetsOf({ name: 'items/quest_item/key_base' }, [
      scriptOf(
        'ON INIT { TWEAK SKIN "npc_goblin_base_body" "npc_Goblin_grey_body" TWEAK ICON "KEY_BASE2[ICON]" TWEAK ICON Scroll_generic[Icon]~circle~ }',
      ),
    ])

    assert.deepEqual([...assets.textureNames].toSorted(), ['npc_Goblin_grey_body', 'npc_goblin_base_body'])
    assert.deepEqual([...assets.icons], ['graph/obj3d/interactive/items/quest_item/key_base/key_base2[icon].bmp'])
  })

  void it('reads an unquoted parameter, and leaves a name the script computes out', () => {
    const assets = entityScriptAssetsOf({ name: 'npc/goblin_base' }, [
      scriptOf('ON INIT { USE_MESH goblin_lord\\goblin_lord.teo TWEAK SKIN old_skin new_skin TWEAK HEAD nohelm }'),
    ])

    assert.equal(assets.models.has('graph/obj3d/interactive/npc/goblin_lord/goblin_lord.ftl'), true)
    assert.equal(assets.models.has('graph/obj3d/interactive/npc/goblin_base/tweaks/nohelm.ftl'), true)
    assert.equal(assets.models.has('graph/obj3d/interactive/npc/goblin_lord/tweaks/nohelm.ftl'), true)
    assert.deepEqual([...assets.textureNames].toSorted(), ['new_skin', 'old_skin'])
  })

  void it('keeps the model of the name when the source has no script at all', () => {
    const assets = entityScriptAssetsOf({ name: 'npc/goblin_base' }, [])

    assert.deepEqual([...assets.models], ['graph/obj3d/interactive/npc/goblin_base/goblin_base.ftl'])
  })

  void it('collects the sounds of PLAY and the speech of SPEAK and PLAYSPEECH, with flags and brackets', () => {
    const assets = entityScriptAssetsOf({ name: 'npc/goblin_base' }, [
      scriptOf(
        [
          'ON CHAT { SPEAK -p [goblin_wants_to_play_games] GOSUB done }',
          'ON COMBINE { SPEAK -h [goblin_victory3_shorter] }',
          'ON INIT { PLAY -p "flies1.wav" PLAY "custom\\sound.WAV" PLAYSPEECH "player_victory" }',
        ].join('\n'),
      ),
    ])

    assert.deepEqual([...assets.speechNames].toSorted(), [
      'goblin_victory3_shorter',
      'goblin_wants_to_play_games',
      'player_victory',
    ])
    assert.deepEqual([...assets.soundNames].toSorted(), ['custom/sound', 'flies1'])
  })

  void it('leaves out the audio a script computes at runtime', () => {
    const assets = entityScriptAssetsOf({ name: 'npc/goblin_base' }, [
      scriptOf('ON INIT { PLAY ^$param PLAY $sound PLAY "sound~number~" SPEAK [goblin_~variant~] }'),
    ])

    assert.deepEqual([...assets.soundNames], [])
    assert.deepEqual([...assets.speechNames], [])
  })

  void it('reads the asset references with the place of each', () => {
    const source = [
      'ON INIT {',
      '  USE_MESH "HUMAN_KING\\HUMAN_KING.TEO"',
      '  TWEAK SKIN "old_skin" "new_skin"',
      '  TWEAK ICON "key_base2[icon]"',
      '  TWEAK HEAD "human_villager_head2"',
      '  PLAY "flies1.wav"',
      '  SPEAK [localisation_only]',
      '  PLAYSPEECH "goblin_wants_to_play_games"',
      '  ACCEPT',
      '}',
    ].join('\n')
    const references = entityScriptAssetReferencesOf({ name: 'npc/human_base' }, [source])

    assert.deepEqual(
      references.map((reference) => {
        return reference.kind
      }),
      ['model', 'texture', 'icon', 'model', 'sound', 'speech'],
    )

    const mesh = references.find((reference) => {
      return reference.name === 'HUMAN_KING\\HUMAN_KING.TEO'
    })
    const texture = references.find((reference) => {
      return reference.name === 'new_skin'
    })
    const icon = references.find((reference) => {
      return reference.name === 'key_base2[icon]'
    })
    const tweak = references.find((reference) => {
      return reference.name === 'human_villager_head2'
    })
    const sound = references.find((reference) => {
      return reference.name === 'flies1'
    })
    const speech = references.find((reference) => {
      return reference.name === 'goblin_wants_to_play_games'
    })
    const localisation = references.find((reference) => {
      return reference.name === 'localisation_only'
    })

    assert.deepEqual(mesh?.paths, ['graph/obj3d/interactive/npc/human_king/human_king.ftl'])
    assert.equal(texture?.paths.includes('graph/obj3d/textures/new_skin.jpg'), true)
    assert.equal(texture?.paths.includes('graph/obj3d/textures/new_skin.bmp'), true)
    assert.deepEqual(icon?.paths, ['graph/obj3d/interactive/npc/human_base/key_base2[icon].bmp'])
    assert.deepEqual(tweak?.paths, [
      'graph/obj3d/interactive/npc/human_base/tweaks/human_villager_head2.ftl',
      'graph/obj3d/interactive/npc/human_king/tweaks/human_villager_head2.ftl',
    ])
    assert.deepEqual(sound?.paths, ['sfx/flies1.wav'])
    assert.deepEqual(speech?.paths, [
      'speech/deutsch/goblin_wants_to_play_games.wav',
      'speech/english/goblin_wants_to_play_games.wav',
      'speech/francais/goblin_wants_to_play_games.wav',
    ])
    assert.equal(localisation, undefined)

    const meshPlace = placeOf(source, '"HUMAN_KING\\HUMAN_KING.TEO"')
    const texturePlace = placeOf(source, '"new_skin"')
    const speechPlace = placeOf(source, '"goblin_wants_to_play_games"')

    assert.deepEqual({ line: mesh?.line, column: mesh?.column }, meshPlace)
    assert.equal(mesh?.endColumn, meshPlace.column + '"HUMAN_KING\\HUMAN_KING.TEO"'.length)
    assert.deepEqual({ line: texture?.line, column: texture?.column }, texturePlace)
    assert.equal(texture?.endColumn, texturePlace.column + '"new_skin"'.length)
    assert.deepEqual({ line: speech?.line, column: speech?.column }, speechPlace)
    assert.equal(speech?.endColumn, speechPlace.column + '"goblin_wants_to_play_games"'.length)
  })

  void it('keeps the index of the script a reference belongs to', () => {
    const references = entityScriptAssetReferencesOf({ name: 'npc/human_base' }, [
      undefined,
      'ON INIT {\n  PLAY "flies1"\n}\n',
    ])

    assert.deepEqual(
      references.map((reference) => {
        return { name: reference.name, script: reference.script, line: reference.line, column: reference.column }
      }),
      [{ name: 'flies1', script: 1, line: 2, column: 8 }],
    )
  })
})
