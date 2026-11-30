import type { ArxLight } from 'arx-convert/types'
import type { PerspectiveCamera, Vector3 } from 'three'
import { watch } from 'vue'
import { arxVector3toVector3 } from '../../../generator/meshes.ts'
import { isDynamicLightsVisible, dynamicLightColorOf } from '../level/edit/dynamicLights.ts'
import { flickerColorOf } from '../level/edit/dynamicLights/model/apply.ts'
import type { DynamicLightColor } from '../level/edit/dynamicLights/model/types.ts'
import { levelStore } from '../level/edit/levelStore.ts'
import { particlesVisible } from '../particles/controller.ts'
import { flareColorOf, flareLightsOf, flareSizeOf, fixesFlareSizeOf, nextFlareFader } from './flares.ts'

/**
 * One flare of a frame: the light it belongs to, the place and the size of its sprite, and the color of the moment.
 */
export type FlareFrame = {
  /**
   * The light of the flare.
   */
  readonly light: ArxLight
  /**
   * The place of the light in the world of the view.
   */
  readonly position: Vector3
  /**
   * The size of the sprite: pixels for a screen-space flare, world units when the size is fixed.
   */
  readonly size: number
  /**
   * Whether the size of the flare is tied to the world instead of the screen.
   */
  readonly fixed: boolean
  /**
   * The color of the sprite, from 0 to 255.
   */
  readonly color: DynamicLightColor
}

/**
 * What a view draws of the flares, and how the layer asks it for a frame.
 */
export type FlareView = {
  /**
   * The camera the view draws through.
   *
   * @returns The camera, or `undefined` before the view is built.
   */
  readonly cameraOf: () => PerspectiveCamera | undefined
  /**
   * The world size of one pixel of the screen, at a depth of one unit.
   *
   * @returns The factor of a screen-space flare, or 0 when the view has no size.
   */
  readonly pixelScaleOf: () => number
  /**
   * Tells whether the level or an entity hides the place from the camera.
   *
   * @param from The camera.
   * @param to The light.
   *
   * @returns True when something stands between the two.
   */
  readonly isOccludedOf: (from: Vector3, to: Vector3) => boolean
  /**
   * Takes the flares of the frame.
   *
   * @param frames The flares of the moment.
   */
  readonly update: (frames: readonly FlareFrame[]) => void
  /**
   * Turns the flares on or off.
   *
   * @param visible Whether the layer is on.
   */
  readonly setVisible: (visible: boolean) => void
  /**
   * Asks the view for a frame, so the sprites are drawn.
   */
  readonly render: () => void
}

/**
 * The fader of every light of a view: the state the game keeps between the frames.
 */
const faders = new Map<FlareView, Map<ArxLight, number>>()
const views = new Set<FlareView>()

/**
 * The last frame the ticker drew, in milliseconds.
 */
let lastFrame = 0

/**
 * The handle of the animation frame of the ticker.
 */
let ticker: number | undefined

/**
 * The map the faders belong to.
 */
let loadedMap: unknown

/**
 * Tells whether the page is in the background.
 *
 * @returns True while the page is hidden.
 */
function isPageHidden(): boolean {
  if (typeof document === 'undefined') {
    return false
  }

  return document.visibilityState === 'hidden'
}

/**
 * Tells whether the switch of the flares draws anything: the particles are on, and the dynamic light layer they belong
 * to is on as well.
 *
 * @returns True when the layer may draw.
 */
function isLayerOn(): boolean {
  return particlesVisible.value && isDynamicLightsVisible.value
}

/**
 * Tells whether the layer has a view to draw into.
 *
 * @returns True when a view of the walkable view is on the screen.
 */
function isOn(): boolean {
  return isLayerOn() && views.size > 0 && levelStore.map.value !== undefined && !isPageHidden()
}

/**
 * Tells whether the light is in front of the camera and inside the view.
 *
 * @param camera The camera of the view.
 * @param position The place of the light, in the world.
 *
 * @returns True when the light is on the screen.
 */
function isOnScreenOf(camera: PerspectiveCamera, position: Vector3): boolean {
  const cameraSpace = position.clone().applyMatrix4(camera.matrixWorldInverse)

  if (cameraSpace.z >= 0) {
    return false
  }

  const projected = position.clone().project(camera)

  return projected.z <= 1 && Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1
}

/**
 * The color of a flare: the flicker color of the light, or its own flicker when the dynamic layer has no color for it.
 *
 * @param light The light of the flare.
 *
 * @returns The color of the frame, from 0 to 255.
 */
function colorOf(light: ArxLight): DynamicLightColor {
  const color = dynamicLightColorOf(light)
  const isZero = color?.r === 0 && color?.g === 0 && color?.b === 0
  const hasColor = light.color.r !== 0 || light.color.g !== 0 || light.color.b !== 0

  if (color === undefined || (isZero && hasColor)) {
    return flickerColorOf(light, Math.random)
  }

  return color
}

/**
 * Draws one frame of the flares, and asks for the next one.
 *
 * @param now The time of the frame, in milliseconds.
 */
function step(now: number): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  if (loadedMap !== map) {
    loadedMap = map
    faders.clear()
  }

  let elapsed = 16

  if (lastFrame !== 0) {
    elapsed = Math.min(now - lastFrame, 100)
  }

  lastFrame = now

  const lights = flareLightsOf(map.lights)

  for (const view of views) {
    const camera = view.cameraOf()
    const pixelScale = view.pixelScaleOf()

    if (camera === undefined || pixelScale <= 0) {
      view.update([])
      view.render()

      continue
    }

    camera.updateMatrixWorld()

    let viewFaders = faders.get(view)

    if (viewFaders === undefined) {
      viewFaders = new Map()
      faders.set(view, viewFaders)
    }

    const frames: FlareFrame[] = []

    for (const light of lights) {
      const position = arxVector3toVector3(light.position)
      const onScreen = isOnScreenOf(camera, position)
      const occluded = onScreen && view.isOccludedOf(camera.position, position)
      const fader = nextFlareFader(viewFaders.get(light) ?? 0, elapsed, onScreen, occluded)

      viewFaders.set(light, fader)

      if (fader <= 0) {
        continue
      }

      const fixed = fixesFlareSizeOf(light)
      let size = flareSizeOf(light) * pixelScale

      if (fixed) {
        size = flareSizeOf(light)
      }

      frames.push({ light, position, size, fixed, color: flareColorOf(colorOf(light), fader) })
    }

    view.update(frames)
    view.render()
  }
}

/**
 * Draws one frame of the flares, and asks for the next one.
 */
function tick(): void {
  ticker = requestAnimationFrame(tick)

  if (!isOn()) {
    return
  }

  step(performance.now())
}

/**
 * Starts or stops the ticker, and hides or shows the flares.
 */
function sync(): void {
  const on = isOn()

  for (const view of views) {
    view.setVisible(isLayerOn())
  }

  if (on && ticker === undefined) {
    lastFrame = 0
    ticker = requestAnimationFrame(tick)
  }

  if (!on && ticker !== undefined) {
    cancelAnimationFrame(ticker)
    ticker = undefined
  }

  if (!on) {
    // the field of the view is emptied while the layer is off, so a frame after it does not draw the flares of a level
    // that is not on the screen any more
    for (const view of views) {
      view.update([])
      view.render()
    }
  }
}

/**
 * Takes a view into the layer of the flares.
 *
 * @param view What the view draws and how the layer asks it for a frame.
 *
 * @returns The function that takes the view out of the layer.
 */
export function registerFlareView(view: FlareView): () => void {
  views.add(view)
  sync()

  return (): void => {
    views.delete(view)
    faders.delete(view)
  }
}

/**
 * Starts the layer of the flares: the switch, the map and the views follow it.
 *
 * @remarks
 * The flares are the halo of the lights of the dynamic layer (`LightFlare.cpp`): the same switch of the particles draws
 * them, because a light with its fire but without its halo is as false as the other way around (2026-11-30, the owner).
 * The starts are safe to call twice: the watches are set up once.
 */
export function startLightFlares(): void {
  watch([particlesVisible, isDynamicLightsVisible, levelStore.map], sync, { immediate: true })

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', sync)
  }
}
