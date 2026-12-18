import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Sphere, Vector3 } from 'three'
import type { ArxInteractiveObject, ArxVector3 } from 'arx-convert/types'
import type { ArxMap } from '../../../../../src/generator/ArxMap.ts'
import { placeByEntityAngles } from '../../../../../src/editor/modules/level/entities/interactiveModel/views.ts'
import {
  entityModelHitAt,
  entityModelIndexAt,
  localBoundsOfEntityModel,
  updateEntityModelVisibility,
  updateEntityModels,
} from '../../../../../src/editor/modules/level/entities/entityModels.ts'

/**
 * The place the models of the tests stand at: the middle of the view.
 */
const ORIGIN: ArxVector3 = { x: 0, y: 0, z: 0 }

/**
 * Fills every field of an interactive object, so a test changes only what it needs.
 *
 * @param overrides The fields the test changes.
 *
 * @returns The interactive object of the DLF.
 */
function entity(overrides: Partial<ArxInteractiveObject> = {}): ArxInteractiveObject {
  return {
    name: 'npc/human_base',
    position: ORIGIN,
    orientation: { a: 0, b: 0, g: 0 },
    identifier: 1,
    ...overrides,
  }
}

/**
 * Builds the model of an entity, the way the load of the level clones it.
 *
 * @param index The index of the entity in the DLF list.
 * @param place The local place of the entity, in the space of the level.
 *
 * @returns The group of the model, with a box in it.
 */
function instanceAt(index: number, place: ArxVector3 = ORIGIN): Group {
  const instance = new Group()

  instance.position.set(place.x, place.y, place.z)
  instance.userData.entityIndex = index
  instance.userData.bounds = new Sphere(new Vector3(0, 0, 0), 20)
  instance.userData.localBounds = new Box3(new Vector3(-5, -5, -5), new Vector3(5, 5, 5))
  instance.add(new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial()))

  return instance
}

/**
 * Wraps the models of the entities into the group the view has.
 *
 * @param instances The model of every entity of the level.
 *
 * @returns The group of the models, with its matrices written.
 */
function modelsOf(...instances: Group[]): Group {
  const models = new Group()

  for (const instance of instances) {
    models.add(instance)
  }

  models.updateMatrixWorld(true)

  return models
}

/**
 * A camera at the origin, looking along the negative Z axis, the way the view looks.
 *
 * @returns The camera of the test.
 */
function cameraOf(): PerspectiveCamera {
  return new PerspectiveCamera(75, 1, 0.1, 1000)
}

/**
 * A box of the level, at a place along the view of the camera.
 *
 * @param z How far the box stands in front of the camera.
 *
 * @returns The mesh of the box, with its matrices written.
 */
function wallAt(z: number): Mesh {
  const mesh = new Mesh(new BoxGeometry(100, 100, 10), new MeshBasicMaterial())

  mesh.position.set(0, 0, z)
  mesh.updateMatrixWorld()

  return mesh
}

void describe('updateEntityModels', () => {
  void it('moves the model to the place of the entity', () => {
    const instance = instanceAt(0)
    const models = modelsOf(instance)
    const moved = entity({ position: { x: 100, y: 200, z: 300 } })

    updateEntityModels(models, [moved])

    // the DLF keeps the place in the game's space, and the scene mirrors the two axes
    assert.deepEqual(instance.position, new Vector3(-100, -200, 300))
  })

  void it('turns the model the way the game turns the entity', () => {
    const instance = instanceAt(0)
    const models = modelsOf(instance)
    const turned = entity({ orientation: { a: 10, b: 45, g: -20 } })
    const expected = new Group()

    placeByEntityAngles(expected, turned.orientation)
    updateEntityModels(models, [turned])

    assert.notStrictEqual(instance.quaternion, undefined)
    assert.ok(Math.abs(instance.quaternion.x - expected.quaternion.x) < 1e-6)
    assert.ok(Math.abs(instance.quaternion.y - expected.quaternion.y) < 1e-6)
    assert.ok(Math.abs(instance.quaternion.z - expected.quaternion.z) < 1e-6)
    assert.ok(Math.abs(instance.quaternion.w - expected.quaternion.w) < 1e-6)
  })

  void it('leaves a child of the group without an index alone', () => {
    const stray = new Group()
    const models = modelsOf(instanceAt(0), stray)

    updateEntityModels(models, [entity({ position: { x: 10, y: 0, z: 0 } })])

    assert.deepEqual(stray.position, new Vector3(0, 0, 0))
  })

  void it('leaves a model the list no longer has alone', () => {
    const instance = instanceAt(3, { x: 1, y: 2, z: 3 })
    const models = modelsOf(instance)

    updateEntityModels(models, [entity()])

    assert.deepEqual(instance.position, new Vector3(1, 2, 3))
  })
})

void describe('localBoundsOfEntityModel', () => {
  void it('reads the local box of the model of the entity', () => {
    const instance = instanceAt(2)
    const models = modelsOf(instance)

    assert.equal(localBoundsOfEntityModel(models, 2), instance.userData.localBounds)
    assert.equal(localBoundsOfEntityModel(models, 3), undefined)
    assert.equal(localBoundsOfEntityModel(undefined, 2), undefined)
  })

  void it('gives nothing for a model without a local box', () => {
    const instance = instanceAt(0)

    delete instance.userData.localBounds

    assert.equal(localBoundsOfEntityModel(modelsOf(instance), 0), undefined)
  })
})

void describe('entityModelHitAt', () => {
  void it('reads the entity under the crosshair, with the distance of its model', () => {
    const models = modelsOf(instanceAt(2, { x: 0, y: 0, z: -50 }))
    const hit = entityModelHitAt(cameraOf(), models, [])
    const distance = hit?.distance ?? 0

    assert.equal(hit?.index, 2)
    // the box of the test is 10 wide: the ray meets its face 5 units before its middle
    assert.ok(Math.abs(distance - 45) < 0.001)
  })

  void it('gives nothing when the crosshair misses the models', () => {
    const models = modelsOf(instanceAt(0, { x: 100, y: 0, z: -50 }))

    assert.equal(entityModelHitAt(cameraOf(), models, []), undefined)
  })

  void it('leaves a model of a hidden entity out of the pick', () => {
    const hidden = instanceAt(0, { x: 0, y: 0, z: -50 })

    hidden.visible = false

    assert.equal(entityModelHitAt(cameraOf(), modelsOf(hidden), []), undefined)
  })
})

void describe('entityModelIndexAt', () => {
  void it('reads the entity whose model stands under the crosshair', () => {
    const models = modelsOf(instanceAt(2, { x: 0, y: 0, z: -50 }))

    assert.equal(entityModelIndexAt(cameraOf(), models, []), 2)
  })

  void it('takes the nearer of the two models under the crosshair', () => {
    const models = modelsOf(instanceAt(0, { x: 0, y: 0, z: -30 }), instanceAt(1, { x: 0, y: 0, z: -60 }))

    assert.equal(entityModelIndexAt(cameraOf(), models, []), 0)
  })

  void it('gives nothing to pick when the crosshair misses the models', () => {
    const models = modelsOf(instanceAt(0, { x: 100, y: 0, z: -50 }))

    assert.equal(entityModelIndexAt(cameraOf(), models, []), undefined)
  })

  void it('leaves the models alone while the switch of the entities is off', () => {
    const models = modelsOf(instanceAt(0, { x: 0, y: 0, z: -50 }))

    models.visible = false

    assert.equal(entityModelIndexAt(cameraOf(), models, []), undefined)
  })

  void it('leaves a model behind the level alone: the wall is what the author looks at', () => {
    const models = modelsOf(instanceAt(0, { x: 0, y: 0, z: -50 }))

    assert.equal(entityModelIndexAt(cameraOf(), models, [wallAt(-10)]), undefined)
  })

  void it('takes the model in front of the level', () => {
    const models = modelsOf(instanceAt(0, { x: 0, y: 0, z: -10 }))

    assert.equal(entityModelIndexAt(cameraOf(), models, [wallAt(-50)]), 0)
  })

  void it('skips a model whose bounds the load could not read', () => {
    const instance = instanceAt(0, { x: 0, y: 0, z: -50 })

    delete instance.userData.bounds

    const models = modelsOf(instance)

    assert.equal(entityModelIndexAt(cameraOf(), models, []), undefined)
  })

  void it('skips a child of the group without an index', () => {
    const stray = new Group()

    stray.userData.bounds = new Sphere(new Vector3(0, 0, 0), 20)
    stray.add(new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial()))

    const models = modelsOf(stray)

    assert.equal(entityModelIndexAt(cameraOf(), models, []), undefined)
  })
})

void describe('updateEntityModelVisibility', () => {
  void it('turns the models of the hidden entities off and the others on', () => {
    const hidden = entity()
    const visible = entity({ name: 'npc/other' })
    const map = {
      entities: [hidden, visible],
      isHiddenEntity: (candidate: ArxInteractiveObject): boolean => {
        return candidate === hidden
      },
    } as unknown as ArxMap
    const models = modelsOf(instanceAt(0), instanceAt(1))

    updateEntityModelVisibility(models, map)

    assert.equal(models.children.at(0)?.visible, false)
    assert.equal(models.children.at(1)?.visible, true)
  })

  void it('leaves the models the scripts hide off until the hidden entities are shown', () => {
    const scriptHidden = entity()
    const visible = entity({ name: 'npc/other' })
    const map = {
      entities: [scriptHidden, visible],
      isHiddenEntity: (): boolean => {
        return false
      },
    } as unknown as ArxMap
    const hiddenInstance = instanceAt(0)
    const visibleInstance = instanceAt(1)
    const models = modelsOf(hiddenInstance, visibleInstance)

    hiddenInstance.userData.scriptHidden = true

    updateEntityModelVisibility(models, map, false)

    assert.equal(models.children.at(0)?.visible, false)
    assert.equal(models.children.at(1)?.visible, true)

    updateEntityModelVisibility(models, map, true)

    assert.equal(models.children.at(0)?.visible, true)
    assert.equal(models.children.at(1)?.visible, true)
  })

  void it('shows a model of a hidden group when the hidden entities are shown', () => {
    const hidden = entity()
    const visible = entity({ name: 'npc/other' })
    const map = {
      entities: [hidden, visible],
      isHiddenEntity: (candidate: ArxInteractiveObject): boolean => {
        return candidate === hidden
      },
    } as unknown as ArxMap
    const hiddenInstance = instanceAt(0)
    const visibleInstance = instanceAt(1)
    const models = modelsOf(hiddenInstance, visibleInstance)

    hiddenInstance.userData.scriptHidden = true

    updateEntityModelVisibility(models, map, true)

    assert.equal(models.children.at(0)?.visible, true)
    assert.equal(models.children.at(1)?.visible, true)
  })
})
