import { AdditiveBlending, Group, SRGBColorSpace, Sprite, SpriteMaterial, type Scene, type Texture } from 'three'
import { watch } from 'vue'
import type { ArxLight } from 'arx-convert/types'
import { dataDirState } from '../../../modules/level/source/dataDir.ts'
import { forgetParticleTextures, particleTextureOf } from '../../../modules/particles/particleTextures.ts'
import type { FlareFrame } from '../../../modules/lightFlares/controller.ts'

/**
 * What a view draws of the flares of the level.
 */
export type FlareField = {
  /**
   * Takes the flares of the frame, and drops the ones before it.
   *
   * @param frames The flares of the moment.
   *
   * @returns How many flares the frame has.
   */
  readonly update: (frames: readonly FlareFrame[]) => number
  /**
   * Turns the flares on or off.
   *
   * @param visible Whether the layer of the flares is on.
   */
  readonly setVisible: (visible: boolean) => void
  /**
   * Frees the sprites and their materials.
   */
  readonly dispose: () => void
}

/**
 * Builds the field of the flares of one view.
 *
 * @remarks
 * A flare is one `Sprite` per light, at the place of the light: the sprite turns to the camera by itself, and its
 * material is additive, without a depth test, so the halo draws over the level the way the game's `LightFlare` pass does.
 * The texture of the game (`graph/particles/flare.bmp`) arrives from the data directory; until it is there, the sprite
 * is hidden, and a glow of the level stands in for a folder that has no such file (2026-11-30, the owner).
 *
 * @param options The scene of the view, and what asks it for a frame.
 * @param options.scene The scene the sprites go into.
 * @param options.onRender Asks the view for a frame, so a new texture or a moved sprite is drawn.
 *
 * @returns The handle of the field.
 */
export function createFlareField(options: { readonly onRender: () => void; readonly scene: Scene }): FlareField {
  const group = new Group()
  const sprites = new Map<ArxLight, Sprite>()
  let loadedTexture: Texture | null = null
  let ready = false
  let visible = false

  group.visible = false
  options.scene.add(group)

  /**
   * Makes a sprite of a light, and puts it into the group.
   *
   * @returns The sprite of the light.
   */
  function createSprite(): Sprite {
    const material = new SpriteMaterial({
      map: loadedTexture,
      color: 0xff_ff_ff,
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      sizeAttenuation: false,
      toneMapped: false,
    })
    const sprite = new Sprite(material)

    sprite.frustumCulled = false
    sprite.visible = false
    sprite.renderOrder = 20
    group.add(sprite)

    return sprite
  }

  /**
   * Reads the flare texture of the data directory.
   */
  function loadTexture(): void {
    group.visible = false

    void particleTextureOf('flare')
      .then((loaded: Texture) => {
        loadedTexture = loaded

        for (const sprite of sprites.values()) {
          const { material } = sprite
          material.map = loadedTexture
          material.needsUpdate = true
        }

        ready = true
        options.onRender()
      })
      .catch(() => {
        // the flare is a texture of the level: a folder without it keeps the placeholders of the view
      })
  }

  // the folder of the game changes under the flares: another folder picked, or the first one the browser reads
  const stopDataDirWatch = watch(dataDirState, () => {
    forgetParticleTextures()
    ready = false
    loadTexture()
  })

  loadTexture()

  return {
    update: (frames: readonly FlareFrame[]): number => {
      if (!ready) {
        return 0
      }

      for (const sprite of sprites.values()) {
        sprite.visible = false
      }

      for (const frame of frames) {
        let sprite = sprites.get(frame.light)

        if (sprite === undefined) {
          sprite = createSprite()
          sprites.set(frame.light, sprite)
        }

        const { material } = sprite
        const sizeAttenuation = !frame.fixed

        if (material.sizeAttenuation !== sizeAttenuation) {
          material.sizeAttenuation = sizeAttenuation
          material.needsUpdate = true
        }

        sprite.position.copy(frame.position)
        sprite.scale.setScalar(frame.size)
        sprite.visible = true
        material.opacity = 1
        material.color.setRGB(frame.color.r / 255, frame.color.g / 255, frame.color.b / 255, SRGBColorSpace)
      }

      group.visible = visible && frames.length > 0
      options.onRender()

      return frames.length
    },
    setVisible: (next: boolean): void => {
      visible = next
      group.visible = next
      options.onRender()
    },
    dispose: (): void => {
      stopDataDirWatch()

      for (const sprite of sprites.values()) {
        sprite.material.dispose()
      }

      sprites.clear()
      options.scene.remove(group)
      group.clear()
    },
  }
}
