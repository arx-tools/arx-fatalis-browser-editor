import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  closeEntityScripts,
  openEntityScriptsOf,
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
})
