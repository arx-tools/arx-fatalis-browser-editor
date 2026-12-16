import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ArxPolygonFlags, type ArxPolygon } from 'arx-convert/types'
import { Box3, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { ArxMap } from '../../../../../src/generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../../src/generator/meshes.ts'
import {
  displaySelectionBoxOf,
  entitySelectionBoxOf,
  facesSelectionBoxOf,
  playerSelectionBoxPartOf,
  selectionBoxOf,
} from '../../../../../src/editor/components/widgets/View3DWidget/selectionBox.ts'

/**
 * Tells whether two numbers are the same up to a small tolerance.
 *
 * @param one The first number.
 * @param other The second number.
 * @param tolerance How far the two may be apart.
 *
 * @returns True when the two numbers are close.
 */
function closeEnough(one: number, other: number, tolerance = 1e-9): boolean {
  return Math.abs(one - other) <= tolerance
}

/**
 * Builds a face of the test, in the coordinates of the level.
 *
 * @param corners The corners, in the order of the polygon.
 * @param quad Whether the face is a quad (the fourth corner is used) or a triangle.
 *
 * @returns The face with those corners and that shape.
 */
function faceOf(corners: ReadonlyArray<readonly [number, number, number]>, quad: boolean): ArxPolygon {
  let flags: number = ArxPolygonFlags.None

  if (quad) {
    flags = ArxPolygonFlags.Quad
  }

  return {
    vertices: corners.map(([x, y, z]) => {
      return { x, y, z, u: 0, v: 0 }
    }),
    flags,
  } as unknown as ArxPolygon
}

function levelOf(parts: {
  readonly polygons?: readonly ArxPolygon[]
  readonly scenePosition?: { readonly x: number; readonly y: number; readonly z: number }
  readonly lights?: ReadonlyArray<{ readonly position: { readonly x: number; readonly y: number; readonly z: number } }>
  readonly entities?: ReadonlyArray<{
    readonly position: { readonly x: number; readonly y: number; readonly z: number }
    readonly orientation: { readonly a: number; readonly b: number; readonly g: number }
  }>
}): ArxMap {
  return {
    entities: parts.entities ?? [],
    lights: parts.lights ?? [],
    player: {
      orientation: { a: 0, b: 0, g: 0 },
      position: { x: 0, y: 0, z: 0 },
    },
    polygons: parts.polygons ?? [],
    scenePosition: parts.scenePosition ?? { x: 0, y: 0, z: 0 },
  } as unknown as ArxMap
}

void describe('playerSelectionBoxPartOf', () => {
  void it('turns the box of the player the way the model stands in the view', () => {
    const local = new Box3(new Vector3(-1, 0, -2), new Vector3(1, 4, 3))
    const spawn = { position: { x: 10, y: 0, z: 20 }, yaw: 90 }
    const selection = entitySelectionBoxOf([playerSelectionBoxPartOf(spawn, local)])
    const scene = arxVector3toVector3(spawn.position)
    const quaternion = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(spawn.yaw - 180))
    const expected = local.clone().applyMatrix4(new Matrix4().compose(scene, quaternion, new Vector3(1, 1, 1)))

    assert.notEqual(selection, undefined)
    assert.ok(closeEnough(selection?.box.min.x ?? 0, expected.min.x))
    assert.ok(closeEnough(selection?.box.min.y ?? 0, expected.min.y))
    assert.ok(closeEnough(selection?.box.min.z ?? 0, expected.min.z))
    assert.ok(closeEnough(selection?.box.max.x ?? 0, expected.max.x))
    assert.ok(closeEnough(selection?.box.max.y ?? 0, expected.max.y))
    assert.ok(closeEnough(selection?.box.max.z ?? 0, expected.max.z))
  })

  void it('marks the box incomplete while the model of the player is missing', () => {
    const selection = entitySelectionBoxOf([playerSelectionBoxPartOf({ position: { x: 0, y: 0, z: 0 }, yaw: 0 })])

    assert.notEqual(selection, undefined)
    assert.equal(selection?.complete, false)
  })
})

void describe('entitySelectionBoxOf', () => {
  void it('takes the box of every model into the box of the group', () => {
    const local = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const selection = entitySelectionBoxOf([
      { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 }, localBounds: local },
      { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 }, localBounds: local },
    ])

    assert.notEqual(selection, undefined)
    assert.equal(selection?.complete, true)
    // the two models stand 10 apart along the X of the game, which is -X in the scene
    assert.ok(closeEnough(selection?.box.min.x ?? 0, -11))
    assert.ok(closeEnough(selection?.box.min.y ?? 0, -1))
    assert.ok(closeEnough(selection?.box.min.z ?? 0, -1))
    assert.ok(closeEnough(selection?.box.max.x ?? 0, 1))
    assert.ok(closeEnough(selection?.box.max.y ?? 0, 1))
    assert.ok(closeEnough(selection?.box.max.z ?? 0, 1))
  })

  void it('reads the middle of the box of the group', () => {
    const local = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
    const selection = entitySelectionBoxOf([
      { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 }, localBounds: local },
      { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 }, localBounds: local },
    ])
    const center = selection?.box.getCenter(new Vector3())

    // the middle of the two places is the X 5 of the game, which is -5 in the scene
    assert.ok(closeEnough(center?.x ?? 0, -5))
    assert.ok(closeEnough(center?.y ?? 0, 0))
    assert.ok(closeEnough(center?.z ?? 0, 0))
  })

  void it('marks the box incomplete while a model box is missing', () => {
    const selection = entitySelectionBoxOf([
      { position: { x: 0, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 } },
      { position: { x: 10, y: 0, z: 0 }, orientation: { a: 0, b: 270, g: 0 } },
    ])

    assert.notEqual(selection, undefined)
    assert.equal(selection?.complete, false)
    // the places stand in the box while the models are on their way
    assert.ok(closeEnough(selection?.box.min.x ?? 0, -10))
    assert.ok(closeEnough(selection?.box.max.x ?? 0, 0))
  })

  void it('gives nothing for an empty selection', () => {
    assert.equal(entitySelectionBoxOf([]), undefined)
  })
})

void describe('facesSelectionBoxOf', () => {
  void it('takes the corners of the selected faces, in the world of the view', () => {
    const face = faceOf(
      [
        [0, 0, 0],
        [2, 0, 0],
        [2, 0, 4],
      ],
      false,
    )
    const box = facesSelectionBoxOf(levelOf({ polygons: [face] }), [0])

    assert.ok(closeEnough(box?.min.x ?? 0, -2))
    assert.ok(closeEnough(box?.min.y ?? 0, 0))
    assert.ok(closeEnough(box?.min.z ?? 0, 0))
    assert.ok(closeEnough(box?.max.x ?? 0, 0))
    assert.ok(closeEnough(box?.max.y ?? 0, 0))
    assert.ok(closeEnough(box?.max.z ?? 0, 4))
  })

  void it('takes the scene position of the level out of the corners', () => {
    const face = faceOf(
      [
        [0, 0, 0],
        [2, 0, 0],
        [2, 0, 4],
      ],
      false,
    )
    const box = facesSelectionBoxOf(levelOf({ polygons: [face], scenePosition: { x: 10, y: 20, z: 30 } }), [0])

    assert.ok(closeEnough(box?.min.x ?? 0, 8))
    assert.ok(closeEnough(box?.min.y ?? 0, 20))
    assert.ok(closeEnough(box?.min.z ?? 0, -30))
    assert.ok(closeEnough(box?.max.x ?? 0, 10))
    assert.ok(closeEnough(box?.max.y ?? 0, 20))
    assert.ok(closeEnough(box?.max.z ?? 0, -26))
  })

  void it('gives nothing when no selected face is in the level', () => {
    assert.equal(facesSelectionBoxOf(levelOf({}), [0]), undefined)
  })
})

void describe('selectionBoxOf', () => {
  void it('takes the faces and the lights into the box of the selection', () => {
    const face = faceOf(
      [
        [0, 0, 0],
        [2, 0, 0],
        [2, 0, 4],
      ],
      false,
    )
    const map = levelOf({ lights: [{ position: { x: 5, y: 0, z: 0 } }], polygons: [face] })
    const selection = selectionBoxOf({
      entities: [],
      faces: [0],
      lights: [0],
      localBoundsOf: () => {
        return undefined
      },
      map,
      playerLocalBoundsOf: undefined,
      spawn: false,
    })

    assert.notEqual(selection, undefined)
    assert.equal(selection?.complete, true)
    assert.ok(closeEnough(selection?.box.min.x ?? 0, -5))
    assert.ok(closeEnough(selection?.box.min.y ?? 0, 0))
    assert.ok(closeEnough(selection?.box.min.z ?? 0, 0))
    assert.ok(closeEnough(selection?.box.max.x ?? 0, 0))
    assert.ok(closeEnough(selection?.box.max.y ?? 0, 0))
    assert.ok(closeEnough(selection?.box.max.z ?? 0, 4))
  })

  void it('marks the box incomplete when the model of a selected entity is missing', () => {
    const map = levelOf({
      entities: [{ orientation: { a: 0, b: 270, g: 0 }, position: { x: 10, y: 0, z: 0 } }],
    })
    const selection = selectionBoxOf({
      entities: [0],
      faces: [],
      lights: [],
      localBoundsOf: () => {
        return undefined
      },
      map,
      playerLocalBoundsOf: undefined,
      spawn: false,
    })

    assert.notEqual(selection, undefined)
    assert.equal(selection?.complete, false)
    assert.ok(closeEnough(selection?.box.min.x ?? 0, -10))
    assert.ok(closeEnough(selection?.box.max.x ?? 0, -10))
  })

  void it('takes the spawn into the box, and marks it incomplete without its model', () => {
    const map = levelOf({})
    const withoutModel = selectionBoxOf({
      entities: [],
      faces: [],
      lights: [],
      localBoundsOf: () => {
        return undefined
      },
      map,
      playerLocalBoundsOf: undefined,
      spawn: true,
    })
    const withModel = selectionBoxOf({
      entities: [],
      faces: [],
      lights: [],
      localBoundsOf: () => {
        return undefined
      },
      map,
      playerLocalBoundsOf: new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)),
      spawn: true,
    })

    assert.notEqual(withoutModel, undefined)
    assert.equal(withoutModel?.complete, false)
    assert.notEqual(withModel, undefined)
    assert.equal(withModel?.complete, true)
  })

  void it('reads a box around a selection of lights alone', () => {
    const map = levelOf({ lights: [{ position: { x: 5, y: 0, z: 0 } }] })
    const selection = selectionBoxOf({
      entities: [],
      faces: [],
      lights: [0],
      localBoundsOf: () => {
        return undefined
      },
      map,
      playerLocalBoundsOf: undefined,
      spawn: false,
    })

    assert.notEqual(selection, undefined)
    assert.equal(selection?.complete, true)
    assert.ok(closeEnough(selection?.box.min.x ?? 0, -5))
    assert.ok(closeEnough(selection?.box.max.x ?? 0, -5))
  })

  void it('gives nothing for an empty selection', () => {
    const selection = selectionBoxOf({
      entities: [],
      faces: [],
      lights: [],
      localBoundsOf: () => {
        return undefined
      },
      map: levelOf({}),
      playerLocalBoundsOf: undefined,
      spawn: false,
    })

    assert.equal(selection, undefined)
  })
})

void describe('displaySelectionBoxOf', () => {
  void it('grows a flat box to a visible thickness around its center', () => {
    const shown = displaySelectionBoxOf(new Box3(new Vector3(0, 0, 0), new Vector3(100, 100, 0)))
    const center = shown.getCenter(new Vector3())
    const size = shown.getSize(new Vector3())

    assert.ok(closeEnough(center.x, 50))
    assert.ok(closeEnough(center.y, 50))
    assert.ok(closeEnough(center.z, 0))
    assert.ok(closeEnough(size.x, 100))
    assert.ok(closeEnough(size.y, 100))
    assert.ok(closeEnough(size.z, 20))
  })

  void it('grows a small box to the smallest visible size on every axis', () => {
    const shown = displaySelectionBoxOf(new Box3(new Vector3(0, 0, 0), new Vector3(5, 5, 5)))
    const center = shown.getCenter(new Vector3())
    const size = shown.getSize(new Vector3())

    assert.ok(closeEnough(center.x, 2.5))
    assert.ok(closeEnough(center.y, 2.5))
    assert.ok(closeEnough(center.z, 2.5))
    assert.ok(closeEnough(size.x, 20))
    assert.ok(closeEnough(size.y, 20))
    assert.ok(closeEnough(size.z, 20))
  })

  void it('keeps a box that is large enough as it is', () => {
    const box = new Box3(new Vector3(0, 0, 0), new Vector3(100, 100, 100))
    const shown = displaySelectionBoxOf(box)

    assert.ok(shown.equals(box))
  })
})
