import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ArxFace, ArxFaceType, ArxFTL } from 'arx-convert/types'
import {
  geometryOfModel,
  goreTexturesOf,
  hasPlaceholderFace,
  isTexturedFace,
  modelSlotsOf,
} from '../../../../../src/editor/modules/level/entities/interactiveModel/geometry.ts'
import {
  baseModelPathOf,
  entityNameOfScriptPathOf,
  entityPathsOf,
  entityScriptPathsOf,
  modelPathOfUseMeshOf,
} from '../../../../../src/editor/modules/level/entities/interactiveModel/paths.ts'

/**
 * A model whose textures are the names given.
 *
 * @param names The file names of the texture containers of the model.
 *
 * @returns The part of an FTL {@link goreTexturesOf} reads.
 */
function modelOf(...names: string[]): { textureContainers: Array<{ filename: string }> } {
  return {
    textureContainers: names.map((filename) => {
      return { filename }
    }),
  }
}

/**
 * A face of the test: the three corners of the first triangle, with the given texture.
 *
 * @param textureIdx The index of the texture container the face draws with.
 * @param faceType The flags of the face; 1 is the common opaque face, the 4 bit of it is the transparency. The texture
 * does not depend on them.
 * @param transval The brightness the game blends the face with: under 0 the blend is subtractive.
 *
 * @returns The face of a model.
 */
function faceOf(textureIdx: number, faceType: ArxFaceType = 1, transval = 0): ArxFace {
  return {
    faceType,
    textureIdx,
    transval,
    vertexIdx: [0, 1, 2],
    u: [0, 0, 0],
    v: [0, 0, 0],
    norm: { x: 0, y: 0, z: 0 },
  }
}

/**
 * A model with the given faces and the texture containers the test names.
 *
 * @param faces The face every triangle of the model is built from.
 * @param numberOfTextures How many texture containers the model has (a face may point out of them).
 *
 * @returns The part of an FTL {@link geometryOfModel} reads.
 */
function geometryModelOf(
  faces: readonly ArxFace[],
  numberOfTextures: number,
): Pick<ArxFTL, 'faces' | 'textureContainers' | 'vertices'> {
  const containers = Array.from({ length: numberOfTextures }, (_, index) => {
    return { filename: `texture${String(index)}.bmp` }
  })

  return {
    faces: [...faces],
    textureContainers: containers,
    vertices: [
      { vector: { x: 0, y: 0, z: 0 }, norm: { x: 0, y: 0, z: 1 } },
      { vector: { x: 1, y: 0, z: 0 }, norm: { x: 0, y: 0, z: 1 } },
      { vector: { x: 0, y: 1, z: 0 }, norm: { x: 0, y: 0, z: 1 } },
    ],
  }
}

void describe('entityPathsOf', () => {
  void it('reads the model from the folder the name of the entity carries', () => {
    assert.deepEqual(entityPathsOf({ name: 'system/marker', identifier: 298 }), {
      model: 'graph/obj3d/interactive/system/marker/marker.ftl',
      script: 'graph/obj3d/interactive/system/marker/marker_0298/marker.asl',
    })
  })

  void it('reads the model beside the folder when the file of the entity is not in it', () => {
    // the game keeps the `.asl` of such a name: the folder is the parent, and the model sits in it
    assert.deepEqual(entityPathsOf({ name: 'fix_inter/floor_bag/flour_bag.asl', identifier: 3 }), {
      model: 'graph/obj3d/interactive/fix_inter/floor_bag/flour_bag.ftl',
      script: 'graph/obj3d/interactive/fix_inter/floor_bag/flour_bag_0003/flour_bag.asl',
    })
  })
})

void describe('entityScriptPathsOf', () => {
  void it('reads the main script beside the model and the instance script in its own folder', () => {
    assert.deepEqual(entityScriptPathsOf({ name: 'system/marker', identifier: 3 }), {
      main: 'graph/obj3d/interactive/system/marker/marker.asl',
      instance: 'graph/obj3d/interactive/system/marker/marker_0003/marker.asl',
    })
  })

  void it('takes the parent folder when the name carries the file of the entity', () => {
    assert.deepEqual(entityScriptPathsOf({ name: 'fix_inter/floor_bag/flour_bag.asl', identifier: 3 }), {
      main: 'graph/obj3d/interactive/fix_inter/floor_bag/flour_bag.asl',
      instance: 'graph/obj3d/interactive/fix_inter/floor_bag/flour_bag_0003/flour_bag.asl',
    })
  })
})

void describe('baseModelPathOf', () => {
  void it('reads the model of the name of the entity', () => {
    assert.equal(baseModelPathOf({ name: 'npc/human_base' }), 'graph/obj3d/interactive/npc/human_base/human_base.ftl')
  })
})

void describe('entityNameOfScriptPathOf', () => {
  void it('reads the entity name back from a main script path', () => {
    assert.equal(entityNameOfScriptPathOf('graph/obj3d/interactive/npc/human_base/human_base.asl'), 'npc/human_base')
    assert.equal(
      entityNameOfScriptPathOf('graph/obj3d/interactive/fix_inter/floor_bag/flour_bag.asl'),
      'fix_inter/floor_bag/flour_bag.asl',
    )
    assert.equal(entityNameOfScriptPathOf('graph/obj3d/interactive/player/player.asl'), 'player')
  })
})

void describe('modelPathOfUseMeshOf', () => {
  void it('reads the mesh relative to the category, with the .teo of the script in lower case', () => {
    assert.equal(
      modelPathOfUseMeshOf({ name: 'npc/human_base' }, 'HUMAN_FEMALE_BASE\\TWEAKS\\human_female_villager.TEO'),
      'graph/obj3d/interactive/npc/human_female_base/tweaks/human_female_villager.ftl',
    )
    assert.equal(
      modelPathOfUseMeshOf({ name: 'fix_inter/light_door' }, 'door_double_throne\\door_double_throne.teo'),
      'graph/obj3d/interactive/fix_inter/door_double_throne/door_double_throne.ftl',
    )
  })

  void it('collapses the doubled and the leading separators of the scripts', () => {
    assert.equal(
      modelPathOfUseMeshOf({ name: 'fix_inter/light_door' }, 'Door_goblin_light_very\\\\Door_goblin_light_very.teo'),
      'graph/obj3d/interactive/fix_inter/door_goblin_light_very/door_goblin_light_very.ftl',
    )
    assert.equal(
      modelPathOfUseMeshOf(
        { name: 'fix_inter/water_bassin_dissident' },
        '\\Water_bassin_dissident2\\Water_bassin_dissident2.teo',
      ),
      'graph/obj3d/interactive/fix_inter/water_bassin_dissident2/water_bassin_dissident2.ftl',
    )
  })
})

void describe('geometryOfModel', () => {
  void it('draws a group for every run of faces of the same texture', () => {
    const geometry = geometryOfModel(geometryModelOf([faceOf(0), faceOf(0), faceOf(1)], 2))

    assert.equal(geometry.attributes.position?.count, 9)
    assert.deepEqual(
      geometry.groups.map((group) => {
        return [group.start, group.count, group.materialIndex]
      }),
      [
        [0, 6, 0],
        [6, 3, 1],
      ],
    )
  })

  void it('draws a face the model has no texture for with the placeholder', () => {
    // the animation renderer of the game skips a face without a texture index, and the editor draws the placeholder of
    // the generator in the group after the textures of the model
    const geometry = geometryOfModel(geometryModelOf([faceOf(-1, 0), faceOf(0)], 1))

    assert.equal(geometry.attributes.position?.count, 6)
    assert.deepEqual(
      geometry.groups.map((group) => {
        return [group.start, group.count, group.materialIndex]
      }),
      [
        [0, 3, 0],
        [3, 3, 1],
      ],
    )
  })

  void it('draws the double-sided faces of a texture in their own group', () => {
    const geometry = geometryOfModel(geometryModelOf([faceOf(0), faceOf(0, 3 as ArxFaceType)], 1))

    assert.deepEqual(
      geometry.groups.map((group) => {
        return [group.start, group.count, group.materialIndex]
      }),
      [
        [0, 3, 0],
        [3, 3, 1],
      ],
    )
  })

  void it('draws a face of a texture the model does not have with the placeholder', () => {
    const geometry = geometryOfModel(geometryModelOf([faceOf(5), faceOf(7, 0)], 1))

    assert.equal(geometry.attributes.position?.count, 6)
    assert.deepEqual(
      geometry.groups.map((group) => {
        return group.materialIndex
      }),
      [0],
    )
  })

  void it('leaves a face whose vertices the file does not have out', () => {
    const model = geometryModelOf([faceOf(0)], 1)
    const broken = { ...faceOf(0), vertexIdx: [0, 1, 9] as [number, number, number] }
    const geometry = geometryOfModel({ ...model, faces: [broken] })

    assert.equal(geometry.attributes.position?.count, 0)
    assert.deepEqual(geometry.groups, [])
  })

  void it('draws nothing of a face the model has no texture for and no corners of', () => {
    const model = geometryModelOf([faceOf(0)], 0)
    const geometry = geometryOfModel({ ...model, vertices: [] })

    assert.equal(geometry.attributes.position?.count, 0)
    assert.deepEqual(geometry.groups, [])
  })
})

void describe('modelSlotsOf', () => {
  void it('reads a slot for every texture and blend mode of the model', () => {
    const slots = modelSlotsOf(geometryModelOf([faceOf(0), faceOf(0), faceOf(1)], 2))

    assert.deepEqual(slots, [
      { textureIdx: 0, blend: 'opaque', trans: 1, doubleSided: false },
      { textureIdx: 1, blend: 'opaque', trans: 1, doubleSided: false },
    ])
  })

  void it('gives the faces the game draws from both sides a slot of their own', () => {
    const slots = modelSlotsOf(geometryModelOf([faceOf(0), faceOf(0, 3 as ArxFaceType)], 1))

    assert.deepEqual(slots, [
      { textureIdx: 0, blend: 'opaque', trans: 1, doubleSided: false },
      { textureIdx: 0, blend: 'opaque', trans: 1, doubleSided: true },
    ])
  })

  void it('reads the slot of a blood decal through the subtractive rule of the game', () => {
    // the decal of the game is a transparent face with a negative transval: the engine puts it into the subtractive
    // batch with the alpha `1 - transval`, so its (cyan) texture takes the color away from the wall. The flag set of the
    // game is wider than the three types the format names (5 is `POLY_NO_SHADOW | POLY_TRANS`), and the type of the file
    // is the one of the names it knows
    const slots = modelSlotsOf(geometryModelOf([faceOf(0, 5 as ArxFaceType, -0.95)], 1))

    assert.deepEqual(slots, [{ textureIdx: 0, blend: 'subtractive', trans: 1.95, doubleSided: false }])
  })

  void it('reads the slot of a face drawn with the placeholder', () => {
    const slots = modelSlotsOf(geometryModelOf([faceOf(0), faceOf(-1, 0)], 1))

    assert.deepEqual(slots, [
      { textureIdx: 0, blend: 'opaque', trans: 1, doubleSided: false },
      { textureIdx: 1, blend: 'opaque', trans: 1, doubleSided: false },
    ])
  })
})

void describe('isTexturedFace', () => {
  void it('says a face of a texture container of the model is textured', () => {
    assert.equal(isTexturedFace({ textureContainers: [{ filename: 'a.bmp' }] }, faceOf(0)), true)
  })

  void it('says a face of the texture container is textured, whatever its flags', () => {
    // the flags of a face do not take the texture away: the trash bag of the game is a model of type 0 faces
    assert.equal(isTexturedFace({ textureContainers: [{ filename: 'a.bmp' }] }, faceOf(0, 0)), true)
  })

  void it('says a face of a texture the model does not have is not textured', () => {
    assert.equal(isTexturedFace({ textureContainers: [{ filename: 'a.bmp' }] }, faceOf(4)), false)
  })
})

void describe('hasPlaceholderFace', () => {
  void it('finds a model with a face the placeholder draws', () => {
    const model = geometryModelOf([faceOf(0), faceOf(-1, 0)], 1)

    assert.equal(hasPlaceholderFace(model), true)
  })

  void it('leaves a model of textures alone', () => {
    const model = geometryModelOf([faceOf(0), faceOf(0)], 1)

    assert.equal(hasPlaceholderFace(model), false)
  })
})

void describe('goreTexturesOf', () => {
  void it('finds the texture of the gore among the textures of the body', () => {
    const gore = goreTexturesOf(modelOf('npc_human_hero_naked_body.bmp', 'npc_gore.bmp'))

    assert.deepEqual([...(gore ?? [])], [1])
  })

  void it('finds every texture of the gore', () => {
    // the model of a spider carries two of them, and the game hides all the faces of the name
    const gore = goreTexturesOf(modelOf('npc_gore.bmp', 'npc_spider_body.bmp', '[blood]_gore_spider.jpg'))

    const found = [...(gore ?? [])].toSorted((a, b) => {
      return a - b
    })

    assert.deepEqual(found, [0, 2])
  })

  void it('matches the name without its case', () => {
    assert.deepEqual([...(goreTexturesOf(modelOf('NPC_GORE.BMP')) ?? [])], [0])
  })

  void it('gives nothing when the model has no gore', () => {
    assert.equal(goreTexturesOf(modelOf('npc_human_hero_naked_body.bmp')), undefined)
  })
})
