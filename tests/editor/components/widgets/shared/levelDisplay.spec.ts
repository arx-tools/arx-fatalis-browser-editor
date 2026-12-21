import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { isAnchorsVisible } from '../../../../../src/editor/modules/anchors/anchorMode.ts'
import {
  isEntitiesVisible,
  isLevelPickable,
  isLightsVisible,
  isMeshVisible,
  isNormalsVisible,
  isPortalsVisible,
  isRoomColorsVisible,
  isViewAtDefault,
  isWireframeVisible,
  resetViewSwitches,
  showHiddenEntities,
  startLevelDisplay,
  toggleLights,
  togglePortals,
  toggleRoomColors,
  viewSwitches,
} from '../../../../../src/editor/components/widgets/shared/levelDisplay.ts'
import {
  clearPressedKeys,
  handleKeyDown,
  type KeyboardDownEvent,
} from '../../../../../src/editor/modules/keyboard/keyboard.ts'

/**
 * Builds the part of a keydown the dispatcher reads.
 *
 * @param code The key code.
 *
 * @returns The fake event.
 */
function press(code: string): KeyboardDownEvent {
  return {
    code,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    repeat: false,
    target: undefined,
    defaultPrevented: false,
    // the dispatcher may call it on an action; the test has nothing to prevent
    preventDefault: (): void => {
      // nothing to prevent in the test
    },
    getModifierState: (): boolean => {
      return false
    },
  }
}

beforeEach(() => {
  clearPressedKeys()
  isWireframeVisible.value = false
  isRoomColorsVisible.value = false
  isPortalsVisible.value = false
  isLightsVisible.value = false
  isNormalsVisible.value = false
  isEntitiesVisible.value = true
  isAnchorsVisible.value = false
  isMeshVisible.value = true
  showHiddenEntities.value = false
})

void describe('isWireframeVisible', () => {
  void it('starts hidden', () => {
    assert.equal(isWireframeVisible.value, false)
  })

  void it('is a preference, not a link value', () => {
    // it has a key like every persisted ref, but no url and no storage: a switch of the view
    assert.equal(isWireframeVisible.key, 'wireframeVisible')
  })
})

void describe('isLevelPickable', () => {
  void it('reads the level while the mesh is on', () => {
    assert.equal(isLevelPickable(), true)
  })

  void it('keeps the level pickable while the wireframe stands in the place of the mesh', () => {
    // the lines of the wireframe are the shape of the level on the screen: a face under them is a face the author sees
    isMeshVisible.value = false
    isWireframeVisible.value = true

    assert.equal(isLevelPickable(), true)
  })

  void it('has nothing to pick without a mesh and a wireframe', () => {
    // the mesh stays in the scene while it is hidden, but the view draws nothing of it: a pick would take an unseen face
    isMeshVisible.value = false
    isWireframeVisible.value = false

    assert.equal(isLevelPickable(), false)
  })
})

void describe('isLightsVisible', () => {
  void it('starts hidden', () => {
    assert.equal(isLightsVisible.value, false)
  })

  void it('is a preference with a key of its own', () => {
    assert.equal(isLightsVisible.key, 'lightsVisible')
  })
})

void describe('toggleLights', () => {
  void it('flips the switch with the L key', () => {
    startLevelDisplay()

    handleKeyDown(press('KeyL'))
    assert.equal(isLightsVisible.value, true)

    clearPressedKeys()
    handleKeyDown(press('KeyL'))
    assert.equal(isLightsVisible.value, false)
  })

  void it('works while the mesh is turned off: a light is a point of the level, not a surface', () => {
    isMeshVisible.value = false

    toggleLights()
    assert.equal(isLightsVisible.value, true)
  })
})

void describe('toggleAnchors', () => {
  void it('flips the switch with the O key', () => {
    startLevelDisplay()

    handleKeyDown(press('KeyO'))
    assert.equal(isAnchorsVisible.value, true)

    clearPressedKeys()
    handleKeyDown(press('KeyO'))
    assert.equal(isAnchorsVisible.value, false)
  })
})

void describe('isNormalsVisible', () => {
  void it('starts hidden: the normals are a debug aid, not the look of the level', () => {
    assert.equal(isNormalsVisible.value, false)
  })

  void it('is a preference with a key of its own', () => {
    assert.equal(isNormalsVisible.key, 'normalsVisible')
  })
})

void describe('the N key', () => {
  void it('flips the switch of the normals', () => {
    startLevelDisplay()

    handleKeyDown(press('KeyN'))
    assert.equal(isNormalsVisible.value, true)

    clearPressedKeys()
    handleKeyDown(press('KeyN'))
    assert.equal(isNormalsVisible.value, false)
  })
})

void describe('the reset of the view context', () => {
  void it('puts the normals back with the other switches', () => {
    isNormalsVisible.value = true

    assert.equal(isViewAtDefault.value, false)

    resetViewSwitches()

    assert.equal(isNormalsVisible.value, false)
    assert.equal(isViewAtDefault.value, true)
  })

  void it('carries a switch for the normals, among the others', () => {
    assert.equal(Object.hasOwn(viewSwitches, 'normals'), true)
  })

  void it('puts the anchors back with the other switches', () => {
    isAnchorsVisible.value = true

    assert.equal(isViewAtDefault.value, false)

    resetViewSwitches()

    assert.equal(isAnchorsVisible.value, false)
    assert.equal(isViewAtDefault.value, true)
  })
})

void describe('isEntitiesVisible', () => {
  void it('starts on: the entities are part of the level, not a debug aid', () => {
    assert.equal(isEntitiesVisible.value, true)
  })

  void it('is a preference with a key of its own', () => {
    assert.equal(isEntitiesVisible.key, 'entitiesVisible')
  })
})

void describe('showHiddenEntities', () => {
  void it('starts off: the hidden models are an aid, not the look of the level', () => {
    assert.equal(showHiddenEntities.value, false)
  })

  void it('is a preference with a key of its own', () => {
    assert.equal(showHiddenEntities.key, 'showHiddenEntities')
  })
})

void describe('the E key', () => {
  void it('flips the switch of the entities', () => {
    startLevelDisplay()

    handleKeyDown(press('KeyE'))
    assert.equal(isEntitiesVisible.value, false)

    clearPressedKeys()
    handleKeyDown(press('KeyE'))
    assert.equal(isEntitiesVisible.value, true)
  })
})

void describe('startLevelDisplay', () => {
  void it('flips the switch with the X key', () => {
    startLevelDisplay()

    handleKeyDown(press('KeyX'))
    assert.equal(isWireframeVisible.value, true)

    clearPressedKeys()
    handleKeyDown(press('KeyX'))
    assert.equal(isWireframeVisible.value, false)
  })

  void it('answers the same key after a second start', () => {
    startLevelDisplay()
    startLevelDisplay()

    handleKeyDown(press('KeyX'))
    assert.equal(isWireframeVisible.value, true)
  })
})

void describe('toggleRoomColors', () => {
  void it('flips the same switch with the R key', () => {
    startLevelDisplay()

    handleKeyDown(press('KeyR'))
    assert.equal(isRoomColorsVisible.value, true)

    clearPressedKeys()
    handleKeyDown(press('KeyR'))
    assert.equal(isRoomColorsVisible.value, false)
  })

  void it('is the switch the title of the room inspector flips', () => {
    toggleRoomColors()
    assert.equal(isRoomColorsVisible.value, true)

    toggleRoomColors()
    assert.equal(isRoomColorsVisible.value, false)
  })

  void it('does nothing while the mesh is turned off', () => {
    // the map sits under the mesh: it is not drawn without it, so the switch does not get ahead of the view
    isMeshVisible.value = false

    toggleRoomColors()
    assert.equal(isRoomColorsVisible.value, false)
  })
})

void describe('togglePortals', () => {
  void it('flips the switch with the P key', () => {
    startLevelDisplay()

    handleKeyDown(press('KeyP'))
    assert.equal(isPortalsVisible.value, true)

    clearPressedKeys()
    handleKeyDown(press('KeyP'))
    assert.equal(isPortalsVisible.value, false)
  })

  void it('is the switch the eye of the key help flips', () => {
    togglePortals()
    assert.equal(isPortalsVisible.value, true)

    togglePortals()
    assert.equal(isPortalsVisible.value, false)
  })

  void it('does nothing while the mesh is turned off', () => {
    // the outline sits over the mesh: it is not drawn without it, so the switch does not get ahead of the view
    isMeshVisible.value = false

    togglePortals()
    assert.equal(isPortalsVisible.value, false)
  })
})
