import { CanvasTexture, Group, Sprite, SpriteMaterial, type Texture } from 'three'
import type { ArxLight } from 'arx-convert/types'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { t as tr } from '../../../modules/i18n/i18n.ts'
import { lightMarkerSizeOf } from './lightMarkers.ts'

/**
 * The side of the square the ring of the selection is drawn into, in pixels.
 */
const RING_TEXTURE_SIZE = 64

/**
 * How much bigger the ring of a selected light is than its marker.
 */
const RING_SCALE = 1.5

/**
 * The order the rings are drawn in, over the particles and the flares of the lights.
 *
 * @remarks
 * The fire of a light is a layer of additive sprites (10, 20): a ring under it is washed out by the added light, so the
 * rings go after the particles, the way the markers do (2026-12-01, the owner).
 */
const RING_RENDER_ORDER = 22

/**
 * The yellow of the fill of a selected face, and of the ring of a focused light.
 *
 * @remarks
 * The faces paint their selection with the yellow of `Color.yellow` at the 0.35 of the fill, so the ring of a focused
 * light is filled with the same mark (2026-11-18, the owner): the two selections read as one yellow.
 */
const FOCUS_FILL = 'rgba(255, 255, 0, 0.35)'

/**
 * The red of the selected light of a group: the fill and the line of the ring follow the red of the group.
 */
const GROUP_FOCUS_FILL = 'rgba(255, 0, 0, 0.35)'
const GROUP_FOCUS_STROKE = 'rgba(255, 0, 0, 0.95)'
const GROUP_FOCUS_INNER_STROKE = 'rgba(255, 0, 0, 0.45)'

/**
 * The green of the group under the crosshair: the ring of every light of the group.
 */
const GROUP_HOVER_STROKE = 'rgba(0, 255, 0, 0.95)'
const GROUP_HOVER_INNER_STROKE = 'rgba(0, 255, 0, 0.45)'

/**
 * Draws the ring of a light: two circles, so it reads around a marker of any color.
 *
 * @param filled Whether the circle is filled with the color of the focused lights.
 * @param fill The fill of the ring, when it is not the yellow of the focus.
 * @param stroke The color of the main circle.
 * @param innerStroke The color of the inner circle.
 *
 * @returns The ring as a canvas texture, white or with the fill of the focus.
 *
 * @throws When the browser gives no 2D canvas to draw the ring on.
 */
export function createRingTexture(
  filled: boolean,
  fill: string = FOCUS_FILL,
  stroke: string = 'rgba(255, 255, 255, 0.95)',
  innerStroke: string = 'rgba(255, 255, 255, 0.45)',
): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = RING_TEXTURE_SIZE
  canvas.height = RING_TEXTURE_SIZE

  const context = canvas.getContext('2d')

  if (context === null) {
    throw new Error(tr('ui.components.widgets.shared.lightSelectionOverlay.theLightSelectionNeedsA2dCanvas'))
  }

  const center = RING_TEXTURE_SIZE / 2

  if (filled) {
    context.beginPath()
    context.arc(center, center, center - 6, 0, Math.PI * 2)
    context.fillStyle = fill
    context.fill()
  }

  // the dark stroke under the white ones: the ring of a light in a white flame is a white-on-white line without it, and
  // over the dark level the dark stroke only darkens the place a little (2026-12-01, the owner)
  context.beginPath()
  context.arc(center, center, center - 6, 0, Math.PI * 2)
  context.strokeStyle = 'rgba(0, 0, 0, 0.8)'
  context.lineWidth = 7
  context.stroke()

  context.beginPath()
  context.arc(center, center, center - 11, 0, Math.PI * 2)
  context.strokeStyle = 'rgba(0, 0, 0, 0.6)'
  context.lineWidth = 4
  context.stroke()

  context.beginPath()
  context.arc(center, center, center - 6, 0, Math.PI * 2)
  context.strokeStyle = stroke
  context.lineWidth = 4
  context.stroke()

  context.beginPath()
  context.arc(center, center, center - 11, 0, Math.PI * 2)
  context.strokeStyle = innerStroke
  context.lineWidth = 2
  context.stroke()

  const texture = new CanvasTexture(canvas)

  let name = 'light-hover-ring'

  if (filled) {
    name = 'light-focus-ring'
  }

  texture.name = name

  return texture
}

/**
 * The group states of the rings of the lights.
 */
export type LightSelectionStates = {
  /**
   * The selected lights that belong to a group: their ring reads red instead of the yellow of a free pick.
   */
  readonly selectedGroup?: ReadonlySet<number>
  /**
   * The lights of the group under the crosshair: their ring reads green, even around a selected member.
   */
  readonly hoveredGroup?: ReadonlySet<number>
}

/**
 * The ring around the hovered and the selected lights.
 *
 * @remarks
 * The hover and the selection are two states of the same mark: a light under the crosshair gets the white ring (the one
 * the selection had), and the selected lights get the ring filled with the yellow of the selected faces, so the focused
 * light reads as a picked face does (2026-11-18, the owner). The selected state wins: a light that is both hovered and
 * selected is the yellow ring. A member of a group reads like the group: its selected ring is red, and the group under
 * the crosshair draws the green ring around every one of its lights (TODO 379). The rings are not part of the marker
 * itself (a resize of the light is a change of the marker, not of the pick).
 */
export type LightSelectionOverlay = {
  /**
   * The group the rings live in, added to the scene of the view.
   */
  readonly group: Group
  /**
   * Builds the rings of a selection and a hover, from the lights of the level.
   *
   * @param lights The lights of the LLF.
   * @param selected The indices of the selected lights.
   * @param hovered The index of the light under the crosshair, if there is one.
   * @param states The group states of the selection and the hover, when the light is in a group.
   */
  readonly update: (
    lights: readonly ArxLight[],
    selected: ReadonlySet<number>,
    hovered?: number,
    states?: LightSelectionStates,
  ) => void
  /**
   * Takes the rings out of the scene, and lets the textures go.
   */
  readonly dispose: () => void
}

/**
 * Builds the overlay of the light selection.
 *
 * @param fill The fill of the ring of a focused light, when it is not the yellow of the pick.
 *
 * @returns The overlay, with no ring on it.
 */
export function createLightSelectionOverlay(fill?: string): LightSelectionOverlay {
  const hoverTexture = createRingTexture(false)
  const focusTexture = createRingTexture(true, fill)
  const groupFocusTexture = createRingTexture(true, GROUP_FOCUS_FILL, GROUP_FOCUS_STROKE, GROUP_FOCUS_INNER_STROKE)
  const groupHoverTexture = createRingTexture(false, FOCUS_FILL, GROUP_HOVER_STROKE, GROUP_HOVER_INNER_STROKE)
  const group = new Group()
  const sprites: Sprite[] = []

  group.name = 'light-selection'

  function clear(): void {
    for (const sprite of sprites) {
      sprite.material.dispose()
    }

    sprites.length = 0
    group.clear()
  }

  /**
   * Adds the ring of one light to the group.
   *
   * @param light The light of the LLF.
   * @param texture The ring of its state.
   */
  function addRing(light: ArxLight, texture: Texture): void {
    const material = new SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    })
    const sprite = new Sprite(material)
    const size = lightMarkerSizeOf(light) * RING_SCALE

    // the ring belongs to the light display: it stays over the fill of the selected polygons, with the marker, and over
    // the fire of the light (the particles and the flares are under it)
    sprite.renderOrder = RING_RENDER_ORDER
    sprite.scale.set(size, size, 1)
    sprite.position.copy(arxVector3toVector3(light.position))
    group.add(sprite)
    sprites.push(sprite)
  }

  return {
    group,
    update: (
      lights: readonly ArxLight[],
      selected: ReadonlySet<number>,
      hovered?: number,
      states?: LightSelectionStates,
    ): void => {
      clear()

      const selectedGroup = states?.selectedGroup

      for (const index of selected) {
        const light = lights[index]

        if (light === undefined) {
          continue
        }

        if (selectedGroup?.has(index) === true) {
          addRing(light, groupFocusTexture)
        } else {
          addRing(light, focusTexture)
        }
      }

      if (hovered !== undefined && !selected.has(hovered) && selectedGroup?.has(hovered) !== true) {
        const light = lights[hovered]

        if (light !== undefined) {
          addRing(light, hoverTexture)
        }
      }

      for (const index of states?.hoveredGroup ?? []) {
        const light = lights[index]

        if (light !== undefined) {
          addRing(light, groupHoverTexture)
        }
      }
    },
    dispose: (): void => {
      clear()
      hoverTexture.dispose()
      focusTexture.dispose()
      groupFocusTexture.dispose()
      groupHoverTexture.dispose()
    },
  }
}
