import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { installDom } from '../../../support/dom.ts'
import {
  ASL_HIGHLIGHT_NAME_OF_KIND,
  clearAllPanelHighlightsOf,
  clearPanelHighlightsOf,
  highlightRangesOf,
  lineCountOf,
  offsetLinesOf,
  panelTextOf,
  setPanelHighlightsOf,
  textPointOf,
  tokenRangesOf,
  type HighlightRange,
  type ScriptHighlightAdapter,
} from '../../../../src/editor/modules/asl/scriptHighlights.ts'

installDom()

/**
 * The ranges the fake registry got, and the names it dropped.
 */
type RecordedHighlights = {
  readonly highlights: Map<string, readonly HighlightRange[]>
  readonly deleted: string[]
}

/**
 * Builds the adapter of the test: the highlight is the ranges themselves.
 *
 * @param recorded The registry the calls are recorded in.
 *
 * @returns The adapter of the test.
 */
function fakeAdapterOf(recorded: RecordedHighlights): ScriptHighlightAdapter {
  return {
    makeHighlight: (ranges: readonly HighlightRange[]): unknown => {
      return ranges
    },
    registry: {
      set: (name: string, highlight: unknown): void => {
        recorded.highlights.set(name, highlight as readonly HighlightRange[])
      },
      delete: (name: string): void => {
        recorded.deleted.push(name)
        recorded.highlights.delete(name)
      },
    },
  }
}

/**
 * Builds an empty record of the fake registry.
 *
 * @returns The record.
 */
function recordedOfTest(): RecordedHighlights {
  return { highlights: new Map(), deleted: [] }
}

/**
 * Builds a panel with a text.
 *
 * @param text The characters the panel holds, newlines included.
 *
 * @returns A div of the page with the text in it.
 */
function panelOfTest(text: string): HTMLElement {
  const element = document.createElement('div')

  element.textContent = text

  return element
}

/**
 * Reads the text a range covers, by the data of its nodes.
 *
 * @param range The range of a highlight, whose ends name the nodes of the panel.
 *
 * @returns The characters the range covers.
 */
function textOfRange(range: HighlightRange): string {
  const node = range.startNode as Text

  return node.data.slice(range.startOffset, range.endOffset)
}

void describe('offsetLinesOf', () => {
  void it('keeps the offset of every line', () => {
    assert.deepEqual(offsetLinesOf('a\nbb\nccc'), [
      { text: 'a', start: 0 },
      { text: 'bb', start: 2 },
      { text: 'ccc', start: 5 },
    ])
  })

  void it('does not open a line with the break at the end of the text', () => {
    // the scripts of the game end their last line with a break, and the gutter numbers the lines of the file
    assert.deepEqual(offsetLinesOf('a\nbb\n'), [
      { text: 'a', start: 0 },
      { text: 'bb', start: 2 },
    ])
    assert.deepEqual(offsetLinesOf('a\n\n'), [
      { text: 'a', start: 0 },
      { text: '', start: 2 },
    ])
  })

  void it('reads an empty text as no line', () => {
    assert.deepEqual(offsetLinesOf(''), [])
    assert.equal(lineCountOf(''), 0)
    assert.equal(lineCountOf('a'), 1)
    assert.equal(lineCountOf('a\nb'), 2)
    assert.equal(lineCountOf('a\nb\n'), 2)
  })
})

void describe('tokenRangesOf', () => {
  void it('reads the ranges of the tokens of every line', () => {
    const text = 'SET #x 1\nPLAYANIM "hi" // the walk'
    const ranges = tokenRangesOf(text)
    const command = ranges.get('asl-command') ?? []
    const variable = ranges.get('asl-variable') ?? []
    const number = ranges.get('asl-number') ?? []
    const string = ranges.get('asl-string') ?? []
    const comment = ranges.get('asl-comment') ?? []

    assert.deepEqual(
      command.map((range) => {
        return text.slice(range.start, range.end)
      }),
      ['SET', 'PLAYANIM'],
    )
    assert.deepEqual(
      variable.map((range) => {
        return text.slice(range.start, range.end)
      }),
      ['#x'],
    )
    assert.deepEqual(
      number.map((range) => {
        return text.slice(range.start, range.end)
      }),
      ['1'],
    )
    assert.deepEqual(
      string.map((range) => {
        return text.slice(range.start, range.end)
      }),
      ['"hi"'],
    )
    assert.deepEqual(
      comment.map((range) => {
        return text.slice(range.start, range.end)
      }),
      ['// the walk'],
    )
  })

  void it('leaves out the plain tokens and the kinds without a color', () => {
    const ranges = tokenRangesOf('SET x')

    const unnamed = ranges
      .keys()
      .filter((name) => {
        return !Object.values(ASL_HIGHLIGHT_NAME_OF_KIND).includes(name)
      })
      .toArray()

    assert.deepEqual(unnamed, [])
    // the word after the command is plain: it has no range
    assert.equal(ranges.size, 1)
  })

  void it('reads a text of one line and a text of no line', () => {
    assert.equal(tokenRangesOf('').size, 0)
    assert.equal(tokenRangesOf('SET').get('asl-command')?.length, 1)
  })
})

void describe('panelTextOf', () => {
  void it('reads the text of a single node', () => {
    const panel = panelTextOf(panelOfTest('a\nbb'))

    assert.equal(panel.text, 'a\nbb')
    assert.equal(panel.spans.length, 1)
    assert.equal(panel.spans[0]?.start, 0)
  })

  void it('reads the offsets of the nodes of a split text', () => {
    const element = document.createElement('div')

    element.append('one', 'two')

    const panel = panelTextOf(element)

    assert.equal(panel.text, 'onetwo')
    assert.deepEqual(
      panel.spans.map((span) => {
        return span.start
      }),
      [0, 3],
    )
  })

  void it('reads the breaks the browser makes of a line end', () => {
    // the editor keeps the breaks as newlines, but a paste or an older field may leave the shapes of the browser
    const withBreak = document.createElement('div')

    withBreak.append('a', document.createElement('br'), 'b')

    assert.equal(panelTextOf(withBreak).text, 'a\nb')

    const withBlocks = document.createElement('div')
    const first = document.createElement('div')
    const second = document.createElement('div')

    first.append('a')
    second.append('b')
    withBlocks.append(first, second)

    assert.equal(panelTextOf(withBlocks).text, 'a\nb')
  })
})

void describe('textPointOf', () => {
  void it('finds the node and the offset of a text position', () => {
    const element = document.createElement('div')

    element.append('abc', 'def')

    const { spans } = panelTextOf(element)

    assert.equal(textPointOf(spans, 0)?.node, spans[0]?.node)
    assert.equal(textPointOf(spans, 0)?.offset, 0)
    assert.equal(textPointOf(spans, 3)?.node, spans[0]?.node)
    assert.equal(textPointOf(spans, 3)?.offset, 3)
    assert.equal(textPointOf(spans, 4)?.node, spans[1]?.node)
    assert.equal(textPointOf(spans, 4)?.offset, 1)
    assert.equal(textPointOf(spans, 7), undefined)
  })

  void it('finds a break at the end of the node before it', () => {
    const element = document.createElement('div')

    element.append('ab', document.createElement('br'), 'cd')

    const { spans } = panelTextOf(element)
    const point = textPointOf(spans, 2)

    assert.equal(point?.node, spans[0]?.node)
    assert.equal(point?.offset, 2)
  })
})

void describe('highlightRangesOf', () => {
  void it('makes the ranges of the colors of a panel', () => {
    const text = 'SET #x 1'
    const element = panelOfTest(text)
    const ranges = highlightRangesOf(element, text)

    assert.deepEqual(
      (ranges.get('asl-command') ?? []).map((range) => {
        return textOfRange(range)
      }),
      ['SET'],
    )
    assert.deepEqual(
      (ranges.get('asl-variable') ?? []).map((range) => {
        return textOfRange(range)
      }),
      ['#x'],
    )
  })

  void it('skips a text the nodes of the panel do not have', () => {
    // the ranges are made of the nodes of the panel: a text it does not hold can not be colored
    const ranges = highlightRangesOf(panelOfTest('SET'), 'SET SET')

    assert.equal(ranges.get('asl-command')?.length, 1)
  })
})

void describe('the panel highlights of the page', () => {
  void it('collects the ranges of the two panels into one highlight of a kind', () => {
    const recorded = recordedOfTest()
    const adapter = fakeAdapterOf(recorded)

    clearAllPanelHighlightsOf(adapter)

    const main = panelOfTest('SET')
    const instance = panelOfTest('PLAYANIM')

    setPanelHighlightsOf('main', main, 'SET', adapter)
    setPanelHighlightsOf('instance', instance, 'PLAYANIM', adapter)

    const ranges = recorded.highlights.get('asl-command') ?? []

    assert.deepEqual(
      ranges.map((range) => {
        return textOfRange(range)
      }),
      ['SET', 'PLAYANIM'],
    )
  })

  void it('drops the ranges of a panel and keeps the other one', () => {
    const recorded = recordedOfTest()
    const adapter = fakeAdapterOf(recorded)

    clearAllPanelHighlightsOf(adapter)

    setPanelHighlightsOf('main', panelOfTest('SET'), 'SET', adapter)
    setPanelHighlightsOf('instance', panelOfTest('PLAYANIM'), 'PLAYANIM', adapter)
    clearPanelHighlightsOf('main', adapter)

    const ranges = recorded.highlights.get('asl-command') ?? []

    assert.deepEqual(
      ranges.map((range) => {
        return textOfRange(range)
      }),
      ['PLAYANIM'],
    )
  })

  void it('drops every color when the dialog closes', () => {
    const recorded = recordedOfTest()
    const adapter = fakeAdapterOf(recorded)

    setPanelHighlightsOf('main', panelOfTest('SET'), 'SET', adapter)
    clearAllPanelHighlightsOf(adapter)

    assert.equal(recorded.highlights.size, 0)
    assert.ok(recorded.deleted.includes('asl-command'))
  })

  void it('does nothing without the api of the browser', () => {
    // the unit tests run in node, where the registry of the highlights is not there: the default adapter finds none,
    // and a call with it is not an error
    assert.equal(globalThis.CSS?.highlights, undefined)

    setPanelHighlightsOf('main', panelOfTest('SET'), 'SET')
  })
})
