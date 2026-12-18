import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxFTL } from 'arx-convert/types'
import { applyMeshTweaksOf } from '../../../../../../src/editor/modules/level/entities/interactiveModel/meshTweak.ts'

/**
 * Builds a tiny humanoid model with the three body selections.
 *
 * @param offset The x offset of the model, so the vertices of different models do not share a position.
 * @param name The name of the texture containers.
 * @param withCrossFace Whether a face that mixes the head and the chest is also added.
 *
 * @returns The model with one face per body part.
 */
function modelOf(offset: number, name: string, withCrossFace = false): ArxFTL {
  const vertices = [
    { vector: { x: offset, y: 0, z: 0 } },
    { vector: { x: offset + 1, y: 0, z: 0 } },
    { vector: { x: offset + 2, y: 0, z: 0 } },
    { vector: { x: offset + 10, y: 0, z: 0 } },
    { vector: { x: offset + 11, y: 0, z: 0 } },
    { vector: { x: offset + 12, y: 0, z: 0 } },
    { vector: { x: offset + 20, y: 0, z: 0 } },
    { vector: { x: offset + 21, y: 0, z: 0 } },
    { vector: { x: offset + 22, y: 0, z: 0 } },
  ]
  const faces = [
    { vertexIdx: [0, 1, 2], textureIdx: 0 },
    { vertexIdx: [3, 4, 5], textureIdx: 1 },
    { vertexIdx: [6, 7, 8], textureIdx: 2 },
  ]
  const selections = [
    { name: 'head', selected: [0, 1, 2] },
    { name: 'chest', selected: [3, 4, 5] },
    { name: 'leggings', selected: [6, 7, 8] },
  ]

  if (withCrossFace) {
    faces.push({ vertexIdx: [0, 3, 4], textureIdx: 1 })
  }

  return {
    vertices,
    faces,
    selections,
    textureContainers: [
      { filename: `${name}_head.bmp` },
      { filename: `${name}_chest.bmp` },
      { filename: `${name}_legs.bmp` },
    ],
  } as unknown as ArxFTL
}

/**
 * Reads the x coordinates of the vertices of a model.
 *
 * @param model The model to read.
 *
 * @returns The coordinates, sorted.
 */
function xsOf(model: ArxFTL): number[] {
  return model.vertices
    .map((vertex) => {
      return vertex.vector.x
    })
    .toSorted((left, right) => {
      return left - right
    })
}

/**
 * Reads the texture names of a model.
 *
 * @param model The model to read.
 *
 * @returns The names, sorted.
 */
function textureNamesOf(model: ArxFTL): string[] {
  return model.textureContainers
    .map((container) => {
      return container.filename
    })
    .toSorted()
}

void describe('applyMeshTweaksOf', () => {
  void it('keeps the chest and the legs of the current model and takes the head of the tweak', () => {
    const current = modelOf(0, 'current', true)
    const tweak = modelOf(100, 'tweak')
    const merged = applyMeshTweaksOf(current, tweak, ['head'])

    // this is the shape of the engine: only a face whose every corner is in the kept parts survives, while a face of the
    // tweak is taken when any of its corners is in the replaced part
    assert.deepEqual(xsOf(merged), [10, 11, 12, 20, 21, 22, 100, 101, 102])
    assert.equal(merged.faces.length, 3)
    assert.deepEqual(textureNamesOf(merged), ['current_chest.bmp', 'current_legs.bmp', 'tweak_head.bmp'])
  })

  void it('replaces one part after the other, the way the engine applies the TWEAK commands in order', () => {
    const current = modelOf(0, 'current')
    const headTweak = modelOf(100, 'head')
    const torsoTweak = modelOf(200, 'torso')
    const withHead = applyMeshTweaksOf(current, headTweak, ['head'])
    const merged = applyMeshTweaksOf(withHead, torsoTweak, ['torso'])

    assert.deepEqual(xsOf(merged), [20, 21, 22, 100, 101, 102, 210, 211, 212])
    assert.equal(merged.faces.length, 3)
  })

  void it('replaces every requested part of one tweak, whatever order the parts are listed in', () => {
    const current = modelOf(0, 'current')
    const tweak = modelOf(100, 'tweak')
    const merged = applyMeshTweaksOf(current, tweak, ['legs', 'head'])

    assert.deepEqual(xsOf(merged), [10, 11, 12, 100, 101, 102, 120, 121, 122])
    assert.equal(merged.faces.length, 3)
  })

  void it('uses the last selection with a body part name, the way the engine reads them', () => {
    const current = modelOf(0, 'current')
    const tweak = modelOf(100, 'tweak')
    const duplicate = {
      ...tweak,
      selections: [...tweak.selections, { name: 'leggings', selected: [0, 1, 2] }],
    }
    const merged = applyMeshTweaksOf(current, duplicate, ['legs'])

    // the last `leggings` is the head of the tweak, so the legs of the tweak stay out and its head face comes in
    assert.deepEqual(xsOf(merged), [0, 1, 2, 10, 11, 12, 100, 101, 102])
  })

  void it('leaves the current model when the tweak has no three body selections', () => {
    const current = modelOf(0, 'current')
    const tweak = modelOf(100, 'tweak')
    const incomplete = {
      ...tweak,
      selections: tweak.selections.filter((selection) => {
        return selection.name !== 'leggings'
      }),
    }
    const merged = applyMeshTweaksOf(current, incomplete, ['head'])

    assert.equal(merged, current)
  })
})
