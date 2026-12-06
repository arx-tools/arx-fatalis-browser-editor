import { describe, it, type TestContext } from 'node:test'
import type { ArxPolygon, ArxVector3 } from 'arx-convert/types'
import { buildRoomsLevel, type RoomsLevel, type RoomsLevelOptions } from '../../../src/generator/roomsDsl/build.ts'
import { compileRooms } from '../../../src/generator/roomsDsl/compile.ts'
import type { RoomsDocument } from '../../../src/generator/roomsDsl/types.ts'
import { parseRooms } from '../../../src/generator/roomsDsl/parse.ts'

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
    t.assert.strictEqual(level.polygons[0]?.textureContainerId, 1)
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
   * Reads the middle of the floor of every room, along z.
   *
   * @param level The level to read.
   *
   * @returns The middle of the floor of every room, by the number of the room.
   */
  function floorZOf(level: RoomsLevel): Map<number, number> {
    const middle = new Map<number, number>()

    for (const polygon of level.polygons) {
      if (polygon.norm.y !== -1) {
        continue
      }

      const zs = polygon.vertices.map((vertex) => {
        return vertex.z
      })
      const low = Math.min(...zs)
      const high = Math.max(...zs)

      middle.set(polygon.room, (low + high) / 2)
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

room add 100 100 100 room
cursor move 0 0 50
room add 100 100 100 room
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
