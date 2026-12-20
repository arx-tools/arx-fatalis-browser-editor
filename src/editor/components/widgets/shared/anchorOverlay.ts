import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  type Scene,
  type Vector3,
} from 'three'
import type { GeneratedAnchor } from '../../../../generator/anchor-generator.js'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'

/**
 * The color of the links of the anchor graph: the green of the old editor's debug view.
 */
const LINK_COLOR = 0x35_d8_4a

/**
 * The color of the vertical anchor ticks: the blue of the old editor's debug view.
 */
const TICK_COLOR = 0x4b_7c_ff

/**
 * The height of an anchor tick in the space of the meshes, like the debug view of the game.
 */
const TICK_HEIGHT = 165

/**
 * The anchor graph of a level, over the mesh of a view.
 */
export type AnchorOverlay = {
  /**
   * The group to put into the scene of a view.
   */
  readonly group: Group
  /**
   * Rebuilds the links and the ticks from a graph.
   *
   * @param anchors The graph, or `undefined` to clear the lines.
   * @param offset The scene position of the level, already mirrored.
   */
  readonly setAnchors: (anchors: readonly GeneratedAnchor[] | undefined, offset: Vector3) => void
  /**
   * Shows or hides the graph.
   *
   * @param visible Whether the graph should be drawn.
   */
  readonly setVisible: (visible: boolean) => void
  /**
   * Shows or hides the vertical anchor ticks, leaving the links alone.
   *
   * @param visible Whether the ticks should be drawn.
   */
  readonly setTicksVisible: (visible: boolean) => void
  /**
   * Frees the geometry and the materials of the overlay.
   */
  readonly dispose: () => void
}

/**
 * Builds the anchor graph overlay of a level.
 *
 * @remarks
 * The graph data is shared by the views, but a three.js object can stand in only one scene: every view that draws the
 * anchors has its own wrapper over the same store. The lines are the same two layers as the old editor's debug view:
 * the links in green and the vertical anchor ticks in blue. The anchors themselves are the points the game walks.
 *
 * @param scene The scene to put the overlay into.
 *
 * @returns The overlay, ready to be shown.
 */
export function attachAnchorOverlay(scene: Scene): AnchorOverlay {
  const linksGeometry = new BufferGeometry()
  const linksMaterial = new LineBasicMaterial({
    color: LINK_COLOR,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  })
  const links = new LineSegments(linksGeometry, linksMaterial)

  const ticksGeometry = new BufferGeometry()
  const ticksMaterial = new LineBasicMaterial({
    color: TICK_COLOR,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  })
  const ticks = new LineSegments(ticksGeometry, ticksMaterial)

  // After the wireframe and the portal outline: the graph is a debug read over the level.
  links.renderOrder = 8
  ticks.renderOrder = 8

  const group = new Group()

  group.add(links, ticks)

  let visible = false
  let ticksVisible = true

  /**
   * Writes the graph points into the two line geometries.
   *
   * @param anchors The graph, or `undefined` to clear the lines.
   * @param offset The scene position of the level, already mirrored.
   */
  function setAnchors(anchors: readonly GeneratedAnchor[] | undefined, offset: Vector3): void {
    const linkPositions: number[] = []
    const tickPositions: number[] = []

    if (anchors !== undefined) {
      // The links point at the indices of the same array, so the world positions are read once.
      const worldPositions = anchors.map((anchor) => {
        return arxVector3toVector3(anchor.position).sub(offset)
      })

      for (const [index, anchor] of anchors.entries()) {
        const from = worldPositions[index]

        tickPositions.push(from.x, from.y, from.z, from.x, from.y + TICK_HEIGHT, from.z)

        for (const linkedIndex of anchor.linkedAnchors) {
          if (linkedIndex <= index || linkedIndex >= anchors.length) {
            continue
          }

          const to = worldPositions[linkedIndex]
          linkPositions.push(from.x, from.y, from.z, to.x, to.y, to.z)
        }
      }
    }

    linksGeometry.setAttribute('position', new BufferAttribute(new Float32Array(linkPositions), 3))
    ticksGeometry.setAttribute('position', new BufferAttribute(new Float32Array(tickPositions), 3))
    linksGeometry.computeBoundingSphere()
    ticksGeometry.computeBoundingSphere()
  }

  setAnchors(undefined, arxVector3toVector3({ x: 0, y: 0, z: 0 }))
  ticks.visible = ticksVisible

  return {
    group,
    setAnchors,
    setVisible: (next: boolean): void => {
      if (next === visible) {
        return
      }

      visible = next

      if (next) {
        scene.add(group)
      } else {
        scene.remove(group)
      }
    },
    setTicksVisible: (next: boolean): void => {
      if (next === ticksVisible) {
        return
      }

      ticksVisible = next
      ticks.visible = next
    },
    dispose: (): void => {
      scene.remove(group)
      linksGeometry.dispose()
      linksMaterial.dispose()
      ticksGeometry.dispose()
      ticksMaterial.dispose()
    },
  }
}
