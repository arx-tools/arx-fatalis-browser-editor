import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  OneMinusSrcColorFactor,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Box3,
  type BufferAttribute,
  type Object3D,
  ZeroFactor,
} from 'three'
import type { ArxInteractiveObject } from 'arx-convert/types'
import { arxVector3toVector3 } from '../../../../../generator/meshes.ts'
import type { EntityAppearance, EntityHalo } from './appearance.ts'

/**
 * The period of the halo wave of the engine, in milliseconds.
 */
export const HALO_WAVE_PERIOD_MS = 628.319

/**
 * The camera depth the fixed objects of the engine use for the halo distance factor.
 */
export const HALO_FIXED_CAMERA_DEPTH = 2100

/**
 * The camera depth the animated objects of the engine use for the halo distance factor.
 */
export const HALO_ANIMATED_CAMERA_DEPTH = 1050

/**
 * Reads the thickness of a halo edge ribbon at a moment of the breath.
 *
 * @remarks
 * The fixed objects of the engine scale the radius of the halo with `wave * 0.1 + 0.7`: the glow breathes around its
 * middle by about a seventh in either direction. The thickness of the ribbons gets that same relative breath.
 *
 * @param baseThickness The middle thickness of the ribbon, in the pixels of the screen.
 * @param timeMilliseconds The time of the frame, in milliseconds.
 * @param amplitude The share of the wave on either side of the middle.
 *
 * @returns The thickness of the ribbon at this moment.
 */
export function haloThicknessOf(baseThickness: number, timeMilliseconds: number, amplitude = 1 / 7): number {
  const phase = ((timeMilliseconds % HALO_WAVE_PERIOD_MS) / HALO_WAVE_PERIOD_MS) * Math.PI * 2
  const wave = Math.sin(phase)
  const wavePart = wave * amplitude
  const breath = wavePart + 1

  return baseThickness * breath
}

/**
 * Tells whether every node above an object is visible.
 *
 * @param object The object to read.
 *
 * @returns True when the object and its parents are drawn.
 */
function isShown(object: Object3D): boolean {
  for (let node: Object3D | null = object; node !== null; node = node.parent) {
    if (!node.visible) {
      return false
    }
  }

  return true
}

/**
 * Keeps the effect meshes out of the pick of the model.
 */
function doNotPick(): void {
  // the effect meshes are not targets of the pick
}

/**
 * The vertices and the side vectors of the halo edge ribbons.
 */
type HaloGeometryData = {
  readonly positions: number[]
  readonly normals: number[]
  readonly outwards: number[]
  readonly outer: number[]
  readonly edgeIndices: number[]
  readonly faceNormal0: number[]
  readonly faceNormal1: number[]
  readonly faceNormal2: number[]
}

/**
 * The corners and the normals of one candidate ribbon of a face.
 */
type HaloFace = {
  readonly a: Vector3
  readonly b: Vector3
  readonly c: Vector3
  readonly normalA: Vector3
  readonly normalB: Vector3
  readonly faceNormals: readonly [Vector3, Vector3, Vector3]
  readonly edgeIndex: number
}

/**
 * Reads the normal of a vertex, or the face normal when the model has none.
 *
 * @param attribute The normal attribute of the geometry.
 * @param index The corner of the triangle.
 * @param matrix The normal matrix of the mesh.
 * @param fallback The normal of the face.
 *
 * @returns The normal of the corner, in the space of the model.
 */
function vertexNormalOf(
  attribute: BufferAttribute | undefined,
  index: number,
  matrix: Matrix3,
  fallback: Vector3,
): Vector3 {
  if (attribute === undefined) {
    return fallback.clone()
  }

  const normal = new Vector3().fromBufferAttribute(attribute, index).applyMatrix3(matrix)

  if (normal.lengthSq() === 0) {
    return fallback.clone()
  }

  return normal.normalize()
}

/**
 * Adds the candidate ribbon of one edge of a face: a rectangle that leaves the edge in the plane of the face, away
 * from the third vertex.
 *
 * @param face The corners and the normals of the candidate.
 * @param data The arrays of the halo geometry.
 */
function appendRibbonOf(face: HaloFace, data: HaloGeometryData): void {
  const { a, b, c, normalA, normalB, faceNormals, edgeIndex } = face
  const middle = new Vector3().addVectors(a, b).multiplyScalar(0.5)
  const outward = middle.sub(c)
  const length = outward.length()

  if (length === 0) {
    return
  }

  outward.divideScalar(length)

  // two triangles: A, B, A' and A', B, B' (the outer side is the end of the ribbon)
  const corners: ReadonlyArray<{
    readonly point: Vector3
    readonly normal: Vector3
    readonly outer: number
  }> = [
    { point: a, normal: normalA, outer: 0 },
    { point: b, normal: normalB, outer: 0 },
    { point: a, normal: normalA, outer: 1 },
    { point: a, normal: normalA, outer: 1 },
    { point: b, normal: normalB, outer: 0 },
    { point: b, normal: normalB, outer: 1 },
  ]

  for (const corner of corners) {
    data.positions.push(corner.point.x, corner.point.y, corner.point.z)
    data.normals.push(corner.normal.x, corner.normal.y, corner.normal.z)
    data.outwards.push(outward.x, outward.y, outward.z)
    data.outer.push(corner.outer)
    data.edgeIndices.push(edgeIndex)
    data.faceNormal0.push(faceNormals[0].x, faceNormals[0].y, faceNormals[0].z)
    data.faceNormal1.push(faceNormals[1].x, faceNormals[1].y, faceNormals[1].z)
    data.faceNormal2.push(faceNormals[2].x, faceNormals[2].y, faceNormals[2].z)
  }
}

/**
 * Reads the candidate ribbons of every visible triangle of a model, in the space of the model.
 *
 * @remarks
 * The engine picks the edge between the two corners with the greatest normal power, and keeps the third corner for
 * the direction of the ribbon. The editor adds the candidate of all three edges of every triangle, and the shader
 * chooses the same one the engine chooses.
 *
 * @param template The model of the entity.
 *
 * @returns The arrays of the halo geometry.
 */
function haloGeometryOf(template: Group): HaloGeometryData {
  const data: HaloGeometryData = {
    positions: [],
    normals: [],
    outwards: [],
    outer: [],
    edgeIndices: [],
    faceNormal0: [],
    faceNormal1: [],
    faceNormal2: [],
  }
  const rootInverse = template.matrixWorld.clone().invert()

  template.traverse((child) => {
    if (!(child instanceof Mesh) || !isShown(child)) {
      return
    }

    const geometry = child.geometry as BufferGeometry
    const positionAttribute = geometry.getAttribute('position')

    if (positionAttribute === undefined) {
      return
    }

    const normalAttribute = geometry.getAttribute('normal') as BufferAttribute | undefined
    const matrix = new Matrix4().multiplyMatrices(rootInverse, child.matrixWorld)
    const normalMatrix = new Matrix3().getNormalMatrix(matrix)
    const index = geometry.getIndex()
    let { count } = positionAttribute

    if (index !== null) {
      count = index.count
    }

    for (let corner = 0; corner + 2 < count; corner = corner + 3) {
      let first = corner
      let second = corner + 1
      let third = corner + 2

      if (index !== null) {
        first = index.getX(corner)
        second = index.getX(corner + 1)
        third = index.getX(corner + 2)
      }

      const a = new Vector3().fromBufferAttribute(positionAttribute, first).applyMatrix4(matrix)
      const b = new Vector3().fromBufferAttribute(positionAttribute, second).applyMatrix4(matrix)
      const c = new Vector3().fromBufferAttribute(positionAttribute, third).applyMatrix4(matrix)
      const faceNormal = new Vector3().crossVectors(new Vector3().subVectors(b, a), new Vector3().subVectors(c, a))

      if (faceNormal.lengthSq() === 0) {
        continue
      }

      faceNormal.normalize()

      const normal0 = vertexNormalOf(normalAttribute, first, normalMatrix, faceNormal)
      const normal1 = vertexNormalOf(normalAttribute, second, normalMatrix, faceNormal)
      const normal2 = vertexNormalOf(normalAttribute, third, normalMatrix, faceNormal)
      const faceNormals: readonly [Vector3, Vector3, Vector3] = [normal0, normal1, normal2]

      appendRibbonOf({ a, b, c, normalA: normal0, normalB: normal1, faceNormals, edgeIndex: 0 }, data)
      appendRibbonOf({ a: b, b: c, c: a, normalA: normal1, normalB: normal2, faceNormals, edgeIndex: 1 }, data)
      appendRibbonOf({ a: c, b: a, c: b, normalA: normal2, normalB: normal0, faceNormals, edgeIndex: 2 }, data)
    }
  })

  return data
}

/**
 * Builds the halo of a model.
 *
 * @remarks
 * The game draws the halo along the edges of the faces: the power of a corner comes from its normal, the edge between
 * the two strongest corners gets a rectangle that leaves it in the plane of the face, and the rectangle breathes with
 * the engine wave. The editor builds the three candidates of every face and the shader picks the edge the engine picks,
 * with the power of the engine (the rotated normal for a fixed object and the camera normal for an animated one). The
 * distance of the camera and the wave scale the thickness of the ribbon. The negative halo of the engine darkens the
 * rim instead of adding its colour, so it uses the inverse blend.
 *
 * @param template The model of the entity.
 * @param halo The halo the script leaves.
 * @param cameraDepth The camera depth of the halo distance factor: the engine uses 2100 for a fixed object and 1050
 * for an animated one.
 *
 * @returns The halo group, or `undefined` when there is no halo to draw.
 */
export function haloGroupOf(template: Group, halo: EntityHalo, cameraDepth: number): Group | undefined {
  if (!halo.active || halo.radius <= 0) {
    return undefined
  }

  template.updateMatrixWorld(true)

  const data = haloGeometryOf(template)

  if (data.positions.length === 0) {
    return undefined
  }

  let radiusFactor = 0.63
  let amplitude = 1 / 7
  let animated = 0

  if (cameraDepth === HALO_ANIMATED_CAMERA_DEPTH) {
    radiusFactor = 0.6
    amplitude = 0.1
    animated = 1
  }

  const baseThickness = halo.radius * radiusFactor
  const color = new Color(halo.color.r, halo.color.g, halo.color.b)
  const viewportUniform = { value: new Vector2(1, 1) }
  const material = new ShaderMaterial({
    depthWrite: false,
    fragmentShader: `
      uniform vec3 haloColor;
      uniform float opacity;
      varying float vOuter;
      varying float vPower;

      void main() {
        float fade = pow(1.0 - clamp(vOuter, 0.0, 1.0), 1.7);
        float alpha = fade * vPower * opacity;
        if (alpha < 0.01) {
          discard;
        }
        gl_FragColor = vec4(haloColor, alpha);
      }
    `,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: DoubleSide,
    transparent: true,
    uniforms: {
      haloAnimated: { value: animated },
      haloCameraDepth: { value: cameraDepth },
      haloColor: { value: color },
      haloThickness: { value: baseThickness },
      haloViewport: viewportUniform,
      opacity: { value: 0.5 },
    },
    vertexShader: `
      attribute vec3 outward;
      attribute float outer;
      attribute float edgeIndex;
      attribute vec3 faceNormal0;
      attribute vec3 faceNormal1;
      attribute vec3 faceNormal2;
      uniform float haloAnimated;
      uniform float haloCameraDepth;
      uniform float haloThickness;
      uniform vec2 haloViewport;
      varying float vOuter;
      varying float vPower;

      float powerOf(vec3 normal) {
        if (haloAnimated > 0.5) {
          vec3 viewNormal = normalize(normalMatrix * normal);
          return clamp(1.0 - abs(viewNormal.z * 0.5), 0.0, 1.0);
        }
        vec3 rotated = normalize(mat3(modelMatrix) * normal);
        return clamp(1.0 - abs(rotated.z * 0.5), 0.0, 1.0);
      }

      void main() {
        vec4 baseViewPosition = modelViewMatrix * vec4(position, 1.0);
        float distance = length(baseViewPosition.xyz);
        float depthFactor = clamp(1.0 - distance / haloCameraDepth, 0.0, 1.0);
        depthFactor = pow(depthFactor, 6.0);
        depthFactor = clamp(depthFactor, 0.25, 0.9);
        float p0 = powerOf(faceNormal0);
        float p1 = powerOf(faceNormal1);
        float p2 = powerOf(faceNormal2);
        float selectedEdge;
        if (p0 >= p1 && p1 >= p2) {
          selectedEdge = 0.0;
        } else if (p0 >= p2 && p2 >= p1) {
          selectedEdge = 2.0;
        } else if (p1 >= p0 && p0 >= p2) {
          selectedEdge = 0.0;
        } else if (p1 >= p2 && p2 >= p0) {
          selectedEdge = 1.0;
        } else if (p2 >= p0 && p0 >= p1) {
          selectedEdge = 2.0;
        } else {
          selectedEdge = 1.0;
        }
        float endpointPower = powerOf(normal);
        float pairFirst;
        float pairSecond;
        if (edgeIndex < 0.5) {
          pairFirst = max(p0, p1);
          pairSecond = min(p0, p1);
        } else if (edgeIndex < 1.5) {
          pairFirst = max(p1, p2);
          pairSecond = min(p1, p2);
        } else {
          pairFirst = max(p2, p0);
          pairSecond = min(p2, p0);
        }
        float firstLimit = 70.0 / 255.0;
        float secondLimit = 60.0 / 255.0;
        if (haloAnimated > 0.5) {
          firstLimit = 150.0 / 255.0;
          secondLimit = 110.0 / 255.0;
        }
        float selected = 0.0;
        if (edgeIndex == selectedEdge && pairFirst > firstLimit && pairSecond > secondLimit) {
          selected = endpointPower;
        }
        vPower = selected;
        vOuter = outer;
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        vec4 clip = projectionMatrix * viewPosition;
        vec3 viewOutward = mat3(modelViewMatrix) * outward;
        vec2 screenDirection = vec2(
          projectionMatrix[0][0] * viewOutward.x * haloViewport.x,
          projectionMatrix[1][1] * viewOutward.y * haloViewport.y
        );
        float directionLength = length(screenDirection);
        if (directionLength > 0.0) {
          screenDirection /= directionLength;
        }
        if (screenDirection.x < 0.0) {
          screenDirection *= 1.2;
        }
        float widthPixels = haloThickness * outer * depthFactor;
        // the engine divides the offset in screen pixels by the viewport: the base siz is in pixels now
        clip.xy += screenDirection * widthPixels * 2.0 / haloViewport * clip.w;
        gl_Position = clip;
      }
    `,
  })

  if (halo.negative) {
    material.blending = CustomBlending
    material.blendSrc = ZeroFactor
    material.blendDst = OneMinusSrcColorFactor
  } else {
    material.blending = AdditiveBlending
  }

  const geometry = new BufferGeometry()

  geometry.setAttribute('position', new Float32BufferAttribute(data.positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(data.normals, 3))
  geometry.setAttribute('outward', new Float32BufferAttribute(data.outwards, 3))
  geometry.setAttribute('outer', new Float32BufferAttribute(data.outer, 1))
  geometry.setAttribute('edgeIndex', new Float32BufferAttribute(data.edgeIndices, 1))
  geometry.setAttribute('faceNormal0', new Float32BufferAttribute(data.faceNormal0, 3))
  geometry.setAttribute('faceNormal1', new Float32BufferAttribute(data.faceNormal1, 3))
  geometry.setAttribute('faceNormal2', new Float32BufferAttribute(data.faceNormal2, 3))

  const mesh = new Mesh(geometry, material)
  const viewport = new Vector2()

  mesh.name = 'entity-halo-ribbons'
  mesh.userData.entityEffect = true
  mesh.raycast = doNotPick
  mesh.onBeforeRender = (renderer): void => {
    renderer.getSize(viewport)
    viewportUniform.value.set(viewport.x, viewport.y)
    material.uniforms.haloThickness.value = haloThicknessOf(baseThickness, performance.now(), amplitude)
  }

  const group = new Group()

  group.name = 'entity-halo'
  group.userData.entityEffect = true
  group.add(mesh)

  return group
}

/**
 * Builds the blob shadow of an entity.
 *
 * @remarks
 * The game draws a soft dark quad under the model when the entity has no `IO_NOSHADOW` flag, on the floor the entity
 * stands over. The editor keeps that as a small radial quad at the floor under the entity; its plane is held flat in
 * the world while the instance keeps its place, angle and scale.
 *
 * @param instance The instance of the entity, with its place, angle and scale already written.
 * @param appearance The appearance of the entity, for the scale and the shadow switch.
 * @param entity The interactive object of the DLF.
 * @param bounds The box around the model, in its own space.
 * @param floorY The floor under the entity, in the local space of the level.
 *
 * @returns The shadow mesh, or `undefined` when the entity has no shadow.
 */
export function shadowMeshOf(
  instance: Group,
  appearance: EntityAppearance,
  entity: Pick<ArxInteractiveObject, 'position'>,
  bounds: Box3,
  floorY: number,
): Mesh | undefined {
  if (!appearance.shadow) {
    return undefined
  }

  const scale = Math.max(appearance.scale, 0.001)
  const width = bounds.max.x - bounds.min.x
  const depth = bounds.max.z - bounds.min.z
  const size = Math.max(8, Math.max(width, depth) * scale * 0.8)
  const quaternion = instance.quaternion.clone().invert()
  const floor = arxVector3toVector3({ x: entity.position.x, y: floorY, z: entity.position.z })

  floor.y = floor.y + 0.05

  const position = floor.clone().sub(instance.position).applyQuaternion(quaternion).divideScalar(scale)
  const geometry = new PlaneGeometry(1, 1)

  geometry.rotateX(-Math.PI / 2)

  const material = new ShaderMaterial({
    depthWrite: false,
    fragmentShader: `
      uniform float opacity;
      varying vec2 vUv;

      void main() {
        float distance = length(vUv - 0.5) * 2.0;
        if (distance >= 1.0) {
          discard;
        }
        float alpha = pow(1.0 - distance, 1.7) * opacity;
        gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
      }
    `,
    side: DoubleSide,
    transparent: true,
    uniforms: {
      opacity: { value: 0.55 },
    },
    vertexShader: `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
  })
  const mesh = new Mesh(geometry, material)

  mesh.name = 'entity-shadow'
  mesh.position.copy(position)
  mesh.quaternion.copy(quaternion)
  mesh.scale.set(size / scale, 1, size / scale)
  mesh.renderOrder = -1
  mesh.userData.entityEffect = true
  mesh.raycast = doNotPick

  return mesh
}
