import type { ArxFog } from 'arx-convert/types'
import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, type Scene } from 'three'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'

/**
 * The blue of the game's fog debug view.
 *
 * @remarks
 * The draw debug of Arx Libertatis draws a line sphere around every fog in the blue of its debug lines, and the editor
 * follows it: the blue is read as a debug volume, not as the color of the fog (2026-12-01, the owner).
 */
const FOG_RING_COLOR = 0x00_00_ff

/**
 * How many segments a ring of a fog sphere has.
 *
 * @remarks
 * The game's `drawLineSphere` uses 64 sections, and the rings are the **parallel** circles of the sphere: the latitude
 * of every ring, with no vertical line. The editor follows that shape (2026-12-01, the owner).
 */
const FOG_RING_SECTIONS = 64

/**
 * The circles of the fogs of a level, over the mesh of a view.
 */
export type FogOverlay = {
  /**
   * The fogs the overlay draws.
   */
  readonly count: number
  /**
   * Shows or hides the fog circles.
   *
   * @param visible Whether the circles should be drawn.
   */
  readonly setVisible: (visible: boolean) => void
  /**
   * Frees the geometry and the material of the overlay.
   */
  readonly dispose: () => void
}

/**
 * The radius of the debug sphere of a fog.
 *
 * @remarks
 * The game draws `drawLineSphere(Sphere(fog.pos, fog.size))`: the `size` is the radius of the debug sphere, and the
 * `scale` of the definition is the scale of the particles, not of the sphere. Multiplying by the scale made a level 1
 * fog of size 80 and scale 80 a sphere of 3200 units (2026-12-01, the owner).
 *
 * The fixed views read the same radius for their circle: a fog is the same volume in every view, so its size is
 * written once.
 *
 * @param fog The fog of the DLF.
 *
 * @returns The radius, or the default of 80 units when the fog names no usable size.
 */
export function fogRadiusOf(fog: ArxFog): number {
  const { size } = fog

  if (!Number.isFinite(size) || size <= 0) {
    return 80
  }

  return size
}

/**
 * Adds the three great circles of a fog sphere to the positions of the lines.
 *
 * @param fog The fog of the DLF.
 * @param positions The positions of the line segments to add to.
 */
function addRings(fog: ArxFog, positions: number[]): void {
  const center = arxVector3toVector3(fog.position)
  const radius = fogRadiusOf(fog)
  let rings = Math.floor(radius / 10)

  if (rings < 7) {
    rings = 7
  }

  // the latitude of a ring, from the north pole to the south one; the poles themselves are left out like in the game
  for (let ring = 1; ring < rings - 1; ring = ring + 1) {
    const latitude = (ring * Math.PI) / (rings - 1)
    const ringRadius = Math.sin(latitude) * radius
    const z = Math.cos(latitude) * radius

    for (let section = 0; section < FOG_RING_SECTIONS; section = section + 1) {
      const angle = (section / FOG_RING_SECTIONS) * Math.PI * 2
      const next = ((section + 1) / FOG_RING_SECTIONS) * Math.PI * 2
      const x = Math.cos(angle) * ringRadius
      const y = Math.sin(angle) * ringRadius
      const nextX = Math.cos(next) * ringRadius
      const nextY = Math.sin(next) * ringRadius

      positions.push(center.x + x, center.y + y, center.z + z, center.x + nextX, center.y + nextY, center.z + z)
    }
  }
}

/**
 * Builds the debug spheres of the fogs of a level, as the blue circles of the game.
 *
 * @remarks
 * A fog is a volume of the DLF (`position`, `size`), and the game draws a line sphere of its `size` radius around it.
 * The editor draws the same three great circles in blue, so a fog reads as a debug sphere and not as a large solid
 * volume; the model of the fog generator is put at the center by the walkable view (2026-12-01, the owner).
 *
 * The fixed views read the radius of this sphere for a circle of their own (`FixedViewWidget/fogMarks.ts`): a plan reads
 * the rings of a sphere edge-on, so the small views draw one circle that faces the camera instead (2026-12-01, the
 * owner).
 *
 * @param scene The scene to put the circles into.
 * @param fogs The fogs of the level.
 *
 * @returns The overlay, with the circles already in the scene but hidden.
 */
export function createFogOverlay(scene: Scene, fogs: readonly ArxFog[]): FogOverlay {
  const positions: number[] = []
  let count = 0

  for (const fog of fogs) {
    addRings(fog, positions)
    count = count + 1
  }

  const geometry = new BufferGeometry()

  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.computeBoundingSphere()

  const material = new LineBasicMaterial({
    color: FOG_RING_COLOR,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
    depthWrite: false,
  })
  const lines = new LineSegments(geometry, material)

  lines.renderOrder = 8
  lines.frustumCulled = false

  const group = new Group()

  group.visible = false
  group.add(lines)
  scene.add(group)

  return {
    count,
    setVisible: (visible: boolean): void => {
      group.visible = visible
    },
    dispose: (): void => {
      scene.remove(group)
      geometry.dispose()
      material.dispose()
      group.clear()
    },
  }
}
