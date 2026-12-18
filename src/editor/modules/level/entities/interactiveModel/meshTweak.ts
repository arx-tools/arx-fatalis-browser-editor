import type { ArxFace, ArxFTL, ArxFtlTextureContainer, ArxFtlVertex, ArxSelection } from 'arx-convert/types'

/**
 * The parts of a humanoid model a `TWEAK` command can replace.
 */
export type BodyPart = 'head' | 'torso' | 'legs'

/**
 * A partial mesh tweak of an entity: the parts to replace and the model they come from.
 */
export type PartialTweak = {
  /**
   * The parts the tweak replaces.
   */
  readonly parts: readonly BodyPart[]
  /**
   * The path of the tweak FTL.
   */
  readonly modelPath: string
}

/**
 * The order in which the engine merges the parts of one `TWEAK` command.
 */
const PART_ORDER: readonly BodyPart[] = ['head', 'torso', 'legs']

/**
 * The selection name of every body part.
 */
const SELECTION_OF_PART: Readonly<Record<BodyPart, string>> = {
  head: 'head',
  torso: 'chest',
  legs: 'leggings',
}

/**
 * Reads the three body selections of a model.
 *
 * @remarks
 * The engine scans every selection and keeps the last one with the name (`CreateIntermediaryMesh`), and an FTL can
 * carry a name twice: the `leggings` of `human_female_villager` is 16 and 144 vertices, and the game uses the 144.
 *
 * @param model The model to read.
 *
 * @returns The selected vertex indices of the three parts, or `undefined` when a selection is missing.
 */
function bodySelectionsOf(model: ArxFTL): Record<BodyPart, Set<number>> | undefined {
  const head = model.selections.findLast((selection) => {
    return selection.name.toLowerCase() === 'head'
  })
  const chest = model.selections.findLast((selection) => {
    return selection.name.toLowerCase() === 'chest'
  })
  const leggings = model.selections.findLast((selection) => {
    return selection.name.toLowerCase() === 'leggings'
  })

  if (head === undefined || chest === undefined || leggings === undefined) {
    return undefined
  }

  return {
    head: new Set(head.selected),
    torso: new Set(chest.selected),
    legs: new Set(leggings.selected),
  }
}

/**
 * Turns a negative zero into a positive zero, so equal positions give equal keys.
 *
 * @param value The coordinate to read.
 *
 * @returns The coordinate with a negative zero replaced by zero.
 */
function positiveZeroOf(value: number): number {
  if (Object.is(value, -0)) {
    return 0
  }

  return value
}

/**
 * Reads the key of a vertex by its exact position, as the engine's vertex equality compares it.
 *
 * @param vertex The vertex to read.
 *
 * @returns The position as a string key.
 */
function vertexKeyOf(vertex: ArxFtlVertex): string {
  const x = positiveZeroOf(vertex.vector.x)
  const y = positiveZeroOf(vertex.vector.y)
  const z = positiveZeroOf(vertex.vector.z)

  return `${x},${y},${z}`
}

/**
 * Reads the key of a face by the positions of its corners, the way the engine compares faces.
 *
 * @param face The face to read.
 * @param model The model the face belongs to.
 *
 * @returns The face as a string key, or `undefined` when a corner is missing.
 */
function faceKeyOf(face: ArxFace, model: ArxFTL): string | undefined {
  const keys: string[] = []

  for (const index of face.vertexIdx) {
    const vertex = model.vertices[index]

    if (vertex === undefined) {
      return undefined
    }

    keys.push(vertexKeyOf(vertex))
  }

  return keys.join('|')
}

/**
 * Reads the index of a texture container in the merged model, adding it when it is new.
 *
 * @param containers The texture containers of the merged model.
 * @param containerIndices The indices of those containers by their lower case name.
 * @param container The container of the source face.
 *
 * @returns The index of the container in the merged model.
 */
function textureIndexInOf(
  containers: ArxFtlTextureContainer[],
  containerIndices: Map<string, number>,
  container: ArxFtlTextureContainer | undefined,
): number {
  if (container === undefined) {
    return 0
  }

  const key = container.filename.toLowerCase()
  const existing = containerIndices.get(key)

  if (existing !== undefined) {
    return existing
  }

  const index = containers.length

  containers.push(container)
  containerIndices.set(key, index)

  return index
}

/**
 * Merges one body part of a tweak model into the current model, the way `CreateIntermediaryMesh` does.
 *
 * @param current The current mesh of the entity.
 * @param tweak The model of the `TWEAK` command.
 * @param part The part to replace.
 *
 * @returns The merged model, or `undefined` when the two models have no three body selections.
 */
function mergePartOf(current: ArxFTL, tweak: ArxFTL, part: BodyPart): ArxFTL | undefined {
  const currentSelections = bodySelectionsOf(current)
  const tweakSelections = bodySelectionsOf(tweak)

  if (currentSelections === undefined || tweakSelections === undefined) {
    return undefined
  }

  const vertices: ArxFtlVertex[] = []
  const vertexIndices = new Map<string, number>()
  const faces: ArxFace[] = []
  const faceKeys = new Set<string>()
  const textureContainers: ArxFtlTextureContainer[] = []
  const textureContainerIndices = new Map<string, number>()
  const keptParts = PART_ORDER.filter((candidate) => {
    return candidate !== part
  })
  const keptIndices = new Set<number>()

  for (const keptPart of keptParts) {
    for (const index of currentSelections[keptPart]) {
      keptIndices.add(index)
    }
  }

  /**
   * Adds a vertex to the merged model when its position is new.
   *
   * @param vertex The vertex to add.
   *
   * @returns The index of the vertex in the merged model.
   */
  function addVertexOf(vertex: ArxFtlVertex): number {
    const key = vertexKeyOf(vertex)
    const existing = vertexIndices.get(key)

    if (existing !== undefined) {
      return existing
    }

    const index = vertices.length

    vertices.push(vertex)
    vertexIndices.set(key, index)

    return index
  }

  /**
   * Adds a face to the merged model, with its vertices and texture container.
   *
   * @param face The face of the source model.
   * @param source The source model of the face.
   */
  function addFaceOf(face: ArxFace, source: ArxFTL): void {
    const key = faceKeyOf(face, source)

    if (key === undefined || faceKeys.has(key)) {
      return
    }

    const mapped: number[] = []

    for (const index of face.vertexIdx) {
      const vertex = source.vertices[index]

      if (vertex === undefined) {
        return
      }

      mapped.push(addVertexOf(vertex))
    }

    const first = mapped[0]
    const second = mapped[1]
    const third = mapped[2]

    if (first === undefined || second === undefined || third === undefined) {
      return
    }

    faceKeys.add(key)
    faces.push({
      ...face,
      vertexIdx: [first, second, third] as ArxFace['vertexIdx'],
      textureIdx: textureIndexInOf(
        textureContainers,
        textureContainerIndices,
        source.textureContainers[face.textureIdx],
      ),
    })
  }

  for (const keptPart of keptParts) {
    for (const index of currentSelections[keptPart]) {
      const vertex = current.vertices[index]

      if (vertex !== undefined) {
        addVertexOf(vertex)
      }
    }
  }

  for (const index of tweakSelections[part]) {
    const vertex = tweak.vertices[index]

    if (vertex !== undefined) {
      addVertexOf(vertex)
    }
  }

  // the faces of the kept parts survive when all their corners are in those parts
  for (const face of current.faces) {
    const inside = face.vertexIdx.every((index) => {
      return keptIndices.has(index)
    })

    if (inside) {
      addFaceOf(face, current)
    }
  }

  // a face of the tweak is taken when any corner is in the replaced part; the engine adds its forgotten corners
  for (const face of tweak.faces) {
    const inside = face.vertexIdx.some((index) => {
      return tweakSelections[part].has(index)
    })

    if (inside) {
      addFaceOf(face, tweak)
    }
  }

  const selections: ArxSelection[] = []

  for (const candidate of PART_ORDER) {
    let source = current
    let sourceSelections = currentSelections

    if (candidate === part) {
      source = tweak
      sourceSelections = tweakSelections
    }

    const sourceSelection = sourceSelections[candidate]
    const selected: number[] = []
    const seen = new Set<number>()

    for (const index of sourceSelection) {
      const vertex = source.vertices[index]

      if (vertex === undefined) {
        continue
      }

      const merged = vertexIndices.get(vertexKeyOf(vertex))

      if (merged !== undefined && !seen.has(merged)) {
        seen.add(merged)
        selected.push(merged)
      }
    }

    selections.push({ name: SELECTION_OF_PART[candidate], selected })
  }

  return {
    ...current,
    vertices,
    faces,
    textureContainers,
    selections,
  }
}

/**
 * Applies a partial `TWEAK` command to a model.
 *
 * @remarks
 * The engine applies the parts of one command in the order head, torso, legs, and leaves the mesh unchanged when any
 * part can not be merged. The order of the parts is the one of {@link PART_ORDER}, whatever order the script writes
 * them in.
 *
 * @param current The current mesh of the entity.
 * @param tweak The model of the `TWEAK` command.
 * @param parts The parts the command replaces.
 *
 * @returns The merged model, or the current model when the merge fails.
 */
export function applyMeshTweaksOf(current: ArxFTL, tweak: ArxFTL, parts: readonly BodyPart[]): ArxFTL {
  const wanted = new Set(parts)
  let result = current

  for (const part of PART_ORDER) {
    if (!wanted.has(part)) {
      continue
    }

    const merged = mergePartOf(result, tweak, part)

    if (merged === undefined) {
      return current
    }

    result = merged
  }

  return result
}
