import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  aslFoldBlocksOf,
  foldBlocksOf,
  roomsFoldBlocksOf,
  type FoldBlock,
} from '../../../../src/editor/modules/editorText/foldBlocks.ts'

/**
 * Reads the two braces of a block of a source.
 *
 * @param source The source the block comes from.
 * @param block The block to read.
 *
 * @returns The two braces, as the text has them.
 */
function bracesOf(source: string, block: FoldBlock): string {
  return `${source[block.openOffset] ?? ''}${source[block.closeOffset] ?? ''}`
}

void describe('foldBlocksOf', () => {
  void it('pairs an open brace with the close that follows it', () => {
    assert.deepEqual(
      foldBlocksOf(
        [
          { offset: 3, open: true },
          { offset: 9, open: false },
        ],
        12,
      ),
      [{ openOffset: 3, closeOffset: 9 }],
    )
  })

  void it('keeps a block inside another one a block of its own', () => {
    const blocks = foldBlocksOf(
      [
        { offset: 0, open: true },
        { offset: 5, open: true },
        { offset: 8, open: false },
        { offset: 12, open: false },
      ],
      14,
    )

    assert.deepEqual(blocks, [
      { openOffset: 0, closeOffset: 12 },
      { openOffset: 5, closeOffset: 8 },
    ])
  })

  void it('ends a block the text does not close at the end of the text', () => {
    assert.deepEqual(
      foldBlocksOf(
        [
          { offset: 2, open: true },
          { offset: 6, open: true },
        ],
        20,
      ),
      [
        { openOffset: 2, closeOffset: 20 },
        { openOffset: 6, closeOffset: 20 },
      ],
    )
  })

  void it('leaves a close brace without an open one out', () => {
    assert.deepEqual(
      foldBlocksOf(
        [
          { offset: 1, open: false },
          { offset: 4, open: true },
          { offset: 6, open: false },
          { offset: 8, open: false },
        ],
        10,
      ),
      [{ openOffset: 4, closeOffset: 6 }],
    )
  })
})

void describe('roomsFoldBlocksOf', () => {
  void it('reads the blocks of the define blocks of a source', () => {
    const source = `define room {
  floor custom room.jpg
}

define other {
  wall custom wall.jpg
}
`
    const blocks = roomsFoldBlocksOf(source)

    assert.equal(blocks.length, 2)
    assert.deepEqual(
      blocks.map((block) => {
        return bracesOf(source, block)
      }),
      ['{}', '{}'],
    )
  })

  void it('leaves the braces of a comment and of a quoted word out', () => {
    const source = `# define old {
define room {
  floor custom "window{y.jpg" # a comment }
  wall custom wall.jpg
}
`
    const blocks = roomsFoldBlocksOf(source)

    assert.equal(blocks.length, 1)
    assert.equal(bracesOf(source, blocks[0]), '{}')
    // the quoted word kept its brace, so the block holds the whole of it
    assert.match(source.slice(blocks[0]?.openOffset, blocks[0]?.closeOffset), /window\{y\.jpg/u)
  })

  void it('reads no block of a source without a brace', () => {
    assert.deepEqual(roomsFoldBlocksOf('room add 100 100 100 default\n'), [])
  })
})

void describe('aslFoldBlocksOf', () => {
  void it('reads the blocks of the event sections of a script', () => {
    const source = `ON INIT
{
  setvar $a 1
}

ON USE
{
  kill
}
`
    const blocks = aslFoldBlocksOf(source)

    assert.equal(blocks.length, 2)
    assert.deepEqual(
      blocks.map((block) => {
        return bracesOf(source, block)
      }),
      ['{}', '{}'],
    )
  })

  void it('leaves the braces of a comment and of a string out', () => {
    const source = `ON INIT
{
  // a comment }
  say "a { brace"
}
`
    const blocks = aslFoldBlocksOf(source)

    assert.equal(blocks.length, 1)
    assert.equal(bracesOf(source, blocks[0]), '{}')
  })
})
