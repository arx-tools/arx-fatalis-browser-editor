import { CanvasTexture, FrontSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import { t as tr } from '../../../i18n/i18n.ts'

/**
 * The width and the height of the sign, in the units of the level.
 *
 * @remarks
 * A human of the game is 180 units tall, so the sign is a little under half a person: big enough to find the place of
 * the entity from the crosshair, and small enough to stand in the room it is in.
 */
const MISSING_MODEL_WIDTH = 80

const MISSING_MODEL_HEIGHT = 50

/**
 * The side of the canvas the sign is drawn on, in pixels.
 *
 * @remarks
 * The sign is 80×50 units, so the canvas is drawn at 512×320: about six pixels for a unit, which keeps the text crisp
 * from the distance the author stands at.
 */
const MISSING_MODEL_CANVAS_WIDTH = 512

const MISSING_MODEL_CANVAS_HEIGHT = 320

/**
 * The two lines of the sign.
 */
const MISSING_MODEL_LINES = ['Missing', 'Model'] as const

/**
 * Draws the sign of a missing model onto a canvas.
 *
 * @remarks
 * A level names its interactive objects, and the data directory may not have the FTL of one of them: the place of the
 * entity is a hole in the level, and the author has to see it (2026-11-30, the owner: the error model of Garry's Mod, a
 * sign with the words on it). The board is dark with a red edge, and the text is red, the way an error model reads.
 *
 * @param context The 2D context of the canvas.
 */
export function drawMissingModel(context: CanvasRenderingContext2D): void {
  context.fillStyle = 'rgba(18, 18, 18, 0.86)'
  context.fillRect(0, 0, MISSING_MODEL_CANVAS_WIDTH, MISSING_MODEL_CANVAS_HEIGHT)

  context.strokeStyle = '#ff3b30'
  context.lineWidth = 10
  context.strokeRect(5, 5, MISSING_MODEL_CANVAS_WIDTH - 10, MISSING_MODEL_CANVAS_HEIGHT - 10)

  context.fillStyle = '#ff3b30'
  context.font = 'bold 96px "Segoe UI", system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'

  // the two lines sit a little above and below the middle of the board
  const shares = [0.36, 0.68] as const

  for (const [index, line] of MISSING_MODEL_LINES.entries()) {
    context.fillText(line, MISSING_MODEL_CANVAS_WIDTH / 2, MISSING_MODEL_CANVAS_HEIGHT * shares[index])
  }
}

/**
 * Builds the sign of a missing model.
 *
 * @remarks
 * The sign is **two planes** with the same material, one facing each way: the text reads from the front and from the
 * back. A plane is a mesh, so the outline of the entities takes it like the meshes of a model: the sign of a missing
 * model gets the same white line of the hover and the yellow line of the selection as any other model (2026-11-30, the
 * owner). The group is at the origin, standing on the floor (the place the models of the entities are put at), so the
 * caller moves it to the place and the angle of the entity like any other model template.
 *
 * @param canvas The canvas to draw the sign on; the browser makes one, and the tests hand in a fake.
 *
 * @returns The group of the sign, standing on the floor at the origin.
 *
 * @throws When the browser gives no 2D canvas to draw the sign on.
 */
export function createMissingModel(canvas: HTMLCanvasElement = document.createElement('canvas')): Group {
  canvas.width = MISSING_MODEL_CANVAS_WIDTH
  canvas.height = MISSING_MODEL_CANVAS_HEIGHT

  const context = canvas.getContext('2d')

  if (context === null) {
    throw new Error(tr('ui.modules.level.entities.interactiveModel.missingModel.theSignOfAMissingModelNeedsA2dCanvas'))
  }

  drawMissingModel(context)

  const texture = new CanvasTexture(canvas)

  texture.name = 'missing-model-sign'
  texture.colorSpace = SRGBColorSpace

  const material = new MeshBasicMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.1,
    depthWrite: false,
    side: FrontSide,
    toneMapped: false,
  })
  const geometry = new PlaneGeometry(MISSING_MODEL_WIDTH, MISSING_MODEL_HEIGHT)
  const group = new Group()

  group.name = 'missing-model'

  for (const turn of [0, Math.PI]) {
    const sign = new Mesh(geometry, material)

    sign.name = 'missing-model-sign'
    // the bottom of the sign is the origin, the place the models are put at
    sign.position.set(0, MISSING_MODEL_HEIGHT / 2, 0)
    sign.rotation.y = turn
    group.add(sign)
  }

  return group
}
