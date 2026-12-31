import {
  AddEquation,
  CanvasTexture,
  Color,
  CustomBlending,
  Group,
  OneMinusDstColorFactor,
  OneMinusSrcColorFactor,
  Raycaster,
  Sprite,
  SpriteMaterial,
  Vector2,
  type Camera,
  type Texture,
} from 'three'
import { ArxLightFlags, type ArxLight } from 'arx-convert/types'
import { isDynamicLightsVisible, isStaticLightsVisible } from '../../../modules/level/edit/dynamicLights.ts'
import { lightingProfile, readsPalette } from '../../../modules/level/edit/lightingProfile.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import { t as tr } from '../../../modules/i18n/i18n.ts'

/**
 * How much of a light's `fallStart` a marker takes, in world units.
 *
 * @remarks
 * The owner asked for a marker whose size follows the `fallStart` of the light (2026-11-17): a big light (a bonfire) is
 * a bigger sparkle than a candle, and the walkable view reads the same scale at every distance. The factor keeps the
 * sparkle a marker, and not a ball of the size of the light's full intensity sphere.
 */
const LIGHT_MARKER_SIZE = 0.2

/**
 * The size of the smallest marker, in world units: a light without a falloff still has a point to show.
 */
const LIGHT_MARKER_MIN_SIZE = 6

/**
 * The side of the square the marker textures are drawn into, in pixels.
 *
 * @remarks
 * A marker is magnified by the view when the camera stands close to it: at 64 pixels the bands of the halo's gradient
 * showed as a jagged edge there, and the 256 of the marker draws a smooth one (2026-12-01, the owner).
 */
const LIGHT_MARKER_TEXTURE_SIZE = 256

/**
 * How much bigger the drawing of a shape is than the 64 pixels it was first drawn in: the fixed sizes of the shapes (a
 * stroke, the gaps of a bulb) are multiplied by it.
 */
const MARKER_SCALE = LIGHT_MARKER_TEXTURE_SIZE / 64

/**
 * The gray a marker takes when the light of its group is switched off.
 *
 * @remarks
 * The static and the dynamic layer have a switch of their own: a light of a switched off layer is still in the level, so
 * its marker stays on the screen, but gray and more transparent so it reads as disabled.
 */
const DISABLED_MARKER_COLOR = new Color(0.55, 0.55, 0.55)

/**
 * The same gray as {@link DISABLED_MARKER_COLOR}, as a css color.
 *
 * @remarks
 * The fixed views draw their dots on a 2D canvas, and not the sprites of the walkable view: the two must read the same,
 * so the gray is written once and read both ways.
 */
export const DISABLED_MARKER_GRAY = '#8c8c8c'

/**
 * The opacity of a disabled marker.
 *
 * @remarks
 * The disabled markers keep their place on the screen at this opacity: the author finds the light, hovers it and picks
 * it, and can turn it into a semi-dynamic one.
 */
export const DISABLED_MARKER_OPACITY = 0.3

/**
 * The shape of a marker needs a color of its own: the textures are white, and the fixed views draw the shape directly.
 */
type MarkerColor = {
  readonly r: number
  readonly g: number
  readonly b: number
}

/**
 * The white of the marker textures.
 */
const WHITE: MarkerColor = { r: 255, g: 255, b: 255 }

/**
 * Makes a css color of a marker color and an alpha, with the color already multiplied by it.
 *
 * @remarks
 * The markers are drawn as the difference of their color and the picture under them (a white marker over a white flame
 * is a white-on-white line), and the difference blend ignores the alpha of the sprite: the soft edge of a glow has to be
 * in the RGB, or the whole square of the texture would darken the picture (2026-12-01, the owner).
 *
 * @param color The RGB the shape is drawn with.
 * @param alpha The alpha of the part of the shape.
 *
 * @returns The css color, with the channels premultiplied by the alpha.
 */
function rgbaOf(color: MarkerColor, alpha: number): string {
  const red = Math.round(color.r * alpha)
  const green = Math.round(color.g * alpha)
  const blue = Math.round(color.b * alpha)

  return `rgba(${red.toString()}, ${green.toString()}, ${blue.toString()}, ${alpha.toString()})`
}

/**
 * The shapes a light marker can take, by the flags of the light.
 */
export type LightMarkerShape = 'star' | 'bulb' | 'flame' | 'flameCrossed'

/**
 * The texture of every shape of a light marker, shared by the sprites.
 *
 * @remarks
 * The caller makes the set once (a level load), gives it to every marker and disposes it when the view goes away: the
 * textures are white, so the material of a sprite gives them the color of its light.
 */
export type LightMarkerTextures = Record<LightMarkerShape, Texture>

/**
 * The size a light's marker takes from the light.
 *
 * @param light The light of the LLF.
 *
 * @returns The width and height of the sprite, in world units.
 */
export function lightMarkerSizeOf(light: ArxLight): number {
  return Math.max(LIGHT_MARKER_MIN_SIZE, light.fallStart * LIGHT_MARKER_SIZE)
}

/**
 * The color a light's marker takes from the light.
 *
 * @param light The light of the LLF.
 *
 * @returns The color of the sprite material, from the 0..255 channels of the LLF.
 */
export function lightMarkerColorOf(light: ArxLight): Color {
  return new Color(light.color.r / 255, light.color.g / 255, light.color.b / 255)
}

/**
 * The shape a light's marker takes, from the flags of the light.
 *
 * @remarks
 * The owner's choice (2026-11-17): the shape, not the color, tells the kinds apart, and the flags have a priority:
 * a light that starts extinguished is a crossed out flame, a light that can be doused or burns is a flame, the
 * semi-dynamic lights are bulbs, and every other light keeps the sparkle of the static ones. A flame wins over the
 * bulb of the same light, because the fire is what the light does.
 *
 * @param light The light of the LLF.
 *
 * @returns The shape the sprite takes: a sparkle, a bulb, a flame or a crossed out flame.
 */
export function lightMarkerShapeOf(light: ArxLight): LightMarkerShape {
  if ((light.flags & ArxLightFlags.StartExtinguished) !== 0) {
    return 'flameCrossed'
  }

  if ((light.flags & (ArxLightFlags.Extinguishable | ArxLightFlags.SpawnFire)) !== 0) {
    return 'flame'
  }

  if ((light.flags & ArxLightFlags.SemiDynamic) !== 0) {
    return 'bulb'
  }

  return 'star'
}

/**
 * Makes the canvas of a marker texture.
 *
 * @returns The canvas, and its 2D context.
 *
 * @throws When the browser gives no 2D canvas to draw the marker on.
 */
function markerCanvasOf(): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')

  canvas.width = LIGHT_MARKER_TEXTURE_SIZE
  canvas.height = LIGHT_MARKER_TEXTURE_SIZE

  const context = canvas.getContext('2d')

  if (context === null) {
    throw new Error(tr('ui.components.widgets.shared.lightMarkers.theLightMarkerNeedsA2dCanvas'))
  }

  return { canvas, context }
}

/**
 * How many stops the halo of a marker is drawn with: the more of them, the smoother the edge of the light.
 */
const GLOW_STEPS = 24

/**
 * Draws a soft halo around the icon of a marker.
 *
 * @param context The 2D context of the texture.
 * @param center The middle of the square.
 * @param strength The alpha of the middle of the halo.
 * @param color The RGB the shape is drawn with.
 */
function drawGlow(context: CanvasRenderingContext2D, center: number, strength: number, color: MarkerColor): void {
  const glow = context.createRadialGradient(center, center, 0, center, center, center)

  // the falloff of the halo: a cubic curve in small steps, so the edge of the light is a gradient and not a ring of
  // bands (the difference blend shows every step of it over the dark level, 2026-12-01, the owner)
  for (let step = 0; step <= GLOW_STEPS; step = step + 1) {
    const at = step / GLOW_STEPS
    const share = (1 - at) ** 3

    glow.addColorStop(at, rgbaOf(color, strength * share))
  }

  // the canvas dithers a gradient, and the difference blend shows the dots of it over the dark level: a small blur
  // makes the edge of the light a gradient again (2026-12-01, the owner)
  context.filter = 'blur(2px)'
  context.fillStyle = glow
  context.fillRect(0, 0, LIGHT_MARKER_TEXTURE_SIZE, LIGHT_MARKER_TEXTURE_SIZE)
  context.filter = 'none'
}

/**
 * Draws the sparkle of the static lights: four thin arms around a bright center.
 *
 * @remarks
 * The shape is the one the game's own light debug display shows (2026-11-17, the owner's reference): the four arms and
 * the halo the static lights keep.
 *
 * @param context The 2D context of the texture.
 * @param center The middle of the square.
 * @param color The RGB the shape is drawn with.
 */
function drawStar(context: CanvasRenderingContext2D, center: number, color: MarkerColor): void {
  drawGlow(context, center, 1, color)

  const starInset = 2 * MARKER_SCALE

  context.translate(center, center)
  context.beginPath()

  for (let index = 0; index < 8; index++) {
    const angle = (Math.PI / 4) * index

    let radius = center * 0.12

    if (index % 2 === 0) {
      radius = center - starInset
    }

    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius

    if (index === 0) {
      context.moveTo(x, y)
    } else {
      context.lineTo(x, y)
    }
  }

  context.closePath()
  context.fillStyle = rgbaOf(color, 0.95)
  context.fill()
}

/**
 * Draws the bulb of the semi-dynamic lights.
 *
 * @param context The 2D context of the texture.
 * @param center The middle of the square.
 * @param color The RGB the shape is drawn with.
 */
function drawBulb(context: CanvasRenderingContext2D, center: number, color: MarkerColor): void {
  drawGlow(context, center, 0.35, color)

  const lift = 4 * MARKER_SCALE
  const stemLeft = 5 * MARKER_SCALE
  const stemTop = 9 * MARKER_SCALE
  const stemWidth = 10 * MARKER_SCALE
  const stemHeight = 9 * MARKER_SCALE
  const gapLeft = 6 * MARKER_SCALE
  const gapTop = 12 * MARKER_SCALE
  const gapStep = 16 * MARKER_SCALE
  const gapWidth = 12 * MARKER_SCALE
  const gapHeight = 2 * MARKER_SCALE

  context.fillStyle = rgbaOf(color, 0.95)
  context.beginPath()
  context.arc(center, center - lift, center * 0.4, 0, Math.PI * 2)
  context.fill()
  context.fillRect(center - stemLeft, center + stemTop, stemWidth, stemHeight)

  // the two gaps of the screw base: the bulb reads as a bulb, not as a circle with a block under it
  context.globalCompositeOperation = 'destination-out'
  context.fillStyle = 'rgba(0, 0, 0, 1)'
  context.fillRect(center - gapLeft, center + gapTop, gapWidth, gapHeight)
  context.fillRect(center - gapLeft, center + gapStep, gapWidth, gapHeight)
  context.globalCompositeOperation = 'source-over'
}

/**
 * Lays the outline of a flame on the context.
 *
 * @param context The 2D context of the texture.
 * @param center The middle of the square.
 */
function flamePathOf(context: CanvasRenderingContext2D, center: number): void {
  const size = center * 2

  context.beginPath()
  context.moveTo(center, size * 0.1)
  context.bezierCurveTo(size * 0.74, size * 0.3, size * 0.72, size * 0.62, size * 0.62, size * 0.78)
  context.bezierCurveTo(size * 0.58, size * 0.83, size * 0.53, size * 0.82, center, size * 0.73)
  context.bezierCurveTo(size * 0.47, size * 0.82, size * 0.42, size * 0.83, size * 0.38, size * 0.78)
  context.bezierCurveTo(size * 0.28, size * 0.62, size * 0.26, size * 0.3, center, size * 0.1)
  context.closePath()
}

/**
 * Draws the flame of a light that burns or can be doused.
 *
 * @param context The 2D context of the texture.
 * @param center The middle of the square.
 * @param color The RGB the shape is drawn with.
 */
function drawFlame(context: CanvasRenderingContext2D, center: number, color: MarkerColor): void {
  drawGlow(context, center, 0.3, color)

  flamePathOf(context, center)
  context.fillStyle = rgbaOf(color, 0.95)
  context.fill()
}

/**
 * Draws the crossed out flame of a light that starts extinguished.
 *
 * @remarks
 * The flame is an outline, not a filled shape, and a diagonal line goes through it: the additive blending of the marker
 * keeps the empty middle dark, so the icon reads as "this light does not burn".
 *
 * @param context The 2D context of the texture.
 * @param center The middle of the square.
 * @param color The RGB the shape is drawn with.
 */
function drawFlameCrossed(context: CanvasRenderingContext2D, center: number, color: MarkerColor): void {
  drawGlow(context, center, 0.18, color)

  flamePathOf(context, center)
  context.strokeStyle = rgbaOf(color, 0.9)
  context.lineWidth = 3 * MARKER_SCALE
  context.stroke()

  context.beginPath()
  context.moveTo(center * 0.52, center * 1.52)
  context.lineTo(center * 1.48, center * 0.48)
  context.stroke()
}

/**
 * Draws the shape of a marker in the square of the texture.
 *
 * @param context The 2D context of the texture.
 * @param shape The shape to draw.
 * @param center The middle of the square.
 * @param color The RGB the shape is drawn with.
 */
function drawShape(
  context: CanvasRenderingContext2D,
  shape: LightMarkerShape,
  center: number,
  color: MarkerColor,
): void {
  switch (shape) {
    case 'star': {
      drawStar(context, center, color)

      break
    }

    case 'bulb': {
      drawBulb(context, center, color)

      break
    }

    case 'flame': {
      drawFlame(context, center, color)

      break
    }

    case 'flameCrossed': {
      drawFlameCrossed(context, center, color)

      break
    }
  }
}

/**
 * Draws the shape of a marker at a size, for a 2D canvas.
 *
 * @remarks
 * The fixed views draw the same shapes as the walkable view, but as 2D icons over their canvas: this is the one drawing
 * the textures use, with the color of the light instead of white. The caller puts the top left corner of the shape on
 * the canvas (a translate), and the shape is drawn in the square of `size`.
 *
 * @param context The 2D context of the canvas.
 * @param shape The shape to draw.
 * @param size The width and the height of the square, in the units of the context.
 * @param color The RGB the shape is drawn with.
 */
export function drawLightMarkerShape(
  context: CanvasRenderingContext2D,
  shape: LightMarkerShape,
  size: number,
  color: MarkerColor,
): void {
  const scale = size / LIGHT_MARKER_TEXTURE_SIZE

  context.save()
  context.scale(scale, scale)
  drawShape(context, shape, LIGHT_MARKER_TEXTURE_SIZE / 2, color)
  context.restore()
}

/**
 * Tells whether a static light is not lit by the level as the profile draws it.
 *
 * @remarks
 * The `Flat` and the `Texture Rainbow` profiles have a light of their own, so the static lights of the level do not light
 * anything there. Their markers stay on the screen, **disabled**: the author sees the light, hovers it and picks it, and
 * can turn it into a semi-dynamic one with the flags of the light editor, without looking for it in the list (2026-11-23,
 * the owner). The semi-dynamic lights are lit by the dynamic layer, so they stay.
 *
 * @param light The light of the LLF.
 *
 * @returns True when the marker of the light is disabled by the profile.
 */
export function isLightMuted(light: ArxLight): boolean {
  if ((light.flags & ArxLightFlags.SemiDynamic) !== 0) {
    return false
  }

  return !readsPalette(lightingProfile.value)
}

/**
 * Tells whether the switch of the group of a light is off.
 *
 * @param light The light of the LLF.
 *
 * @returns True when the light is in a layer the author switched off.
 */
export function isLightDisabled(light: ArxLight): boolean {
  if ((light.flags & ArxLightFlags.SemiDynamic) !== 0) {
    return !isDynamicLightsVisible.value
  }

  return !isStaticLightsVisible.value
}

/**
 * Makes a marker texture from a shape.
 *
 * @param name The name of the texture, for the debug tools of three.
 * @param shape The shape of the icon.
 *
 * @returns The texture of the shape.
 */
function markerTextureOf(name: string, shape: LightMarkerShape): CanvasTexture {
  const { canvas, context } = markerCanvasOf()

  drawShape(context, shape, LIGHT_MARKER_TEXTURE_SIZE / 2, WHITE)

  const texture = new CanvasTexture(canvas)

  texture.name = name

  return texture
}

/**
 * Makes the textures of the four shapes of the light markers.
 *
 * @remarks
 * The set is shared by the sprites of a level: it is made once, and the caller disposes it after the markers go. The
 * icons are white and additive, so a sprite keeps the color of its light.
 *
 * @returns The texture of every shape.
 *
 * @throws When the browser gives no 2D canvas to draw the markers on.
 */
export function createLightMarkerTextures(): LightMarkerTextures {
  return {
    star: markerTextureOf('light-marker-star', 'star'),
    bulb: markerTextureOf('light-marker-bulb', 'bulb'),
    flame: markerTextureOf('light-marker-flame', 'flame'),
    flameCrossed: markerTextureOf('light-marker-flame-crossed', 'flameCrossed'),
  }
}

/**
 * Builds the marker of a light.
 *
 * @param light The light of the LLF.
 * @param textures The textures of the shapes.
 * @param index The index of the light in `map.lights`, which the pick reads back.
 *
 * @returns The sprite of the marker.
 */
function markerOf(light: ArxLight, textures: LightMarkerTextures, index: number): Sprite {
  const disabled = isLightDisabled(light) || isLightMuted(light)
  let color = lightMarkerColorOf(light)
  let opacity = 1

  if (disabled) {
    // the difference blend ignores the opacity: the faint gray of a disabled marker is in its color
    color = DISABLED_MARKER_COLOR.clone().multiplyScalar(DISABLED_MARKER_OPACITY)
    opacity = DISABLED_MARKER_OPACITY
  }

  // the marker is the difference of its color and the picture under it: over the dark level it is the glow, in the white
  // flame it is the inverse of the fire, so the light is found where nothing else shows (2026-12-01, the owner). The
  // alpha of the sprite is not read by the blend: the soft edge of the glow is in the RGB of the texture (see `rgbaOf`)
  const material = new SpriteMaterial({
    map: textures[lightMarkerShapeOf(light)],
    color,
    opacity,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })

  material.blending = CustomBlending
  material.blendEquation = AddEquation
  material.blendSrc = OneMinusDstColorFactor
  material.blendDst = OneMinusSrcColorFactor
  const sprite = new Sprite(material)
  const size = lightMarkerSizeOf(light)

  // the light of a marker is its index in `map.lights`: the pick reads it back from the sprite
  sprite.userData.lightIndex = index

  // every marker is on the screen: the one of a light a profile does not light stays, disabled, so the author can pick
  // it and change its kind (2026-11-23, the owner)

  // the markers are a display of their own over the level: they draw above the fill (7) and the outline (9) of the
  // selected polygons, and above the particles (10) and the flares (20) of the lights too. Under the fire, the difference
  // blend would take its picture before the fire is added, and the marker would be washed out from the angles where the
  // flame stands in front of its light (2026-11-18, 2026-12-01, the owner)
  sprite.renderOrder = 22
  sprite.scale.set(size, size, 1)
  sprite.position.copy(arxVector3toVector3(light.position))

  return sprite
}

/**
 * Builds the markers of the lights of a level, for the walkable view.
 *
 * @param lights The lights of the LLF.
 * @param textures The textures of the shapes, shared with the other markers (the caller owns them).
 * @param isHidden Whether a light is out of the view (a hidden group holds it).
 *
 * @returns A group with one sprite per light, at the place of the light; a hidden light's sprite is off.
 */
export function createLightMarkers(
  lights: readonly ArxLight[],
  textures: LightMarkerTextures,
  isHidden: (light: ArxLight) => boolean = () => {
    return false
  },
): Group {
  const group = new Group()

  group.name = 'light-markers'

  for (const [index, light] of lights.entries()) {
    const marker = markerOf(light, textures, index)

    marker.visible = !isHidden(light)
    group.add(marker)
  }

  return group
}

/**
 * A marker of a light under the crosshair of a view: the light, and how far its marker is.
 */
export type LightMarkerHit = {
  /**
   * How far the marker stands from the camera, in the units of the level.
   */
  readonly distance: number
  /**
   * The index of the light in `map.lights`.
   */
  readonly index: number
}

/**
 * Reads the light whose marker the crosshair of a view points at, with the distance of the marker.
 *
 * @remarks
 * The pointer of the walkable view is locked, so a pick is a ray from the middle of the screen: the sprite of a marker
 * is a quad that always faces the camera, and the raycaster answers the nearest one. The light a marker draws is its
 * index in `map.lights` (the `userData` of the sprite), which the light pick writes into the light selection. The
 * distance is what the pick of the view compares the markers with the models of the entities and of the player: the
 * nearest target under the crosshair wins (TODO 373).
 *
 * @param camera The camera of the view.
 * @param markers The group {@link createLightMarkers} built.
 *
 * @returns The light and the distance of its marker, or `undefined` when no marker is under the crosshair.
 */
export function lightMarkerHitAt(camera: Camera, markers: Group): LightMarkerHit | undefined {
  const raycaster = new Raycaster()
  const center = new Vector2(0, 0)

  raycaster.setFromCamera(center, camera)

  const hit = raycaster.intersectObjects(
    markers.children.filter((child) => {
      return child.visible
    }),
    false,
  )[0]
  const index: unknown = hit?.object.userData.lightIndex

  if (hit !== undefined && typeof index === 'number') {
    return { distance: hit.distance, index }
  }

  return undefined
}

/**
 * Reads the light whose marker the crosshair of a view points at.
 *
 * @param camera The camera of the view.
 * @param markers The group {@link createLightMarkers} built.
 *
 * @returns The index of the light, or `undefined` when no marker is under the crosshair.
 */
export function lightMarkerIndexAt(camera: Camera, markers: Group): number | undefined {
  return lightMarkerHitAt(camera, markers)?.index
}

/**
 * Disposes the materials of the markers of a group.
 *
 * @remarks
 * The textures are shared by the sprites, so they are not disposed here: the caller made them, and it disposes them after
 * the group is gone.
 *
 * @param group The group built by {@link createLightMarkers}.
 */
export function disposeLightMarkers(group: Group): void {
  for (const child of group.children) {
    if (child instanceof Sprite) {
      child.material.dispose()
    }
  }

  group.clear()
}

/**
 * Makes the markers of a group follow the lights after an edit.
 *
 * @remarks
 * The light editor changes the flags, the color, the falloff and the place of a light in the LLF; the markers have to
 * follow without a level load. The sprite of a light keeps its index in `map.lights`, so the shape, the color, the size
 * and the place are written in place. A different number of lights rebuilds the group, because the sprites no longer
 * line up with the list.
 *
 * @param group The group {@link createLightMarkers} built.
 * @param lights The lights of the LLF, as they are now.
 * @param textures The textures of the shapes.
 * @param isHidden Whether a light is out of the view (a hidden group holds it).
 */
export function updateLightMarkers(
  group: Group,
  lights: readonly ArxLight[],
  textures: LightMarkerTextures,
  isHidden: (light: ArxLight) => boolean = () => {
    return false
  },
): void {
  if (group.children.length > lights.length) {
    disposeLightMarkers(group)

    for (const [index, light] of lights.entries()) {
      const marker = markerOf(light, textures, index)

      marker.visible = !isHidden(light)
      group.add(marker)
    }

    return
  }

  for (const [index, child] of group.children.entries()) {
    const light = lights[index]

    if (light === undefined || !(child instanceof Sprite)) {
      continue
    }

    child.visible = !isHidden(light)
    const texture = textures[lightMarkerShapeOf(light)]

    if (child.material.map !== texture) {
      child.material.map = texture
      child.material.needsUpdate = true
    }

    if (isLightDisabled(light) || isLightMuted(light)) {
      // the difference blend ignores the opacity: the faint gray of a disabled marker is in its color
      child.material.color.copy(DISABLED_MARKER_COLOR).multiplyScalar(DISABLED_MARKER_OPACITY)
      child.material.opacity = DISABLED_MARKER_OPACITY
    } else {
      child.material.color.copy(lightMarkerColorOf(light))
      child.material.opacity = 1
    }

    const size = lightMarkerSizeOf(light)

    child.scale.set(size, size, 1)
    child.position.copy(arxVector3toVector3(light.position))
  }

  // a light that comes in at the end of the list takes a marker of its own: the markers before it keep theirs, so an
  // added light does not dispose and rebuild the whole list
  for (let index = group.children.length; index < lights.length; index = index + 1) {
    const light = lights[index]

    if (light === undefined) {
      continue
    }

    const marker = markerOf(light, textures, index)

    marker.visible = !isHidden(light)
    group.add(marker)
  }
}
