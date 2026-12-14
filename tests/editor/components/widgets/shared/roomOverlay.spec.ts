import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BufferAttribute, Color, SRGBColorSpace } from 'three'
import {
  createRoomOverlay,
  positionSnapshotOf,
  roomsNeedRepaint,
  type RoomOverlay,
} from '../../../../../src/editor/components/widgets/shared/roomOverlay.ts'
import { createBlankLevelFiles, FLAT_PRESET } from '../../../../../src/editor/modules/level/blankLevel.ts'
import { ArxMap } from '../../../../../src/generator/ArxMap.ts'
import { ROOM_COLORS } from '../../../../../src/generator/rooms.ts'
import { Settings } from '../../../../../src/generator/Settings.ts'

/**
 * Builds the blank level of the editor, whose faces are all in room 1.
 *
 * @returns The level, ready to be read.
 */
function mapOf(): ArxMap {
  const files = createBlankLevelFiles(FLAT_PRESET)

  return new ArxMap(files.dlf, files.fts, files.llf, { settings: new Settings({ seed: '1' }) })
}

/**
 * Reads the color of a vertex of the room map.
 *
 * @param overlay The room map to read.
 * @param vertex The index of the vertex.
 *
 * @returns The color the map gives that vertex.
 */
function colorOf(overlay: RoomOverlay, vertex: number): Color {
  const attribute = overlay.mesh.geometry.getAttribute('color')

  return new Color(attribute.getX(vertex), attribute.getY(vertex), attribute.getZ(vertex))
}

/**
 * Tells whether a color is not brighter than another one, channel by channel.
 *
 * @param first The color to read.
 * @param second The color it is compared to.
 *
 * @returns True when no channel of the first is above the second.
 */
function isNoBrighter(first: Color, second: Color): boolean {
  return first.r <= second.r && first.g <= second.g && first.b <= second.b
}

void describe('createRoomOverlay', () => {
  void it('dims every room by default, and brightens the highlighted ones', () => {
    const map = mapOf()
    const overlay = createRoomOverlay(map)

    // the map starts dark: the first vertex is the dimmed color of room 1
    const dimmed = colorOf(overlay, 0)

    // the room in the highlight keeps its full color
    overlay.setHighlight(new Set([1]))

    const full = colorOf(overlay, 0)

    assert.ok(isNoBrighter(dimmed, full))
    assert.ok(dimmed.r < full.r || dimmed.g < full.g || dimmed.b < full.b)

    // an empty highlight dims the room again
    overlay.setHighlight(new Set())

    const dimmedAgain = colorOf(overlay, 0)

    assert.deepEqual([dimmedAgain.r, dimmedAgain.g, dimmedAgain.b], [dimmed.r, dimmed.g, dimmed.b])
  })
})

void describe('roomsNeedRepaint', () => {
  // the buffer of the level, and the next one an edit builds: `refillGeometry` makes a new one on an insert
  const first = new BufferAttribute(new Float32Array(9), 3)
  const second = new BufferAttribute(new Float32Array(9), 3)
  const paintedFirst = { attribute: first, version: 0 }

  void it('repaints when the geometry of the level was rebuilt', () => {
    // a delete or an insert: the attribute still has the positions and the colors of the old buffers
    assert.equal(
      roomsNeedRepaint({
        level: { attribute: second, version: 0 },
        painted: paintedFirst,
        paintedRevision: 3,
        revision: 3,
      }),
      true,
    )
  })

  void it('repaints when the buffer was written in place', () => {
    // a translate, a rotation or a scale: the same attribute, a new version, and the map still has the old positions
    assert.equal(
      roomsNeedRepaint({
        level: { attribute: first, version: 1 },
        painted: paintedFirst,
        paintedRevision: 3,
        revision: 3,
      }),
      true,
    )
  })

  void it('repaints when the rooms of the faces were written', () => {
    // a move into another room leaves the buffers as they were: only the revision of the rooms tells it
    assert.equal(
      roomsNeedRepaint({ level: paintedFirst, painted: paintedFirst, paintedRevision: 3, revision: 4 }),
      true,
    )
  })

  void it('keeps the colors of a texture or a uv edit', () => {
    assert.equal(
      roomsNeedRepaint({ level: paintedFirst, painted: paintedFirst, paintedRevision: 4, revision: 4 }),
      false,
    )
  })
})

void describe('createRoomOverlay and the palette of the level', () => {
  void it('leaves the color attribute of the level geometry alone', () => {
    const map = mapOf()
    const { geometry } = map.solidMeshes[0]
    const palette = new Float32Array(geometry.getAttribute('position').count * 3)

    palette.fill(0.25)
    geometry.setAttribute('color', new BufferAttribute(palette, 3))

    const overlay = createRoomOverlay(map)

    // the room map writes its own geometry: the palette (the light of the level) keeps the values the bake wrote
    assert.equal(geometry.getAttribute('color').array[0], 0.25)
    assert.notEqual(overlay.mesh.geometry, geometry)
    assert.notEqual(overlay.mesh.geometry.getAttribute('color').array[0], 0.25)
  })
})

void describe('createRoomOverlay with a moved face', () => {
  void it('is stale after a translate, which keeps the buffer and moves it in place', () => {
    // a translate writes into the buffer the map copied (the attribute stays, its version moves on), so a decision that
    // only reads the vertex count would keep the map at the old place (the carpet lifted over the throne room, 2026-11-24)
    const map = mapOf()
    const overlay = createRoomOverlay(map)
    const { painted } = overlay

    map.polygons.translate([0], { x: 0, y: 64, z: 0 })

    const level = positionSnapshotOf(map)

    assert.equal(level?.attribute, painted?.attribute)
    assert.notEqual(level?.version, painted?.version)
    assert.equal(roomsNeedRepaint({ level, painted, paintedRevision: 0, revision: 0 }), true)
  })
})

void describe('the write of the highlight of the room map', () => {
  void it('writes the rooms the highlight changes, and keeps the buffer of the rest', () => {
    const map = mapOf()

    // the first face is a room of its own, so the two rooms can be told apart
    map.polygons[0].room = 2

    const overlay = createRoomOverlay(map)
    const attribute = overlay.mesh.geometry.getAttribute('color')
    const otherTriangle = map.triangleToPolygon.findIndex((polygonIndex) => {
      return map.polygons[polygonIndex]?.room === 1
    })
    const otherVertex = otherTriangle * 3
    const otherBefore = colorOf(overlay, otherVertex)

    overlay.setHighlight(new Set([2]))

    // the buffer of the colors is the same one, and the room the highlight does not touch keeps its color
    assert.strictEqual(overlay.mesh.geometry.getAttribute('color'), attribute)
    assert.deepStrictEqual(colorOf(overlay, otherVertex).toArray(), otherBefore.toArray())

    // the first face took the hover color of its room
    const hover = colorOf(overlay, 0)
    const expected = new Color(ROOM_COLORS[1])

    assert.ok(Math.abs(hover.r - expected.r) < 0.000_001)
    assert.ok(Math.abs(hover.g - expected.g) < 0.000_001)
    assert.ok(Math.abs(hover.b - expected.b) < 0.000_001)

    // the highlight of the other room dims the first face again, and the same buffer takes it
    overlay.setHighlight(new Set([1]))

    const dimmed = colorOf(overlay, 0)

    assert.strictEqual(overlay.mesh.geometry.getAttribute('color'), attribute)
    assert.ok(dimmed.r < hover.r || dimmed.g < hover.g || dimmed.b < hover.b)
  })
})

void describe('createRoomOverlay with a new room', () => {
  void it('colors a room the level did not have when the map was built', () => {
    // the blank level has room 1 only; a face moves into room 2 (the same buffers), and a repaint has to know the room
    const map = mapOf()

    map.polygons[0].room = 2

    const overlay = createRoomOverlay(map)

    assert.ok(overlay.coloring.colors.has(2))
    assert.equal(overlay.coloring.colors.size, 2)
  })
})

void describe('createRoomOverlay with a moved room', () => {
  void it('reads the rooms again when the highlight arrives after the rooms changed', () => {
    // the replay of the stored steps writes the rooms without a repaint, and the selection that follows is the first
    // highlight: the coloring the overlay was built with is stale by then, and the new room would read as no room
    const map = mapOf()
    const overlay = createRoomOverlay(map)

    map.polygons[0].room = 2
    overlay.setHighlight(new Set([2]))

    const color = colorOf(overlay, 0)
    const expected = new Color(ROOM_COLORS[1])

    assert.ok(Math.abs(color.r - expected.r) < 0.000_001)
    assert.ok(Math.abs(color.g - expected.g) < 0.000_001)
    assert.ok(Math.abs(color.b - expected.b) < 0.000_001)
  })
})

void describe('the active rooms of the room map', () => {
  void it('takes the stronger color over the hover', () => {
    const overlay = createRoomOverlay(mapOf())

    // the hover keeps the color of the palette
    overlay.setHighlight(new Set([1]))

    const hover = colorOf(overlay, 0)

    // the picked room takes the step of the dimmed color applied once more
    overlay.setActive(new Set([1]))

    const active = colorOf(overlay, 0)

    assert.ok(isNoBrighter(hover, active))
    assert.ok(hover.r < active.r || hover.g < active.g || hover.b < active.b)

    // the pick goes back to the hover, and the hover to the dimmed color
    overlay.setActive(new Set())

    const backToHover = colorOf(overlay, 0)

    assert.deepEqual([backToHover.r, backToHover.g, backToHover.b], [hover.r, hover.g, hover.b])

    overlay.setHighlight(new Set())

    const away = colorOf(overlay, 0)

    assert.ok(isNoBrighter(away, hover))
  })
})

void describe('the rename of a room', () => {
  /**
   * Reads the lightness of a color of the map, the channel the steps of the states move.
   *
   * @param color The color of a vertex, as the map wrote it.
   *
   * @returns The lightness of the color in the sRGB space.
   */
  function lightnessOf(color: Color): number {
    return color.getHSL({ h: 0, l: 0, s: 0 }, SRGBColorSpace).l
  }

  void it('adds half of the step between the dimmed color and the hover color', () => {
    const overlay = createRoomOverlay(mapOf())

    const dimmed = colorOf(overlay, 0)

    overlay.setHighlight(new Set([1]))

    const hover = colorOf(overlay, 0)

    overlay.setHighlight(new Set())
    overlay.setRenaming(1)

    const rename = colorOf(overlay, 0)

    // the room being renamed reads over its dimmed color, and under its hover color
    assert.ok(lightnessOf(dimmed) < lightnessOf(rename))
    assert.ok(lightnessOf(rename) < lightnessOf(hover))

    // the room under the pointer takes the same half step over the hover
    overlay.setHighlight(new Set([1]))

    const renameHover = colorOf(overlay, 0)

    assert.ok(lightnessOf(hover) < lightnessOf(renameHover))

    // and the picked room the whole step, with the half of the rename over it
    overlay.setActive(new Set([1]))

    const renameActive = colorOf(overlay, 0)

    assert.ok(lightnessOf(renameHover) < lightnessOf(renameActive))

    // the field closes: the room goes back to the color of its state
    overlay.setRenaming(undefined)

    const active = colorOf(overlay, 0)

    assert.ok(lightnessOf(active) < lightnessOf(renameActive))
    assert.ok(lightnessOf(hover) < lightnessOf(active))
  })
})
