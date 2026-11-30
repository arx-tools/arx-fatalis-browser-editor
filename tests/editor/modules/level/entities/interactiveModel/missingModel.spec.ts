import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import {
  createMissingModel,
  drawMissingModel,
} from '../../../../../../src/editor/modules/level/entities/interactiveModel/missingModel.ts'

/**
 * What the fake 2D context of the tests records.
 */
type DrawnContext = CanvasRenderingContext2D & {
  readonly texts: Array<{ readonly text: string; readonly x: number; readonly y: number }>
  readonly rectangles: Array<{ readonly kind: 'fill' | 'stroke'; readonly x: number; readonly y: number }>
}

/**
 * Builds a 2D context that records the calls instead of drawing them.
 *
 * @returns The context and the arrays it writes into.
 */
function drawnContextOf(): DrawnContext {
  const texts: Array<{ text: string; x: number; y: number }> = []
  const rectangles: Array<{ kind: 'fill' | 'stroke'; x: number; y: number }> = []
  const context = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    font: '',
    textAlign: '',
    textBaseline: '',
    fillRect: (x: number, y: number): void => {
      rectangles.push({ kind: 'fill', x, y })
    },
    strokeRect: (x: number, y: number): void => {
      rectangles.push({ kind: 'stroke', x, y })
    },
    fillText: (text: string, x: number, y: number): void => {
      texts.push({ text, x, y })
    },
    texts,
    rectangles,
  }

  return context as unknown as DrawnContext
}

/**
 * Builds a canvas whose 2D context is the fake.
 *
 * @param context The context to give back, or `null` for a canvas without one.
 *
 * @returns The fake canvas.
 */
function canvasOf(context: CanvasRenderingContext2D | null): HTMLCanvasElement {
  return {
    width: 0,
    height: 0,
    getContext: (kind: string): CanvasRenderingContext2D | null => {
      if (kind === '2d') {
        return context
      }

      return null
    },
  } as unknown as HTMLCanvasElement
}

void describe('drawMissingModel', () => {
  void it('draws the board and the two lines of the sign', () => {
    const context = drawnContextOf()

    drawMissingModel(context)

    assert.equal(context.fillStyle, '#ff3b30')
    assert.equal(context.textAlign, 'center')
    assert.equal(context.textBaseline, 'middle')

    // the board, with the edge of the red border inside it
    assert.deepEqual(
      context.rectangles.map((rectangle) => {
        return [rectangle.kind, rectangle.x, rectangle.y]
      }),
      [
        ['fill', 0, 0],
        ['stroke', 5, 5],
      ],
    )

    assert.deepEqual(
      context.texts.map((text) => {
        return text.text
      }),
      ['Missing', 'Model'],
    )

    assert.ok(
      context.texts.every((text) => {
        return text.x === 256
      }),
    )

    assert.equal(context.texts[0].y, 320 * 0.36)
    assert.equal(context.texts[1].y, 320 * 0.68)
  })
})

void describe('createMissingModel', () => {
  void it('builds two planes that stand on the floor of the place', () => {
    const canvas = canvasOf(drawnContextOf())
    const group = createMissingModel(canvas)
    const [front, back] = group.children

    // the size of the canvas the sign was drawn on
    assert.equal(canvas.width, 512)
    assert.equal(canvas.height, 320)

    assert.equal(group.children.length, 2)
    assert.ok(front instanceof Mesh)
    assert.ok(back instanceof Mesh)

    // the two planes share the geometry and the material of the sign
    assert.equal(front.geometry, back.geometry)
    assert.equal(front.material, back.material)
    assert.ok(front.geometry instanceof PlaneGeometry)
    assert.equal(front.geometry.parameters.width, 80)
    assert.equal(front.geometry.parameters.height, 50)

    // the bottom of the sign is the origin, the place the models are put at
    assert.deepEqual([front.position.x, front.position.y, front.position.z], [0, 25, 0])
    assert.deepEqual([back.position.x, back.position.y, back.position.z], [0, 25, 0])

    // the front faces one way, the back the other, so the text reads from both sides
    assert.equal(front.rotation.y, 0)
    assert.ok(Math.abs(back.rotation.y - Math.PI) < 1e-12)

    assert.ok(front.material instanceof MeshBasicMaterial)
    assert.ok(front.material.map instanceof CanvasTexture)
    assert.equal(front.material.map.image, canvas)
    assert.equal(front.material.map.colorSpace, SRGBColorSpace)
    assert.equal(front.material.transparent, true)
    assert.equal(front.material.alphaTest, 0.1)
    assert.equal(front.material.depthWrite, false)
    assert.equal(front.material.toneMapped, false)
  })

  void it('throws when the browser gives no 2D canvas', () => {
    assert.throws(() => {
      return createMissingModel(canvasOf(null))
    }, /2D canvas/u)
  })
})
