import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  closeEntityScripts,
  openEntityScriptsOf,
  openInstanceScriptsOf,
  openMainScriptOf,
  openPlayerScripts,
  scriptDialogContentChange,
  scriptDialogTarget,
} from '../../../../src/editor/modules/entities/entityScriptDialog.ts'

beforeEach(() => {
  scriptDialogTarget.value = undefined
  scriptDialogContentChange.value = undefined
})

void describe('closeEntityScripts', () => {
  void it('leaves no content change when the dialog closes without a change', () => {
    openEntityScriptsOf(7)
    closeEntityScripts({ main: false, instance: false })

    assert.equal(scriptDialogTarget.value, undefined)
    assert.equal(scriptDialogContentChange.value, undefined)
  })

  void it('keeps the entity and the changed panels of a non-whitespace change', () => {
    openEntityScriptsOf(7)
    closeEntityScripts({ main: true, instance: false })

    assert.deepEqual(scriptDialogContentChange.value, {
      entityIndex: 7,
      main: true,
      instance: false,
    })
  })

  void it('takes a content change of the player script out of the entity models', () => {
    openPlayerScripts()
    closeEntityScripts({ main: true, instance: false })

    assert.equal(scriptDialogTarget.value, undefined)
    assert.equal(scriptDialogContentChange.value, undefined)
  })

  void it('clears the change of the previous close when the next one leaves none', () => {
    openEntityScriptsOf(7)
    closeEntityScripts({ main: false, instance: true })
    openEntityScriptsOf(8)
    closeEntityScripts({ main: false, instance: false })

    assert.equal(scriptDialogContentChange.value, undefined)
  })

  void it('keeps the entity of a main script when the entity is on the level', () => {
    openMainScriptOf('graph/obj3d/interactive/npc/human_base/human_base.asl', 'Main script of human_base', 7)
    closeEntityScripts({ main: true, instance: false })

    assert.deepEqual(scriptDialogContentChange.value, {
      entityIndex: 7,
      main: true,
      instance: false,
    })
  })

  void it('leaves the main script of a model the level does not use out of the entity models', () => {
    openMainScriptOf('graph/obj3d/interactive/npc/goblin_base/goblin_base.asl', 'Main script of goblin_base')
    closeEntityScripts({ main: true, instance: false })

    assert.equal(scriptDialogContentChange.value, undefined)
  })

  void it('keeps the changed panels of an instance script without an entity of the level', () => {
    openInstanceScriptsOf(
      'graph/obj3d/interactive/npc/goblin_base/goblin_base.asl',
      'graph/obj3d/interactive/npc/goblin_base/goblin_base_0005/goblin_base.asl',
      'Scripts of goblin_base_0005',
    )
    closeEntityScripts({ main: true, instance: true })

    assert.equal(scriptDialogTarget.value, undefined)
    assert.equal(scriptDialogContentChange.value, undefined)
  })
})
