import { Group, Mesh, MeshBasicMaterial, type Material, type PerspectiveCamera } from 'three'
import { GENERATOR_FOG_TEXTURES, GENERATOR_MODELS } from '../../../../generator/assets.ts'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import {
  disposeModelGroups,
  loadInteractiveModelViews,
} from '../../../modules/level/entities/interactiveModel/views.ts'
import { isFogsVisible } from '../shared/levelDisplay.ts'
import type { ViewScene } from '../shared/viewScene.ts'

/**
 * The model of the fog generator in a fixed view.
 */
export type FogModels = {
  /**
   * The group of the fog models in the scene, when the level has one.
   */
  readonly modelOf: () => Group | undefined
  /**
   * Loads the model of the fog generator at every fog of the level.
   *
   * @param map The level of the scene.
   * @param scene The scene of the view.
   * @param isCurrent Tells whether the level of the load is still the one of the view.
   * @param requestRender Asks the view for a frame when the model is in the scene.
   */
  readonly load: (
    map: ArxMap,
    scene: ViewScene<PerspectiveCamera>,
    isCurrent: () => boolean,
    requestRender: () => void,
  ) => void
  /**
   * Takes the model of the fog generator out of the scene.
   *
   * @param scene The scene of the view, or `undefined` when it is gone.
   */
  readonly clear: (scene: ViewScene<PerspectiveCamera> | undefined) => void
}

/**
 * Makes the model of the fog generator red when its texture did not arrive.
 *
 * @remarks
 * The FTL carries one material for every slot of the model, so a mesh can hold an array of them: every material is
 * read, not just a single one. The asset of the texture is red with its gradient; without the map the model is flat
 * red, the marker of the fog in either case (2026-12-01, the owner).
 *
 * @param model The model of the fog generator.
 */
function ensureFogModelRed(model: Group): void {
  model.traverse((child) => {
    if (!(child instanceof Mesh)) {
      return
    }

    let materials: Material[] = [child.material as Material]

    if (Array.isArray(child.material)) {
      materials = child.material as Material[]
    }

    for (const material of materials) {
      if (!(material instanceof MeshBasicMaterial)) {
        continue
      }

      if (material.map === null) {
        material.color.set(0xff_00_00)
        material.needsUpdate = true
      }
    }
  })
}

/**
 * Builds the model of the fog generator at every fog of the level.
 *
 * @remarks
 * The game's debug view draws `editor/obj3d/fog_generator.teo` at the center of every fog, beside the blue sphere. The
 * editor reads the same FTL from the data directory: the blue circles are the volume, and the model says where the
 * center is. A data directory without the file leaves the circles only, which is not an error of the view (2026-12-01,
 * the owner).
 *
 * @returns The model of the fogs in the scene.
 */
export function createFogModels(): FogModels {
  let model: Group | undefined

  const fogModels: FogModels = {
    modelOf: (): Group | undefined => {
      return model
    },
    load: (
      map: ArxMap,
      scene: ViewScene<PerspectiveCamera>,
      isCurrent: () => boolean,
      requestRender: () => void,
    ): void => {
      if (map.dlf.fogs.length === 0) {
        return
      }

      const modelPath = 'editor/obj3d/fog_generator.ftl'

      loadInteractiveModelViews(modelPath, '', fetch, {
        modelUrl: GENERATOR_MODELS[modelPath],
        textureUrls: GENERATOR_FOG_TEXTURES,
      })
        .then((views) => {
          const template = views?.group

          if (template === undefined) {
            return
          }

          if (!isCurrent()) {
            disposeModelGroups(template)

            return
          }

          ensureFogModelRed(template)

          const group = new Group()

          group.name = 'fog-models'

          for (const fog of map.dlf.fogs) {
            const instance = template.clone(true)

            instance.position.copy(arxVector3toVector3(fog.position))
            group.add(instance)
          }

          if (group.children.length === 0) {
            disposeModelGroups(template)

            return
          }

          group.visible = isFogsVisible.value
          scene.scene.add(group)
          model = group
          requestRender()
        })
        .catch((error: unknown) => {
          console.warn('[fog-models] the model of the fog generator could not be loaded.', error)
        })
    },
    clear: (scene: ViewScene<PerspectiveCamera> | undefined): void => {
      if (model === undefined) {
        return
      }

      scene?.scene.remove(model)
      disposeModelGroups(model)
      model = undefined
    },
  }

  return fogModels
}
