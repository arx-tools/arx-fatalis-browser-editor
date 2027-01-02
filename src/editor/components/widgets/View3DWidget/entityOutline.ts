import {
  AdditiveBlending,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  type Camera,
  type Material,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { createContourPass } from './contourPass.ts'

/**
 * The fragment shader of the outline of the entities: the line of the hover, and the line of the selection.
 *
 * @remarks
 * The mask holds the states in one picture: the red channel is the thing under the crosshair, the green channel the
 * selected one and the blue channel the selected member of a group, so two entities read at once (the crosshair stands
 * on one, another is selected). The channels are **added**, so no state takes the other out of the mask, and the edge
 * is read in each of them.
 *
 * The line of the hover wins where the two meet: the author points at the white one, and the line of the thing under
 * the crosshair is the one that has to read (2026-12-01, the owner).
 */
export const ENTITY_OUTLINE_FRAGMENT_SHADER = `
uniform sampler2D mask;
uniform vec2 texel;
uniform vec3 hover;
uniform vec3 focus;
uniform vec3 groupFocus;
varying vec2 vUv;

void main() {
  vec3 left = texture2D(mask, vUv - vec2(texel.x, 0.0)).rgb;
  vec3 right = texture2D(mask, vUv + vec2(texel.x, 0.0)).rgb;
  vec3 bottom = texture2D(mask, vUv - vec2(0.0, texel.y)).rgb;
  vec3 top = texture2D(mask, vUv + vec2(0.0, texel.y)).rgb;
  float hoverEdge = abs(left.r - right.r) + abs(bottom.r - top.r);
  float focusEdge = abs(left.g - right.g) + abs(bottom.g - top.g);
  float groupEdge = abs(left.b - right.b) + abs(bottom.b - top.b);
  float hoverLine = smoothstep(0.05, 0.3, hoverEdge);
  float focusLine = smoothstep(0.05, 0.3, focusEdge);
  float groupLine = smoothstep(0.05, 0.3, groupEdge);
  vec3 selectedColor = mix(focus, groupFocus, step(0.5, groupLine));

  gl_FragColor = vec4(mix(selectedColor, hover, step(0.5, hoverLine)), max(hoverLine, max(focusLine, groupLine)));
}
`

/**
 * The vertex shader of the mask of a model: the place of the geometry, and its texture coordinates.
 */
const MASK_VERTEX_SHADER = `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

/**
 * The fragment shader of the mask of a model: the color of a state, cut where the texture of the model is cut.
 *
 * @remarks
 * The mask needs the **alpha** of the texture of a model and not its colors: the game leaves a hole in the art where the
 * texture is transparent (the black of a BMP is its color key), and the same hole belongs to the silhouette. A material
 * of three multiplies the color of the map into the picture, which would make the mask gray where the model is dark and
 * the line would fade (measured: the outline of a troll left the body out, 2026-11-28), so the shader reads the alpha
 * alone.
 */
const MASK_FRAGMENT_SHADER = `
uniform sampler2D map;
uniform vec3 color;
uniform float alphaTest;
varying vec2 vUv;

void main() {
  if (texture2D(map, vUv).a < alphaTest) {
    discard;
  }

  gl_FragColor = vec4(color, 1.0);
}
`

/**
 * The texture of the masks of the models that have none: one white pixel.
 */
const WHITE_PIXEL = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)

WHITE_PIXEL.needsUpdate = true

/**
 * The red of the mask: the entity under the crosshair. Only this channel of the color matters.
 */
const HOVER_MASK_COLOR = new Color(1, 0, 0)

/**
 * The green of the mask: the selected entity.
 */
const FOCUS_MASK_COLOR = new Color(0, 1, 0)

/**
 * The line of the entity under the crosshair: the white of the ring the lights have.
 */
const HOVER_COLOR = new Color(1, 1, 1)

/**
 * The line of the selected entity: the yellow of the selected faces and of the focused lights.
 */
const FOCUS_COLOR = new Color(1, 1, 0)

/**
 * The line of the selection of a group member: the red of the fill of the group.
 */
const GROUP_FOCUS_COLOR = new Color(1, 0, 0)

/**
 * The line of the group under the crosshair: the green of the add mode of the phantom cursor.
 */
const GROUP_HOVER_COLOR = new Color(0, 1, 0)

/**
 * A mesh of an entity model, and the mesh of the scene it is the outline of.
 *
 * @remarks
 * The clone stands in the mask with a material of its own, and it shares the geometry of the model: it is the same shape,
 * at the place the scene draws it, so the mask is a picture of the entity the author sees.
 */
export type MaskMesh = {
  /**
   * The mesh of the mask.
   */
  readonly mesh: Mesh
  /**
   * The mesh of the scene the clone takes its place from.
   */
  readonly source: Mesh
}

/**
 * The model of the player, and the two states the outline draws of it.
 *
 * @remarks
 * The player is not an entity of the DLF: it has no index in the list, so the outline takes its group on its own. The
 * states are the same two the models of the entities have: the white line of the crosshair, and the yellow line of the
 * pick.
 */
export type PlayerOutline = {
  /**
   * The group of the model of the player, or `undefined` before the model arrives.
   */
  readonly group: Group
  /**
   * Whether the player is selected.
   */
  readonly selected: boolean
  /**
   * Whether the model of the player is under the crosshair.
   */
  readonly hover: boolean
}

/**
 * The states the outline draws.
 */
export type OutlineStates = {
  /**
   * The group of the entity models of the level, or `undefined` before they arrive.
   */
  readonly models: Group | undefined
  /**
   * The indices of the selected entities.
   */
  readonly selected: readonly number[]
  /**
   * The selected entities that belong to a group.
   */
  readonly selectedGroup?: readonly number[]
  /**
   * The index of the entity under the crosshair, or `undefined`.
   */
  readonly hover: number | undefined
  /**
   * The entities of the group the crosshair is on (through any member of it).
   */
  readonly hoverGroup?: readonly number[]
  /**
   * The model of the player and its states, or `undefined` when it is not on the screen.
   */
  readonly player?: PlayerOutline
  /**
   * Rebuilds the mask even when the two states are the same ones: the model of the player may swap to its first person
   * variant, and the clones of the outline have to follow it (2026-11-30, the owner).
   */
  readonly force?: boolean
}

/**
 * Tells whether two lists of models hold the same ones in the same order.
 *
 * @param one The first list.
 * @param other The second list.
 *
 * @returns True when the two lists are the same.
 */
function sameModelsOf(one: readonly Object3D[], other: readonly Object3D[]): boolean {
  if (one.length !== other.length) {
    return false
  }

  for (let index = 0; index < one.length; index = index + 1) {
    if (one[index] !== other[index]) {
      return false
    }
  }

  return true
}

/**
 * The outline of the entities of the level: the one under the crosshair and the selected one.
 *
 * @remarks
 * The markers of the first slice are gone: the models of the entities stand in the level, so the mark of a pick is the
 * **outline of the model**, the line the phantom cursor of the faces draws (`contourPass.ts`, 2026-11-28, the owner).
 *
 * The mask holds the two states alone and no occluder: a wall or another entity may cover the body of the model, but
 * the line goes around it all the same (2026-12-01, the owner: the active selection is always visible in full).
 */
export type EntityOutline = {
  /**
   * Outlines these entities and the player, or takes the outline away.
   *
   * @param states What the outline draws.
   */
  readonly set: (states: OutlineStates) => void
  /**
   * Draws the outline over the scene of the view.
   *
   * @param camera The camera the scene was drawn with.
   */
  readonly render: (camera: Camera) => void
  /**
   * Frees the materials of the mask and the target of the contour.
   */
  readonly dispose: () => void
}

/**
 * Reads the instance of an entity of the level, or `undefined` when the data directory had no model for it.
 *
 * @param instances The instances of the models, by the index of the entity.
 * @param index The index of the entity in `map.dlf.interactiveObjects`, or `undefined`.
 *
 * @returns The group of the model of the entity, or `undefined`.
 */
function instanceOf(instances: ReadonlyMap<number, Object3D>, index: number | undefined): Object3D | undefined {
  if (index === undefined) {
    return undefined
  }

  return instances.get(index)
}

/**
 * Reads the groups of the models of the entities, by the index of the entity in the DLF.
 *
 * @param models The group of the entity models of the level.
 *
 * @returns The instance of every entity the data directory had a model for.
 */
export function entityInstanceIndex(models: Group): Map<number, Object3D> {
  const instances = new Map<number, Object3D>()

  for (const child of models.children) {
    const index: unknown = child.userData.entityIndex

    if (typeof index === 'number') {
      instances.set(index, child)
    }
  }

  return instances
}

/**
 * Tells whether an object of a model is one of its meshes.
 *
 * @remarks
 * The guard carries the type of the mesh: the narrowing of `instanceof` alone leaves the type parameters of the class
 * open, and the assignments of the meshes would read as `any` (measured: the lint of the repository).
 *
 * @param object The object to read.
 *
 * @returns True when the object is a mesh of the model.
 */
function isModelMesh(object: Object3D): object is Mesh {
  return object instanceof Mesh && object.userData.entityEffect !== true
}

/**
 * Tells whether an object of the scene is on the screen: it and every parent of it are visible.
 *
 * @remarks
 * A model of a hidden group is turned off as a whole, while its parts stay on. The outline of the group still has to
 * draw the model when the group is selected or under the pointer, so the root of the model can be left out of the check:
 * the visibility of its parts still counts (2026-12-17, the owner).
 *
 * @param object The object to read.
 * @param ignored The object whose own visibility is left out, when the caller draws a hidden group member.
 *
 * @returns True when the scene draws the object, apart from the ignored root.
 */
function isShown(object: Object3D, ignored?: Object3D): boolean {
  for (let node: Object3D | null = object; node !== null; node = node.parent) {
    if (node === ignored) {
      continue
    }

    if (!node.visible) {
      return false
    }
  }

  return true
}

/**
 * What the mask of one state draws the meshes of a model with.
 *
 * @remarks
 * A material of a model keeps its **texture** in the mask, with the cutout of it: the game cuts the holes of a texture
 * with its alpha (and the black of a BMP is the color key), so a face the art leaves out is not a part of the silhouette
 * either. Without the cut the outline hugs the parts of a model the artist erased: the braid of a troll is a face of
 * the model, and the game draws nothing of it (2026-11-28, the owner).
 *
 * The mask is the **screen-space coverage** of the two states, not a depth picture: the material neither tests nor
 * writes depth, and the two states add up, so one of them never takes the other out of the mask (2026-12-01, the owner).
 * The level is not in the mask either, so a line goes around the model even where a wall, a shelf or another entity
 * covers its body.
 */
export type MaskPaint = {
  /**
   * Reads the material the mask draws a material of a model with.
   *
   * @param source The material of the model.
   *
   * @returns The material of the mask, one for each material of the model.
   */
  readonly materialOf: (source: Material) => ShaderMaterial
  /**
   * Frees the materials the paint built.
   */
  readonly dispose: () => void
}

/**
 * Builds the paint of a state of the mask.
 *
 * @param color The color the mask draws the state with (the channel of the shader).
 *
 * @returns The paint, with a material for each material it is asked for.
 */
export function createMaskPaint(color: Color): MaskPaint {
  const materials = new WeakMap<Material, ShaderMaterial>()
  const built = new Set<ShaderMaterial>()

  return {
    materialOf: (source: Material): ShaderMaterial => {
      const known = materials.get(source)

      if (known !== undefined) {
        return known
      }

      let map: Texture = WHITE_PIXEL

      if (source instanceof MeshBasicMaterial && source.map !== null) {
        map = source.map
      }

      const material = new ShaderMaterial({
        uniforms: {
          map: { value: map },
          color: { value: color },
          // the cutout of the texture is the one of the model
          alphaTest: { value: source.alphaTest },
        },
        vertexShader: MASK_VERTEX_SHADER,
        fragmentShader: MASK_FRAGMENT_SHADER,
        side: DoubleSide,
        // the two states cover the canvas together: no depth between them, and their colors add up, so the hover and
        // the selection are both in the mask under each other (2026-12-01, the owner)
        depthTest: false,
        depthWrite: false,
        blending: AdditiveBlending,
        transparent: true,
      })

      materials.set(source, material)
      built.add(material)

      return material
    },
    dispose: (): void => {
      for (const material of built) {
        material.dispose()
      }

      built.clear()
    },
  }
}

/**
 * Builds the clones of the visible meshes of a model that the mask draws.
 *
 * @param instance The group of the model of one entity.
 * @param paint The paint of the state the mask draws.
 * @param includeHiddenRoot Whether the visibility of the model root is left out: the outline of a selected or hovered
 * entity of a hidden group still draws its model.
 *
 * @returns The clones, with the mesh of the scene each of them takes its place from.
 */
export function maskMeshesOf(instance: Object3D, paint: MaskPaint, includeHiddenRoot = false): MaskMesh[] {
  const meshes: MaskMesh[] = []
  let ignored: Object3D | undefined

  if (includeHiddenRoot) {
    ignored = instance
  }

  instance.traverse((child) => {
    if (!isModelMesh(child) || !isShown(child, ignored)) {
      return
    }

    const source = child.material
    let material: ShaderMaterial | ShaderMaterial[]

    if (Array.isArray(source)) {
      material = source.map((entry) => {
        return paint.materialOf(entry)
      })
    } else {
      material = paint.materialOf(source)
    }

    const mesh = new Mesh(child.geometry, material)

    // the clone stands at the root of the mask scene, so its matrix is the world matrix of the mesh it draws
    mesh.matrixAutoUpdate = false
    meshes.push({ mesh, source: child })
  })

  return meshes
}

/**
 * Reads the places of the meshes of a state again, the way the scene draws them.
 *
 * @param pairs The clones of the state.
 *
 * @returns True when at least one of the models moved since the last read.
 */
function syncMaskMatrices(pairs: readonly MaskMesh[]): boolean {
  let moved = false

  for (const { mesh, source } of pairs) {
    if (!mesh.matrix.equals(source.matrixWorld)) {
      moved = true
    }

    mesh.matrix.copy(source.matrixWorld)
    mesh.matrixWorldNeedsUpdate = true
  }

  return moved
}

/**
 * The models of the entities of a level, by their index in the DLF.
 *
 * @param models The group of the entity models of the level.
 *
 * @returns The instance of every visible model, or an empty map.
 */
function instancesOf(models: Group | undefined): Map<number, Object3D> {
  if (models?.visible === true) {
    return entityInstanceIndex(models)
  }

  return new Map()
}

/**
 * The free focus models and the models of the selected group members.
 */
type OutlineFocus = {
  readonly focus: Object3D[]
  readonly groupFocus: Object3D[]
}

/**
 * The states of the crosshair hover.
 */
type HoverState = {
  readonly hover: number | undefined
  readonly hoverGroup: readonly number[]
  readonly player: PlayerOutline | undefined
}

/**
 * Splits the selected entities into the free ones and the members of a selected group.
 *
 * @param instances The models of the entities, by their index.
 * @param selected The indices of the selected entities.
 * @param selectedGroup The selected entities that belong to a group.
 * @param player The player model and its states.
 *
 * @returns The free focus models and the group focus models.
 */
function focusModelsOf(
  instances: ReadonlyMap<number, Object3D>,
  selected: readonly number[],
  selectedGroup: readonly number[],
  player: PlayerOutline | undefined,
): OutlineFocus {
  const focus: Object3D[] = []
  const groupFocus: Object3D[] = []
  const grouped = new Set(selectedGroup)

  for (const index of selected) {
    const model = instanceOf(instances, index)

    if (model === undefined) {
      continue
    }

    if (grouped.has(index)) {
      groupFocus.push(model)

      continue
    }

    focus.push(model)
  }

  if (player?.selected === true) {
    focus.push(player.group)
  }

  return { focus, groupFocus }
}

/**
 * Reads the models under the crosshair, keeping the selected states stronger than the hover.
 *
 * @param instances The models of the entities, by their index.
 * @param states The states of the crosshair hover.
 * @param focusModels The free focus models and the group focus models.
 *
 * @returns The hover models and whether they are a group.
 */
function hoverModelsOf(
  instances: ReadonlyMap<number, Object3D>,
  states: HoverState,
  focusModels: OutlineFocus,
): { readonly hover: Object3D[]; readonly isGroup: boolean } {
  const nextHover: Object3D[] = []
  let isGroup = false

  for (const index of states.hoverGroup) {
    const model = instanceOf(instances, index)

    if (model === undefined) {
      continue
    }

    nextHover.push(model)
    isGroup = true
  }

  if (!isGroup) {
    let single: Object3D | undefined

    if (states.player?.hover === true) {
      single = states.player.group
    } else {
      single = instanceOf(instances, states.hover)
    }

    if (single !== undefined && !focusModels.focus.includes(single) && !focusModels.groupFocus.includes(single)) {
      nextHover.push(single)
    }
  }

  return { hover: nextHover, isGroup }
}

/**
 * Builds the mask clones of a list of models.
 *
 * @param models The models to outline.
 * @param paint The paint of the state.
 *
 * @returns The clones of the visible meshes of the models.
 */
function maskPairsOf(models: readonly Object3D[], paint: MaskPaint): MaskMesh[] {
  return models.flatMap((model) => {
    return maskMeshesOf(model, paint, true)
  })
}

/**
 * Builds the outline of the entities of a level.
 *
 * @remarks
 * The mask is the picture of the two states, and the level is not an occluder in it: the model may be behind a wall, and
 * its line is complete all the same (2026-12-01, the owner). The two states add up in the mask, so the line of the hover
 * lies over the line of the selection where the two cross.
 *
 * @param renderer The renderer of the view: the mask of the outline is a render target of the canvas.
 *
 * @returns The outline, with nothing outlined yet.
 */
export function createEntityOutline(renderer: WebGLRenderer): EntityOutline {
  const pass = createContourPass(renderer, ENTITY_OUTLINE_FRAGMENT_SHADER, {
    hover: { value: HOVER_COLOR.clone() },
    focus: { value: FOCUS_COLOR.clone() },
    groupFocus: { value: GROUP_FOCUS_COLOR.clone() },
  })
  const hoverPaint = createMaskPaint(HOVER_MASK_COLOR)
  const focusPaint = createMaskPaint(FOCUS_MASK_COLOR)
  const groupFocusPaint = createMaskPaint(new Color(0, 0, 1))

  const hoverMaskGroup = new Group()
  const focusMaskGroup = new Group()
  const groupFocusMaskGroup = new Group()

  pass.scene.add(hoverMaskGroup, focusMaskGroup, groupFocusMaskGroup)

  let hoverPairs: MaskMesh[] = []
  let focusPairs: MaskMesh[] = []
  let groupFocusPairs: MaskMesh[] = []
  let hovered: Object3D[] = []
  let hoverIsGroup = false
  let focused: Object3D[] = []
  let groupFocused: Object3D[] = []

  /**
   * Puts the clones of a state into its group: the mask draws what the groups hold.
   *
   * @param group The group of the state.
   * @param pairs The clones of the state.
   */
  function fill(group: Group, pairs: readonly MaskMesh[]): void {
    group.clear()

    for (const { mesh } of pairs) {
      group.add(mesh)
    }
  }

  return {
    set: ({
      models,
      selected,
      selectedGroup = [],
      hover,
      hoverGroup: hoverGroupIndices = [],
      player,
      force = false,
    }): void => {
      // the places of the clones are read on every render, so a model that moved is a new picture even when the two
      // states are the same ones: the mask is drawn again on the next frame
      pass.markDirty()

      const instances = instancesOf(models)
      const focusModels = focusModelsOf(instances, selected, selectedGroup, player)
      const { focus, groupFocus } = focusModels
      const { hover: nextHover, isGroup: nextHoverIsGroup } = hoverModelsOf(
        instances,
        { hover, hoverGroup: hoverGroupIndices, player },
        focusModels,
      )

      if (
        !force &&
        nextHoverIsGroup === hoverIsGroup &&
        sameModelsOf(nextHover, hovered) &&
        sameModelsOf(focus, focused) &&
        sameModelsOf(groupFocus, groupFocused)
      ) {
        return
      }

      hovered = nextHover
      hoverIsGroup = nextHoverIsGroup
      focused = focus
      groupFocused = groupFocus
      hoverPairs = maskPairsOf(nextHover, hoverPaint)
      focusPairs = maskPairsOf(focus, focusPaint)
      groupFocusPairs = maskPairsOf(groupFocus, groupFocusPaint)

      const hoverUniform = pass.material.uniforms.hover as { value: Color }

      if (hoverIsGroup) {
        hoverUniform.value.copy(GROUP_HOVER_COLOR)
      } else {
        hoverUniform.value.copy(HOVER_COLOR)
      }

      fill(hoverMaskGroup, hoverPairs)
      fill(focusMaskGroup, focusPairs)
      fill(groupFocusMaskGroup, groupFocusPairs)
    },
    render: (camera: Camera): void => {
      if (hoverPairs.length === 0 && focusPairs.length === 0 && groupFocusPairs.length === 0) {
        return
      }

      // an entity the author moved takes its outline with it: the clones stand where the scene draws the models, and a
      // model that moved marks the mask dirty even when the states did not change (2026-12-17, the owner: the outline
      // of a translated model stayed behind)
      let moved = false

      if (syncMaskMatrices(hoverPairs)) {
        moved = true
      }

      if (syncMaskMatrices(focusPairs)) {
        moved = true
      }

      if (syncMaskMatrices(groupFocusPairs)) {
        moved = true
      }

      if (moved) {
        pass.markDirty()
      }

      pass.render(camera)
    },
    dispose: (): void => {
      pass.dispose()
      hoverPaint.dispose()
      focusPaint.dispose()
      groupFocusPaint.dispose()
      hoverMaskGroup.clear()
      focusMaskGroup.clear()
      groupFocusMaskGroup.clear()
    },
  }
}
