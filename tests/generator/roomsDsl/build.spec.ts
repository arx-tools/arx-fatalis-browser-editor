import { describe, it, type TestContext } from 'node:test'
import type { ArxPolygon, ArxVector3 } from 'arx-convert/types'
import { isQuad } from 'arx-convert/utils'
import { buildRoomsLevel, type RoomsLevel, type RoomsLevelOptions } from '../../../src/generator/roomsDsl/build.ts'
import { compileRooms } from '../../../src/generator/roomsDsl/compile.ts'
import type { RoomsDocument } from '../../../src/generator/roomsDsl/types.ts'
import { parseRooms } from '../../../src/generator/roomsDsl/parse.ts'
import { isClosedVolume, signedVolumeOf } from '../../../src/generator/csg/volume.ts'

/**
 * The source of a flat plane with the generator's own texture.
 */
const FLAT_SOURCE = `define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 1100 500 1100 plane
with light
`

/**
 * Builds a level of a source, around the origin of the source by default.
 *
 * @param source The source to build.
 * @param options The place of the level and the side of a square of a face.
 *
 * @returns The parts of the level.
 */
function levelOf(source: string, options: Partial<RoomsLevelOptions> = {}): RoomsLevel {
  return compileRooms(source, { origin: { x: 0, y: 0, z: 0 }, tileSize: 100, ...options })
}

/**
 * Reads the normal of the winding of a polygon.
 *
 * @remarks
 * The reader of the game builds the two triangles of a quad as `a,b,c` and `c,b,d`, so the normal of the first one is
 * what the culling sees. A face of a room has to turn its normal toward the inside, or the game drops it.
 *
 * @param polygon The polygon to read.
 *
 * @returns The unit normal of the winding.
 */
function windingNormalOf(polygon: ArxPolygon): ArxVector3 {
  const [a, b, c] = polygon.vertices
  const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }
  const ac = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z }
  const crossYZ = ab.y * ac.z
  const crossZY = ab.z * ac.y
  const crossZX = ab.z * ac.x
  const crossXZ = ab.x * ac.z
  const crossXY = ab.x * ac.y
  const crossYX = ab.y * ac.x
  const normal = { x: crossYZ - crossZY, y: crossZX - crossXZ, z: crossXY - crossYX }
  const length = Math.hypot(normal.x, normal.y, normal.z)

  return { x: normal.x / length, y: normal.y / length, z: normal.z / length }
}

/**
 * Reads a polygon as the numbers of a test.
 *
 * @param polygon The polygon to read.
 *
 * @returns The four corners, in the order of the file.
 */
function cornersOf(polygon: ArxPolygon): Array<[number, number, number]> {
  return polygon.vertices.map((vertex) => {
    return [vertex.x, vertex.y, vertex.z]
  })
}

void describe('the rooms of a source', () => {
  void it('gives every room add its own room, in the order of the source', (t: TestContext) => {
    const level = levelOf(`define plane {
  ceiling off
  wall off
  floor custom a.jpg
}

room add 100 100 100 plane
room add 100 100 100 plane x++
room add 100 100 100 plane x++
`)
    const rooms = level.polygons.map((polygon) => {
      return polygon.room
    })

    t.assert.deepStrictEqual([...new Set(rooms)], [1, 2, 3])
    t.assert.deepStrictEqual(rooms, [1, 2, 3])
  })

  void it('starts the rooms at the first room of the options', (t: TestContext) => {
    const level = levelOf(
      `define plane {
  floor custom a.jpg
}

room add 100 100 100 plane
room add 100 100 100 plane x++
`,
      { firstRoom: 5 },
    )
    const rooms = level.polygons.map((polygon) => {
      return polygon.room
    })

    t.assert.deepStrictEqual([...new Set(rooms)], [5, 6])
  })
})

void describe('the naive union of the rooms', () => {
  void it('opens two rooms into each other at their shared wall', (t: TestContext) => {
    const level = levelOf(`define box {
  floor custom a.jpg
  wall custom a.jpg
  ceiling custom a.jpg
}

room add 100 100 100 box
room add 100 100 100 box x++
`)
    const keys = new Set(
      level.polygons.map((polygon) => {
        return polygon.vertices
          .map((vertex) => {
            return `${vertex.x} ${vertex.y} ${vertex.z}`
          })
          .toSorted()
          .join('|')
      }),
    )

    // six faces of a room, and the two of the shared wall are gone
    t.assert.strictEqual(level.polygons.length, 10)
    // no two faces stand on the same rectangle
    t.assert.strictEqual(keys.size, level.polygons.length)
  })
})

void describe('the union of two rooms that overlap', () => {
  void it('joins them into one closed volume, without the walls inside each other', (t: TestContext) => {
    const level = levelOf(`pragma tile-size 50

room add 500 400 700 default
with light 70%

cursor move -50 0 0

room add 300 300 500 default x++
with light
`)
    let floorArea = 0

    for (const polygon of level.polygons) {
      if (polygon.norm.y === -1) {
        floorArea = floorArea + polygon.area
      }
    }

    const innerWalls = level.polygons.filter((polygon) => {
      const xs = polygon.vertices.map((vertex) => {
        return vertex.x
      })
      const onTheEastWall = xs.every((x) => {
        return Math.abs(x - 250) < 1e-3
      })
      const onTheWestWall = xs.every((x) => {
        return Math.abs(x - 200) < 1e-3
      })

      if (!onTheEastWall && !onTheWestWall) {
        return false
      }

      return polygon.vertices.every((vertex) => {
        return vertex.y >= -300 - 1e-3 && vertex.y <= 1e-3 && vertex.z >= -250 - 1e-3 && vertex.z <= 250 + 1e-3
      })
    })

    // the union of the two boxes: 500 * 400 * 700 + 300 * 300 * 500 - 50 * 300 * 500
    t.assert.strictEqual(isClosedVolume(level.polygons), true)
    t.assert.strictEqual(Math.round(signedVolumeOf(level.polygons)), -177_500_000)
    // the floor of the union is 500 * 700 + 300 * 500 - 50 * 500, with no hole and no double face
    t.assert.strictEqual(Math.round(floorArea), 475_000)
    // the wall the two rooms share is not there any more
    t.assert.strictEqual(innerWalls.length, 0)
  })

  void it('keeps the room of every face of the union', (t: TestContext) => {
    const level = levelOf(`pragma tile-size 50

room add 500 400 700 default
with light 70%

cursor move -50 0 0

room add 300 300 500 default x++
with light
`)
    const rooms = new Set(
      level.polygons.map((polygon) => {
        return polygon.room
      }),
    )

    t.assert.deepStrictEqual(
      [...rooms].toSorted((one, other) => {
        return one - other
      }),
      [1, 2],
    )
  })
})

/**
 * Tells whether the perimeter of a face runs along the two axes of its plane.
 *
 * @param polygon The face to read.
 *
 * @returns True when every edge of the perimeter stays on one of the two axes.
 */
function isAxisAligned(polygon: ArxPolygon): boolean {
  const [a, b, c, d] = polygon.vertices

  if (a === undefined || b === undefined || c === undefined || d === undefined) {
    return false
  }

  const normal = polygon.norm
  const x = Math.abs(normal.x)
  const y = Math.abs(normal.y)
  const z = Math.abs(normal.z)
  let first = 0
  let second = 1

  if (x >= y && x >= z) {
    first = 1
    second = 2
  } else if (y >= z) {
    first = 0
    second = 2
  } else {
    first = 0
    second = 1
  }

  const loop = [a, b, d, c]

  for (let at = 0; at < loop.length; at = at + 1) {
    const from = loop[at]
    const to = loop[(at + 1) % loop.length]

    if (from === undefined || to === undefined) {
      return false
    }

    const one = [from.x, from.y, from.z][first] ?? 0
    const other = [to.x, to.y, to.z][first] ?? 0
    const oneOnSecond = [from.x, from.y, from.z][second] ?? 0
    const otherOnSecond = [to.x, to.y, to.z][second] ?? 0

    if (Math.abs(one - other) > 1e-3 && Math.abs(oneOnSecond - otherOnSecond) > 1e-3) {
      return false
    }
  }

  return true
}

/**
 * Reads the id of a texture container of a level, by the name of its file.
 *
 * @param level The level to read.
 * @param filename The name of the texture.
 *
 * @returns The id of the container, or `undefined` when the level does not have it.
 */
function containerIdOf(level: RoomsLevel, filename: string): number | undefined {
  return level.textureContainers.find((container) => {
    return container.filename === filename
  })?.id
}

void describe('the union of two rooms that touch over a part of a wall', () => {
  void it('takes the shared wall out, even when the two faces are not the same rectangle', (t: TestContext) => {
    const level = levelOf(`# pragma tile-size 50

room add 1000 400 700 default
with light 70%

cursor save main-hall
cursor restore main-hall
cursor move 0 0 7
room add 300 300 500 default x++
with light
`)
    const sharedWall = level.polygons.filter((polygon) => {
      const xs = polygon.vertices.map((vertex) => {
        return vertex.x
      })
      const ys = polygon.vertices.map((vertex) => {
        return vertex.y
      })
      const zs = polygon.vertices.map((vertex) => {
        return vertex.z
      })

      return (
        xs.every((x) => {
          return Math.abs(x - 500) < 1e-3
        }) &&
        ys.every((y) => {
          return y >= -300 - 1e-3 && y <= 1e-3
        }) &&
        zs.every((z) => {
          return z >= -243 - 1e-3 && z <= 257 + 1e-3
        })
      )
    })

    // the second room's west wall and the part of the first's east wall inside it are out; the rest of the first's
    // wall (above the second's ceiling, and outside its z range) stays
    t.assert.strictEqual(sharedWall.length, 0)
    // the two boxes touch, so the volume is the sum of the two: 1000 * 400 * 700 + 300 * 300 * 500
    t.assert.strictEqual(isClosedVolume(level.polygons), true)
    t.assert.strictEqual(Math.round(signedVolumeOf(level.polygons)), -325_000_000)
    t.assert.deepStrictEqual(
      [
        ...new Set(
          level.polygons.map((polygon) => {
            return polygon.room
          }),
        ),
      ].toSorted((one, other) => {
        return one - other
      }),
      [1, 2],
    )
  })
})

void describe('the room of a cursor save', () => {
  void it('cuts the saved room after a restore, not the last one', (t: TestContext) => {
    const level = levelOf(`room add 1000 400 700 default
with light 70%

cursor move 0 -10 0
cursor save küszöb
room add 30 280 470 default x++

cursor move 0 10 0
room add 290 300 500 default x++
with light

cursor restore küszöb
room remove 100 100 100 default x+
`)
    const redWall = level.polygons.filter((polygon) => {
      if (polygon.room !== 1) {
        return false
      }

      if (
        polygon.vertices.some((vertex) => {
          return Math.abs(vertex.x - 500) >= 1e-3
        })
      ) {
        return false
      }

      const count = polygon.vertices.length
      const z =
        polygon.vertices.reduce((sum, vertex) => {
          return sum + vertex.z
        }, 0) / count
      const y =
        polygon.vertices.reduce((sum, vertex) => {
          return sum + vertex.y
        }, 0) / count

      return z >= -50 && z <= 50 && y >= -110 && y <= -10
    })

    // the restore brings the red room back as the room of the operations: the cut carves its east wall (the wall of
    // the red room at the place of the cut goes, and the inner face of the cut at x = 400 stays), and the blue room
    // (the last one) keeps its faces
    t.assert.strictEqual(redWall.length, 0)
    t.assert.ok(
      level.polygons.some((polygon) => {
        return (
          polygon.room === 1 &&
          polygon.vertices.every((vertex) => {
            return Math.abs(vertex.x - 400) < 1e-3
          })
        )
      }),
    )
    t.assert.ok(
      level.polygons.some((polygon) => {
        return polygon.room === 3
      }),
    )
  })
})

void describe('the portals of the touching rooms', () => {
  void it('joins two rooms that touch over a wall with the full opening', (t: TestContext) => {
    const level = levelOf(`room add 1000 400 700 default

cursor move 0 0 7
room add 300 300 500 default x++
`)
    const [portal] = level.portals

    // the shared face is at x = 500: the opening is the smaller room, 300 high and 500 long
    t.assert.strictEqual(level.portals.length, 1)
    t.assert.deepStrictEqual(
      portal?.polygon.vertices.map((vertex) => {
        return vertex.position
      }),
      [
        { x: 500, y: 0, z: -243 },
        { x: 500, y: 0, z: 257 },
        { x: 500, y: -300, z: -243 },
        { x: 500, y: -300, z: 257 },
      ],
    )
    t.assert.deepStrictEqual(
      [portal?.room1, portal?.room2].toSorted((one, other) => {
        return (one ?? 0) - (other ?? 0)
      }),
      [1, 2],
    )
  })

  void it('gives a flat meeting three metres', (t: TestContext) => {
    const level = levelOf(`define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 500 500 500 plane
room add 500 500 500 plane x++
`)
    const [portal] = level.portals

    // no wall on either side: the portal is three metres from the floor, not the height of the box
    t.assert.strictEqual(level.portals.length, 1)
    t.assert.deepStrictEqual(
      portal?.polygon.vertices.map((vertex) => {
        return vertex.position
      }),
      [
        { x: 250, y: 0, z: -250 },
        { x: 250, y: 0, z: 250 },
        { x: 250, y: -300, z: -250 },
        { x: 250, y: -300, z: 250 },
      ],
    )
  })

  void it('puts the portal of rooms that share a volume in the middle of the overlap', (t: TestContext) => {
    const level = levelOf(`room add 500 400 700 default

cursor move -50 0 0
room add 300 300 500 default x++
`)
    const [portal] = level.portals

    // the two boxes are one space: the portal is at the middle of the overlap of the thinnest axis (x, 200..250), and
    // the quad is the cross-section of the overlap there
    t.assert.strictEqual(level.portals.length, 1)
    t.assert.deepStrictEqual(
      portal?.polygon.vertices.map((vertex) => {
        return vertex.position
      }),
      [
        { x: 225, y: 0, z: -250 },
        { x: 225, y: 0, z: 250 },
        { x: 225, y: -300, z: -250 },
        { x: 225, y: -300, z: 250 },
      ],
    )
    t.assert.deepStrictEqual(
      [portal?.room1, portal?.room2].toSorted((one, other) => {
        return (one ?? 0) - (other ?? 0)
      }),
      [1, 2],
    )
  })
})

void describe('the grid of the union', () => {
  void it('keeps the grid of the rooms: no diamond quad of two tiles', (t: TestContext) => {
    const level = levelOf(`pragma tile-size 50

room add 500 400 700 default
with light 70%

cursor move -50 0 0

room add 300 300 500 default x++
with light
`)
    const diamonds = level.polygons.filter((polygon) => {
      return isQuad(polygon) && !isAxisAligned(polygon)
    })

    t.assert.strictEqual(diamonds.length, 0)
  })
})

void describe('the room remove', () => {
  /**
   * The source of a large room with a column cut out of it, and a light in the cut.
   */
  const REMOVE_SOURCE = `pragma tile-size 50

define column {
  wall custom column.jpg
}

room add 700 300 700 default
with light
cursor move 100 0 0
room remove 100 300 100 column y-
with light
`

  void it('cuts the box out of the room, and keeps the four side walls of the cut', (t: TestContext) => {
    const level = levelOf(REMOVE_SOURCE)
    const columnId = containerIdOf(level, 'column.jpg')
    let columnArea = 0
    let floorArea = 0
    let ceilingArea = 0

    for (const polygon of level.polygons) {
      if (polygon.textureContainerId === columnId) {
        columnArea = columnArea + polygon.area
      }

      if (polygon.norm.y === -1) {
        floorArea = floorArea + polygon.area
      }

      if (polygon.norm.y === 1) {
        ceilingArea = ceilingArea + polygon.area
      }
    }

    // the four walls of the cut are 100 wide and 300 high, and its top and bottom are not faces of the level
    t.assert.strictEqual(Math.round(columnArea), 120_000)
    // the floor and the ceiling of the room lose the footprint of the cut: 700 * 700 - 100 * 100
    t.assert.strictEqual(Math.round(floorArea), 480_000)
    t.assert.strictEqual(Math.round(ceilingArea), 480_000)
  })

  void it('keeps the top of a cut that stops inside the room', (t: TestContext) => {
    const level = levelOf(`room add 1000 400 700 default
with light 70%

cursor move 350 0 -200

room remove 100 100 100 default
with light
`)
    const tops = level.polygons.filter((polygon) => {
      return (
        polygon.norm.y !== 0 &&
        polygon.vertices.every((vertex) => {
          return Math.abs(vertex.y + 100) < 1e-3
        })
      )
    })

    // the cut is a hundred high in a room of four hundred: its top is a face of the room; the bottom is the floor,
    // and a top or a bottom at the floor or the ceiling is not a face of the cut (2026-12-08, the owner)
    t.assert.ok(tops.length > 0)
  })

  void it('gives the faces of the cut the room they cut', (t: TestContext) => {
    const level = levelOf(REMOVE_SOURCE)
    const rooms = new Set(
      level.polygons.map((polygon) => {
        return polygon.room
      }),
    )

    t.assert.deepStrictEqual([...rooms], [1])
  })

  void it('puts the light after the cut into the cut', (t: TestContext) => {
    const level = levelOf(REMOVE_SOURCE)
    const xs = level.lights.map((light) => {
      return light.position.x
    })

    // the first light hangs in the room, the second one in the cut, a hundred units to the east
    t.assert.deepStrictEqual(xs, [0, 100])
  })

  void it('refuses to cut a room that is not a closed volume', (t: TestContext) => {
    const source = `define plane {
  ceiling off
  wall off
  floor custom a.jpg
}

room add 700 300 700 plane
room remove 100 300 100 default y-
`

    t.assert.throws(() => {
      levelOf(source)
    }, /room remove at line 8 can not cut the room/u)
  })

  void it('cuts every room the box of the cut passes through, so the island spans them', (t: TestContext) => {
    const level = levelOf(`define door {
  floor custom door.jpg
  ceiling custom door.jpg
  wall custom door.jpg
}

room add 1000 400 700 default
with light 70%

cursor move 0 -10 0
room add 30 280 470 default x++
cursor save k

cursor move 0 10 0
room add 290 300 500 default x++
with light

cursor restore k
cursor move 0 -100 0
room remove 100 100 100 door
`)
    const doorId = containerIdOf(level, 'door.jpg')
    const door = level.polygons.filter((polygon) => {
      return polygon.textureContainerId === doorId
    })
    const xs = door.flatMap((polygon) => {
      return polygon.vertices.map((vertex) => {
        return vertex.x
      })
    })

    // the cut is placed against the narrow room of thirty, and it goes through the red and the blue one on its sides:
    // the island is a hundred long, and each of the three rooms has a piece of it (2026-12-08, the owner)
    t.assert.strictEqual(Math.round(Math.min(...xs)), 465)
    t.assert.strictEqual(Math.round(Math.max(...xs)), 565)
    t.assert.deepStrictEqual(
      [
        ...new Set(
          door.map((polygon) => {
            return polygon.room
          }),
        ),
      ].toSorted((one, other) => {
        return one - other
      }),
      [1, 2, 3],
    )
    // the cut stops inside the rooms, so its top and its bottom are faces of the level: the six sides of the island
    t.assert.strictEqual(
      Math.round(
        door.reduce((sum, polygon) => {
          return sum + polygon.area
        }, 0),
      ),
      60_000,
    )
    // the island keeps no face of its own on the planes the rooms meet on: the three rooms are one solid, and the cut
    // is one plug in it, not a separate one per room
    t.assert.strictEqual(
      door.filter((polygon) => {
        const xs = new Set(
          polygon.vertices.map((vertex) => {
            return Math.round(vertex.x * 1000)
          }),
        )

        return xs.size === 1 && (xs.has(500_000) || xs.has(530_000))
      }).length,
      0,
    )
  })

  void it('cuts a door through the wall of two rooms that touch', (t: TestContext) => {
    const level = levelOf(`define door {
  floor custom door.jpg
  ceiling custom door.jpg
  wall custom door.jpg
}

room add 700 400 700 default

room add 700 400 700 default x++
cursor move -350 0 0
room remove 200 400 200 door y-
`)
    const doorId = containerIdOf(level, 'door.jpg')
    const door = level.polygons.filter((polygon) => {
      return polygon.textureContainerId === doorId
    })

    // the cut reaches the floor and the ceiling of the two rooms: its top and bottom are not faces of the level, and the
    // four walls of the box are (the wall they share is open in the two rooms)
    t.assert.strictEqual(
      Math.round(
        door.reduce((sum, polygon) => {
          return sum + polygon.area
        }, 0),
      ),
      320_000,
    )
    t.assert.deepStrictEqual(
      [
        ...new Set(
          door.map((polygon) => {
            return polygon.room
          }),
        ),
      ].toSorted((one, other) => {
        return one - other
      }),
      [1, 2],
    )
  })

  void it('leaves a room that is a plane alone when the cut passes through it', (t: TestContext) => {
    const level = levelOf(`define plane {
  ceiling off
  wall off
  floor custom a.jpg
}

define door {
  floor custom door.jpg
  ceiling custom door.jpg
  wall custom door.jpg
}

room add 700 400 700 plane
room add 700 400 700 default x++
cursor move -350 0 0
room remove 200 400 200 door y-
`)
    const doorId = containerIdOf(level, 'door.jpg')
    const door = level.polygons.filter((polygon) => {
      return polygon.textureContainerId === doorId
    })

    // an open room can not be a solid of the CSG: the cut leaves it as it is and cuts the room the source names, so the
    // island of the box is the half that stands in the second room
    t.assert.ok(
      level.polygons.some((polygon) => {
        return polygon.room === 1
      }),
    )
    t.assert.ok(door.length > 0)
    t.assert.ok(
      door.every((polygon) => {
        return polygon.room === 2
      }),
    )
  })
})

void describe('the union of the rooms with an open room among them', () => {
  void it('joins the closed rooms of the group, and keeps the open one as it is', (t: TestContext) => {
    // the open plane of a source of the old generator touches the second room: it can not be a solid of the CSG, and it
    // must not take the union away from the rooms that can (2026-12-08, the owner: the walls of a large source stayed)
    const level = levelOf(`define plane {
  ceiling off
  wall off
  floor custom a.jpg
}

room add 1000 400 700 default

cursor save main-hall
cursor restore main-hall
cursor move 0 0 7
room add 300 300 500 default x++
room add 300 400 300 plane x++ y-
`)
    const sharedWall = level.polygons.filter((polygon) => {
      const xs = polygon.vertices.map((vertex) => {
        return vertex.x
      })
      const ys = polygon.vertices.map((vertex) => {
        return vertex.y
      })
      const zs = polygon.vertices.map((vertex) => {
        return vertex.z
      })

      return (
        xs.every((x) => {
          return Math.abs(x - 500) < 1e-3
        }) &&
        ys.every((y) => {
          return y >= -300 - 1e-3 && y <= 1e-3
        }) &&
        zs.every((z) => {
          return z >= -243 - 1e-3 && z <= 257 + 1e-3
        })
      )
    })

    // the shared wall of the two rooms is out, the way it is without the plane: the plane did not stop the CSG
    t.assert.strictEqual(sharedWall.length, 0)
    // the plane keeps its floor
    t.assert.ok(
      level.polygons.some((polygon) => {
        return polygon.room === 3
      }),
    )
  })
})

void describe('the groups of the union of a build after an edit', () => {
  /**
   * Two pairs of rooms, the pairs far from each other: two groups of the union.
   *
   * @remarks
   * The last room is 350 wide, so an edit of it is a room of its own in the source: the edit that a partial build keeps the
   * groups before it for is the one at the end of the source (a size the author changes, a room the author adds), and the
   * cursor of the format carries an edit to every room after it.
   */
  const TWO_GROUPS = `room add 500 400 500 default
cursor move 0 0 7
room add 300 300 300 default x++
cursor move 0 0 2000
room add 500 400 500 default
cursor move 0 0 7
room add 350 300 300 default x++
`

  /**
   * Builds a source with the groups of a build before it.
   *
   * @param source The source to build.
   * @param previous The level the build before it made.
   * @param tileSize The side of a square of a face.
   *
   * @returns The level.
   */
  function continuedOf(source: string, previous: RoomsLevel, tileSize = 100): RoomsLevel {
    return buildRoomsLevel(parseRooms(source).document, {
      origin: { x: 0, y: 0, z: 0 },
      tileSize,
      planes: previous.planes,
    })
  }

  void it('keeps the faces of the group the edit does not reach, and builds the same level', (t: TestContext) => {
    const first = levelOf(TWO_GROUPS)
    const edited = TWO_GROUPS.replace('room add 350 300 300 default x++', 'room add 450 300 300 default x++')
    const continued = continuedOf(edited, first)
    const full = levelOf(edited)

    // the edit is the last room: the pair before it keeps the faces of the build before it, and the level is the one a
    // build from nothing makes
    t.assert.deepStrictEqual(continued.polygons, full.polygons)
    t.assert.deepStrictEqual(continued.elements, full.elements)
    const kept = continued.planes.values().some((plane) => {
      return first.planes.values().toArray().includes(plane)
    })

    t.assert.strictEqual(kept, true)
  })

  void it('builds a source again at another tile size, whatever the groups of the build before', (t: TestContext) => {
    const first = levelOf(TWO_GROUPS)
    const finer = continuedOf(TWO_GROUPS, first, 50)

    // the faces of a room are cut by the tile size: the key of the room carries it, so none of the old groups is kept
    t.assert.deepStrictEqual(finer.polygons, levelOf(TWO_GROUPS, { tileSize: 50 }).polygons)
  })

  void it('keeps the faces of a group the cut does not reach, and builds the same level', (t: TestContext) => {
    const source = `define door {
  floor custom door.jpg
  ceiling custom door.jpg
  wall custom door.jpg
}

room add 700 400 700 default
cursor move 0 100 0
room remove 100 200 100 door
cursor move 0 0 2000
room add 500 400 500 default
cursor move 0 0 7
room add 300 300 300 default x++
`
    const first = levelOf(source)
    const edited = source.replace('room add 300 300 300 default x++', 'room add 400 300 300 default x++')
    const continued = continuedOf(edited, first)

    // the key of a room of the cut carries the cut: the group of the cut is not the one the edit changes, so it keeps
    // the faces of the build before it, and the level is the one a build from nothing makes
    t.assert.deepStrictEqual(continued.polygons, levelOf(edited).polygons)
    t.assert.strictEqual(
      continued.planes.values().some((plane) => {
        return first.planes.values().toArray().includes(plane)
      }),
      true,
    )
  })

  void it('builds the group of a cut again when the cut itself changes', (t: TestContext) => {
    const source = `define door {
  floor custom door.jpg
  ceiling custom door.jpg
  wall custom door.jpg
}

room add 700 400 700 default
cursor move 0 100 0
room remove 100 200 100 door
cursor move 0 0 2000
room add 500 400 500 default
cursor move 0 0 7
room add 300 300 300 default x++
`
    const first = levelOf(source)
    const edited = source.replace('room remove 100 200 100 door', 'room remove 150 200 100 door')
    const continued = continuedOf(edited, first)

    t.assert.deepStrictEqual(continued.polygons, levelOf(edited).polygons)
  })
})

void describe('the textures the source takes from the game', () => {
  void it('names the arx textures of the definitions, and leaves the custom ones out', (t: TestContext) => {
    const level = levelOf(`define room {
  floor arx aliciaroom_mur02.jpg
  wall custom backrooms-[stone]-wall.jpg
  ceiling arx [stone]-office-ceiling-tile.jpg
}

room add 500 400 500 room
`)

    // the export leaves these to the data directory of the game, whatever the editor could read of it
    t.assert.deepStrictEqual([...level.arxTextures].toSorted(), [
      '[stone]-office-ceiling-tile.jpg',
      'aliciaroom_mur02.jpg',
    ])
  })
})

void describe('the union of rooms the CSG drew again', () => {
  /**
   * The source of three rooms: two that meet over a whole face, and a third that only overlaps a part of the first.
   *
   * @remarks
   * The third room takes the first one into the CSG, which draws its faces again: the shared wall of the first two used
   * to have two tilings, and the naive union found no twins (2026-12-09, the owner: the pantry of the lalees at the
   * default tile size of the source).
   */
  const CSG_SOURCE = `room add 600 350 350 default
cursor move 0 0 200
room add 600 350 50 default
cursor move -325 0 0
room add 50 250 200 default
`

  void it('takes the shared wall out, whatever the pieces the two sides are made of', (t: TestContext) => {
    const level = levelOf(CSG_SOURCE)

    // the rooms 1 and 2 meet on the plane of z = 175, and the wall there is the hole the two make
    const onShared = level.polygons.filter((polygon) => {
      return polygon.vertices.every((vertex) => {
        return Math.abs(vertex.z - 175) < 1e-3
      })
    })

    t.assert.strictEqual(onShared.length, 0)
    // the three rooms meet: the two over a whole face, and the third one over a part of the west wall of the first
    t.assert.strictEqual(level.portals.length, 3)
  })
})

void describe('the union of many rooms', () => {
  void it('joins a row of rooms in pairs, and keeps the volume of the whole row', (t: TestContext) => {
    // six rooms in a row, each one a little off the one before it: every pair meets over a part of a wall, so the whole
    // row is one group of the CSG, and the union joins it in rounds of pairs (2026-12-08)
    const level = levelOf(`room add 300 300 500 default
cursor move 0 0 7
room add 300 300 500 default x++
cursor move 0 0 7
room add 300 300 500 default x++
cursor move 0 0 7
room add 300 300 500 default x++
cursor move 0 0 7
room add 300 300 500 default x++
cursor move 0 0 7
room add 300 300 500 default x++
`)

    // the rooms only touch, so the volume is the sum of the six
    t.assert.strictEqual(Math.round(signedVolumeOf(level.polygons)), -6 * (300 * 300 * 500))
    // a wall of a room of the row goes where its two neighbours meet it
    t.assert.strictEqual(level.portals.length, 5)
    t.assert.ok(level.polygons.length > 0)
  })
})

void describe('the open room as a closed brush of the CSG', () => {
  /**
   * The source of two rooms that only touch over a part of a wall, and an open room on the far side of the second one.
   *
   * @remarks
   * The open room has no ceiling: it could not be a solid of the CSG, so the naive union had to cut its walls, and the
   * naive union only takes out the faces that are exactly the same rectangle (2026-12-08, the owner: the windows of the
   * lalees source came back as walls at the default tile size, where the two faces are split differently).
   */
  const OPEN_SOURCE = `define open {
  ceiling off
  wall custom b.jpg
  floor custom c.jpg
}

room add 1000 400 700 default
cursor move 0 0 7
room add 300 300 500 default x++
cursor move 0 0 7
room add 300 300 500 open x++
`

  /**
   * Counts the faces of the level that lie on the plane of `x` where the two small rooms meet.
   *
   * @param level The level whose faces are read.
   * @param x The plane of the meeting, in the units of the game.
   *
   * @returns The faces on it, within the height and the depth of the two small rooms.
   */
  function facesOnPlaneOf(level: RoomsLevel, x: number): ArxPolygon[] {
    return level.polygons.filter((polygon) => {
      const xs = polygon.vertices.map((vertex) => {
        return vertex.x
      })
      const ys = polygon.vertices.map((vertex) => {
        return vertex.y
      })
      const zs = polygon.vertices.map((vertex) => {
        return vertex.z
      })

      return (
        xs.every((value) => {
          return Math.abs(value - x) < 1e-3
        }) &&
        ys.every((y) => {
          return y >= -300 - 1e-3 && y <= 1e-3
        }) &&
        zs.every((z) => {
          return z >= -236 - 1e-3 && z <= 257 + 1e-3
        })
      )
    })
  }

  void it('cuts the wall of an open room that only touches a part of a wall', (t: TestContext) => {
    const level = levelOf(OPEN_SOURCE)

    // the small room's east wall and the open room's west wall are out: the fill of the missing ceiling made the open
    // room a solid of the CSG
    t.assert.strictEqual(facesOnPlaneOf(level, 800).length, 0)
    // the open room keeps its floor and its walls
    t.assert.ok(
      level.polygons.some((polygon) => {
        return polygon.room === 3 && polygon.norm.y !== 0
      }),
    )
  })

  void it('cuts the same wall at the finer tile size of a source', (t: TestContext) => {
    const level = levelOf(OPEN_SOURCE, { tileSize: 50 })

    t.assert.strictEqual(facesOnPlaneOf(level, 800).length, 0)
  })
})

void describe('the elements of the lines', () => {
  void it('reads the box of every line of the source that made one', (t: TestContext) => {
    const level = levelOf(`define door {
  floor custom door.jpg
  ceiling custom door.jpg
  wall custom door.jpg
}

room add 1000 400 700 default
with light 70%

cursor move 0 -100 0
room remove 100 100 100 door
`)

    // the source has three lines that made a level element: the box of the room, the light of the room, and the box of
    // the cut (TODO 426)
    t.assert.deepStrictEqual(
      level.elements.map((element) => {
        return { line: element.line, type: element.type }
      }),
      [
        { line: 7, type: 'room' },
        { line: 8, type: 'light' },
        { line: 11, type: 'cut' },
      ],
    )

    const [room] = level.elements

    t.assert.strictEqual(room?.type, 'room')

    if (room?.type !== 'room') {
      return
    }

    // the box of the room is whole in the mark: the faces the cut took out of the level are in it, so the area of the
    // six sides is the one of the source and not the one of the level
    const front = 1000 * 400
    const top = 1000 * 700
    const side = 400 * 700

    t.assert.strictEqual(
      Math.round(
        room.polygons.reduce((sum, polygon) => {
          return sum + polygon.area
        }, 0),
      ),
      2 * (front + top + side),
    )
    t.assert.ok(
      room.polygons.every((polygon) => {
        return polygon.room === room.room
      }),
    )
  })
})

void describe('the palette of the union', () => {
  void it('gives a triangle three colors, and leaves its fourth corner on the first one', (t: TestContext) => {
    // the cut is off the tile grid: its boundary leaves triangles in the wall (the union of the two rooms is a grid,
    // and the axis-aligned merge makes every face of it a quad)
    const level = levelOf(`pragma tile-size 50

define column {
  wall custom a.jpg
}

room add 500 400 700 default
cursor move 25 0 0
room remove 100 300 100 column y-
`)
    const used: number[] = []
    const fourthCorners: Array<{ readonly first: number | undefined; readonly fourth: number | undefined }> = []

    for (const polygon of level.polygons) {
      let count = 3

      if (isQuad(polygon)) {
        count = 4
      }

      for (let at = 0; at < count; at = at + 1) {
        used.push(polygon.vertices[at].llfColorIdx ?? -1)
      }

      if (!isQuad(polygon)) {
        fourthCorners.push({ first: polygon.vertices[0].llfColorIdx, fourth: polygon.vertices[3].llfColorIdx })
      }
    }

    // the palette of the level is the corners it bakes: a hole (an index the bake does not write) would leave an
    // undefined entry, and the paint of the realistic profile crashed on it (2026-12-07)
    t.assert.deepStrictEqual(
      used,
      Array.from({ length: used.length }, (_value, index) => {
        return index
      }),
    )

    t.assert.deepStrictEqual(
      fourthCorners.map((corner) => {
        return corner.fourth
      }),
      fourthCorners.map((corner) => {
        return corner.first
      }),
    )
  })
})

void describe('the palette index of the corners', () => {
  void it('numbers every corner of the level in the order of the walk', (t: TestContext) => {
    const level = levelOf(FLAT_SOURCE)
    const indices = level.polygons.flatMap((polygon) => {
      return polygon.vertices.map((vertex) => {
        return vertex.llfColorIdx
      })
    })

    t.assert.deepStrictEqual(indices.slice(0, 8), [0, 1, 2, 3, 4, 5, 6, 7])
    t.assert.strictEqual(new Set(indices).size, indices.length)
    t.assert.strictEqual(indices.at(-1), indices.length - 1)
  })
})

void describe('buildRoomsLevel', () => {
  void it('builds the squares of the floor of a plane', (t: TestContext) => {
    const level = levelOf(FLAT_SOURCE)

    t.assert.strictEqual(level.polygons.length, 11 * 11)
    t.assert.deepStrictEqual(level.textureContainers, [{ id: 1, filename: 'jorge-[stone].jpg' }])
    t.assert.strictEqual(level.lights.length, 1)
  })

  void it('places the polygons around the origin of the level', (t: TestContext) => {
    const level = levelOf(FLAT_SOURCE, { origin: { x: 6000, y: 0, z: 6000 } })
    const xs = level.polygons.flatMap((polygon) => {
      return polygon.vertices.map((vertex) => {
        return vertex.x
      })
    })
    const zs = level.polygons.flatMap((polygon) => {
      return polygon.vertices.map((vertex) => {
        return vertex.z
      })
    })

    t.assert.deepStrictEqual([Math.min(...xs), Math.max(...xs)], [5450, 6550])
    t.assert.deepStrictEqual([Math.min(...zs), Math.max(...zs)], [5450, 6550])
  })

  void it('writes the first square of the plane the way the blank level has it', (t: TestContext) => {
    const level = levelOf(FLAT_SOURCE)
    const polygon = level.polygons[0]

    t.assert.deepStrictEqual(cornersOf(polygon), [
      [-550, 0, -550],
      [-450, 0, -550],
      [-550, 0, -450],
      [-450, 0, -450],
    ])
    t.assert.deepStrictEqual(polygon?.norm, { x: 0, y: -1, z: 0 })
    t.assert.deepStrictEqual(polygon?.norm2, { x: 0, y: -1, z: 0 })
    t.assert.deepStrictEqual(polygon?.normals, [
      { x: 0, y: -1, z: 0 },
      { x: 0, y: -1, z: 0 },
      { x: 0, y: -1, z: 0 },
      { x: 0, y: -1, z: 0 },
    ])
    t.assert.strictEqual(polygon?.area, 10_000)
    // a quad, and a tiled one: the two flags of the old generator
    t.assert.strictEqual(polygon?.flags, 64 | 128)
    t.assert.strictEqual(polygon?.room, 1)
    t.assert.strictEqual(polygon?.textureContainerId, 1)
    // the texture repeats every hundred units: a square of a hundred is one of it
    t.assert.deepStrictEqual(
      polygon?.vertices.map((vertex) => {
        return [vertex.u, vertex.v]
      }),
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
    )
  })

  void it('hangs the light of a room over the middle of it', (t: TestContext) => {
    const level = levelOf(FLAT_SOURCE)
    const light = level.lights[0]

    t.assert.deepStrictEqual(light?.position, { x: 0, y: -250, z: 0 })
    t.assert.deepStrictEqual(light?.color, { r: 255, g: 230, b: 190, a: 255 })
    t.assert.strictEqual(light?.fallStart, 100)
    t.assert.strictEqual(light?.fallEnd, 1100)
    t.assert.strictEqual(light?.intensity, 1)
  })

  void it('keeps the place of a light relative to the scene position', (t: TestContext) => {
    const level = levelOf(FLAT_SOURCE, { origin: { x: 6000, y: 0, z: 6000 } })

    t.assert.deepStrictEqual(level.lights[0]?.position, { x: 0, y: -250, z: 0 })
  })

  void it('turns every face of a closed room toward the inside', (t: TestContext) => {
    const level = levelOf(`define room {
  floor custom floor.jpg
  ceiling custom ceiling.jpg
  wall custom wall.jpg
}

room add 1000 600 800 room
`)
    const normals = new Set<string>()
    const mismatches: string[] = []

    for (const polygon of level.polygons) {
      const winding = windingNormalOf(polygon)
      const { norm } = polygon
      const distance = Math.max(
        Math.abs(winding.x - norm.x),
        Math.abs(winding.y - norm.y),
        Math.abs(winding.z - norm.z),
      )

      if (distance > 1e-9) {
        mismatches.push(`${winding.x}/${winding.y}/${winding.z} against ${norm.x}/${norm.y}/${norm.z}`)
      }

      normals.add(`${norm.x}/${norm.y}/${norm.z}`)
    }

    t.assert.deepStrictEqual(mismatches, [])
    // the floor looks up, the ceiling down, and the four walls inward: the six normals of a room
    t.assert.strictEqual(normals.size, 6)
    // the floor and the ceiling of ten by eight squares, the north and the south of ten by six, the east and the west
    // of eight by six
    t.assert.strictEqual(level.polygons.length, 80 + 60 + 60 + 48 + 48 + 80)
  })

  void it('restarts the uv of every square when the level asks for it', (t: TestContext) => {
    const level = levelOf(
      `define plane {
  ceiling off
  wall off
  floor custom jorge-[stone].jpg
}

room add 1100 500 1100 plane
`,
      { tiledUvs: 'per-square' },
    )
    const us = level.polygons.map((polygon) => {
      return polygon.vertices[0]?.u
    })

    // every square starts the texture again, so the first corner of each of them is the corner of the texture
    t.assert.ok(
      us.every((u) => {
        return u === 0
      }),
    )
    // and the far corner of a square is the far corner of the texture
    t.assert.deepStrictEqual(
      level.polygons[0]?.vertices.map((vertex) => {
        return [vertex.u, vertex.v]
      }),
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
    )
  })

  void it('cuts a face by the side of its squares', (t: TestContext) => {
    const level = levelOf(FLAT_SOURCE, { tileSize: 50 })

    // the same plane, in squares of fifty: the grain of the texture does not follow the cut
    t.assert.strictEqual(level.polygons.length, 22 * 22)
    t.assert.strictEqual(level.polygons[0]?.vertices[0]?.u, 0)
    // a square of fifty is half of the hundred a repeat of the texture covers
    t.assert.strictEqual(level.polygons[0]?.vertices[1]?.u, 0.5)
  })

  void it('stretches a texture to its face when the source asks for it', (t: TestContext) => {
    const level = levelOf(`define room {
  ceiling off
  wall off
  floor custom floor.jpg stretch
}

room add 1000 500 1000 room
`)
    const polygon = level.polygons[0]

    t.assert.strictEqual(polygon?.flags, 64)
    // the face is a thousand wide and cut into squares of a hundred: the first square is the first tenth of the texture
    t.assert.deepStrictEqual(
      polygon?.vertices.map((vertex) => {
        return [vertex.u, vertex.v]
      }),
      [
        [0, 0],
        [0.1, 0],
        [0, 0.1],
        [0.1, 0.1],
      ],
    )
    // and the last corner of the face is the far corner of the texture: the stretch covers the whole of it
    t.assert.strictEqual(
      Math.max(
        ...level.polygons.flatMap((face) => {
          return face.vertices.map((vertex) => {
            return vertex.u
          })
        }),
      ),
      1,
    )
  })

  void it('puts the floor of the next room beside the one before it', (t: TestContext) => {
    const level = levelOf(`define room {
  ceiling off
  wall off
  floor custom floor.jpg
}

room add 100 100 100 room
room add 100 100 100 room x++ y-
`)

    // two rooms of a hundred, the second one beside the first: the two stand from -50 to 150
    const xs = level.polygons.flatMap((polygon) => {
      return polygon.vertices.map((vertex) => {
        return vertex.x
      })
    })

    t.assert.deepStrictEqual([Math.min(...xs), Math.max(...xs)], [-50, 150])
    t.assert.strictEqual(level.polygons.length, 2)
  })

  void it('hangs the light in the room it follows', (t: TestContext) => {
    const level = levelOf(`define room {
  ceiling off
  wall off
  floor custom floor.jpg
}

room add 100 100 100 room
with light

room add 100 100 100 room x++ y-
with light
`)
    const [first, second] = level.lights

    t.assert.deepStrictEqual(first?.position, { x: 0, y: -50, z: 0 })
    t.assert.deepStrictEqual(second?.position, { x: 100, y: -50, z: 0 })
    t.assert.strictEqual(first?.fallEnd, 100)
  })

  void it('numbers the textures of a level from one, in the order they are used', (t: TestContext) => {
    const level = levelOf(`define room {
  floor custom floor.jpg
  wall custom wall.jpg
  ceiling custom wall.jpg
}

room add 100 100 100 room
`)

    t.assert.deepStrictEqual(level.textureContainers, [
      { id: 1, filename: 'floor.jpg' },
      { id: 2, filename: 'wall.jpg' },
    ])
    const floor = level.polygons.find((polygon) => {
      return polygon.norm.y === -1
    })

    t.assert.strictEqual(floor?.textureContainerId, 1)
  })

  void it('builds a room of walls without a floor', (t: TestContext) => {
    const level = levelOf(`define room {
  ceiling off
  floor off
  wall custom wall.jpg
}

room add 100 100 100 room
`)

    t.assert.strictEqual(level.polygons.length, 4)
    t.assert.strictEqual(level.lights.length, 0)
  })

  void it('leaves a room of an unknown definition out of a document it is handed', (t: TestContext) => {
    const { document } = parseRooms(FLAT_SOURCE)
    const broken: RoomsDocument = {
      definitions: document.definitions,
      operations: [
        ...document.operations,
        { type: 'room', size: { x: 100, y: 100, z: 100 }, definition: 'nowhere', alignments: [], line: 9 },
      ],
    }
    const level = buildRoomsLevel(broken, { origin: { x: 0, y: 0, z: 0 }, tileSize: 100 })

    t.assert.strictEqual(level.polygons.length, 121)
  })
})

void describe('the cursor, the default definition and the offsets', () => {
  /**
   * Reads the middle of every room, along z, from the extent of its faces.
   *
   * @remarks
   * The middle of a room is read from the whole extent of its faces rather than from one floor polygon: the union of two
   * rooms that overlap splits the floor into pieces, and the last piece of a room is not the middle of the room.
   *
   * @param level The level to read.
   *
   * @returns The middle of every room, by the number of the room.
   */
  function floorZOf(level: RoomsLevel): Map<number, number> {
    const lows = new Map<number, number>()
    const highs = new Map<number, number>()

    for (const polygon of level.polygons) {
      const zs = polygon.vertices.map((vertex) => {
        return vertex.z
      })
      const low = Math.min(...zs)
      const high = Math.max(...zs)

      lows.set(polygon.room, Math.min(lows.get(polygon.room) ?? low, low))
      highs.set(polygon.room, Math.max(highs.get(polygon.room) ?? high, high))
    }

    const middle = new Map<number, number>()

    for (const [room, low] of lows) {
      middle.set(room, (low + (highs.get(room) ?? low)) / 2)
    }

    return middle
  }

  void it('builds a room of the default definition with the missing texture', (t: TestContext) => {
    const level = levelOf('room add 100 100 100 default\n')

    t.assert.deepStrictEqual(
      level.textureContainers.map((container) => {
        return container.filename
      }),
      ['jorge-[stone].jpg'],
    )
    t.assert.ok(level.polygons.length > 0)
  })

  void it('puts the room of a restore back where the saved room was', (t: TestContext) => {
    const level = levelOf(`define room {
  floor custom a.jpg
}

room add 100 100 100 room
cursor save a
room add 100 100 100 room y- z--
cursor restore a
room add 100 100 100 room y- z++
`)
    const middle = floorZOf(level)

    t.assert.strictEqual(middle.get(1), 0)
    t.assert.strictEqual(middle.get(2), -100)
    t.assert.strictEqual(middle.get(3), 100)
  })

  void it('steps the cursor with the offsets, and the phantom takes no room number', (t: TestContext) => {
    const level = levelOf(`define room {
  floor custom a.jpg
}

room add 40 100 40 room
cursor move 0 0 50
room add 40 100 40 room
`)
    const middle = floorZOf(level)
    const rooms = [
      ...new Set(
        level.polygons.map((polygon) => {
          return polygon.room
        }),
      ),
    ]

    t.assert.deepStrictEqual(rooms, [1, 2])
    t.assert.strictEqual(middle.get(1), 0)
    t.assert.strictEqual(middle.get(2), 50)
  })
})

void describe('the pragma of the tile size', () => {
  void it('uses the tile size of the source over the one of the options', (t: TestContext) => {
    const level = levelOf(
      `pragma tile-size 100
define room {
  ceiling off
  wall off
  floor custom a.jpg
}

room add 300 300 300 room
`,
      { tileSize: 50 },
    )

    // the floor of three hundred units is three by three squares of a hundred, or six by six of fifty
    t.assert.strictEqual(level.polygons.length, 9)
  })
})

void describe('the model faces before the bake', () => {
  void it('keeps the six faces of an 800 cube as six model quads and bakes them into 384 tiles', (t: TestContext) => {
    const level = levelOf(`define room {
  floor custom floor.jpg
  wall custom wall.jpg
  ceiling custom ceiling.jpg
}

room add 800 800 800 room
`)

    t.assert.strictEqual(level.modelPolygons.length, 6)
    t.assert.strictEqual(level.polygons.length, 6 * 8 * 8)
    t.assert.ok(
      level.modelPolygons.every((polygon) => {
        return polygon.area === 800 * 800
      }),
    )
  })

  void it('keeps the flat plane as one model face and bakes its 121 tiles', (t: TestContext) => {
    const level = levelOf(FLAT_SOURCE)

    t.assert.strictEqual(level.modelPolygons.length, 1)
    t.assert.strictEqual(level.modelPolygons[0]?.area, 1100 * 1100)
    t.assert.strictEqual(level.polygons.length, 11 * 11)
  })
})
