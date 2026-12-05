import { aslTokensOf, type AslTokenKind } from './tokens.ts'

/**
 * The name of the CSS highlight of a kind of token.
 *
 * @remarks
 * The editor colors the words of a script **without wrapping them in elements**: the text of the panel stays a text node
 * of a `contenteditable`, so the browser keeps its own undo (`Ctrl+Z`) while the field is edited. The colors come from
 * the CSS Custom Highlight API: the ranges of a kind are one highlight of the page, and `style.scss` colors the
 * `::highlight()` of the names below (TODO 381, the owner: the native undo of the field).
 *
 * The plain tokens have no name: they take the color of the text.
 */
export const ASL_HIGHLIGHT_NAME_OF_KIND: Readonly<Record<AslTokenKind, string | undefined>> = {
  command: 'asl-command',
  comment: 'asl-comment',
  event: 'asl-event',
  flag: 'asl-flag',
  flow: 'asl-flow',
  interpolation: 'asl-interpolation',
  label: 'asl-label',
  number: 'asl-number',
  operator: 'asl-operator',
  plain: undefined,
  punctuation: 'asl-punctuation',
  string: 'asl-string',
  variable: 'asl-variable',
}

/**
 * A range of the text of a script, as offsets from its first character.
 */
export type OffsetRange = {
  readonly start: number
  readonly end: number
}

/**
 * The lines of a text, with the offset each one starts at.
 */
export type OffsetLine = {
  readonly text: string
  readonly start: number
}

/**
 * Splits a text into lines, keeping the offset of each one.
 *
 * @remarks
 * The rule is the one of {@link aslLinesOf}: a break after the last line does not open a line of its own, so a file the
 * game ships (which ends with a line end) has the lines the file has. The line ends of the text are newlines: the dialog
 * normalizes the file it reads (`normalizeScriptTextOf`).
 *
 * @param text The text of the script.
 *
 * @returns The lines, in order.
 */
export function offsetLinesOf(text: string): OffsetLine[] {
  if (text === '') {
    return []
  }

  const parts = text.split('\n')

  if (parts.length > 1 && parts.at(-1) === '') {
    parts.pop()
  }

  const lines: OffsetLine[] = []
  let start = 0

  for (const line of parts) {
    lines.push({ text: line, start })
    start = start + line.length + 1
  }

  return lines
}

/**
 * Counts the lines of a script, the way the gutter numbers them.
 *
 * @param text The text of the script.
 *
 * @returns The number of the lines, without the one a break at the end of the text would open.
 */
export function lineCountOf(text: string): number {
  return offsetLinesOf(text).length
}

/**
 * Reads the ranges of the colored tokens of a script.
 *
 * @remarks
 * The tokens of a line are read with the tokenizer of the viewer ({@link aslTokensOf}), which keeps the line character
 * for character, so the offsets of a token are the offsets of its text. A line end counts as one character: the ranges
 * never cross one, because a token never holds a line end.
 *
 * @param text The text of the script, with newline line ends.
 *
 * @returns The offset ranges of every kind, by the name of its highlight.
 */
export function tokenRangesOf(text: string): Map<string, OffsetRange[]> {
  const ranges = new Map<string, OffsetRange[]>()

  for (const line of offsetLinesOf(text)) {
    let cursor = 0

    for (const token of aslTokensOf(line.text)) {
      const name = ASL_HIGHLIGHT_NAME_OF_KIND[token.kind]
      const start = line.start + cursor

      cursor = cursor + token.text.length

      if (name === undefined) {
        continue
      }

      const list = ranges.get(name) ?? []

      list.push({ start, end: line.start + cursor })
      ranges.set(name, list)
    }
  }

  return ranges
}

/**
 * A text node of a panel, and the offset its text starts at.
 */
export type TextSpan = {
  readonly node: Text
  readonly start: number
}

/**
 * The text of a panel, and the text nodes it is made of.
 */
export type PanelText = {
  readonly text: string
  readonly spans: readonly TextSpan[]
}

/**
 * Tells whether an element starts a line of its own in the content of a panel.
 *
 * @param element The element to read.
 *
 * @returns True for the blocks the browser makes of a line break.
 */
function isBlock(element: Element): boolean {
  return element.nodeName === 'DIV' || element.nodeName === 'P'
}

/**
 * Reads the text of a panel, and the text nodes it is made of.
 *
 * @remarks
 * The editor keeps the text of a panel in a text node of its own (the line breaks are newlines, see the dialog), so the
 * walk is the simple one; it knows the shapes the browser makes of a break anyway (`<br>`, and the blocks of a paste),
 * so a text that got one is not read as the lines glued together.
 *
 * @param root The element of the panel.
 *
 * @returns The text and the spans of the text nodes.
 */
export function panelTextOf(root: Node): PanelText {
  const spans: TextSpan[] = []
  let text = ''

  /**
   * Walks the children of a node.
   *
   * @param node The node to read.
   */
  function walk(node: Node): void {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const textNode = child as Text

        spans.push({ node: textNode, start: text.length })
        text = text + textNode.data
        continue
      }

      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue
      }

      const element = child as Element

      if (element.nodeName === 'BR') {
        text = `${text}\n`
        continue
      }

      // a block opens a line: the text before it ends with a break, unless it is the start of the panel
      if (text !== '' && !text.endsWith('\n') && isBlock(element)) {
        text = `${text}\n`
      }

      walk(element)
    }
  }

  walk(root)

  return { text, spans }
}

/**
 * A range of the page, from the node and the offset of each end of it.
 */
export type HighlightRange = {
  readonly startNode: Node
  readonly startOffset: number
  readonly endNode: Node
  readonly endOffset: number
}

/**
 * The registry the highlights are set into.
 */
export type HighlightRegistryLike = {
  readonly set: (name: string, highlight: unknown) => void
  readonly delete: (name: string) => void
}

/**
 * The API of the browser the highlights are made with.
 *
 * @remarks
 * The tests pass a fake one, because the unit tests run in node, where the registry and the constructors of the browser
 * are not there.
 */
export type ScriptHighlightAdapter = {
  readonly makeHighlight: (ranges: readonly HighlightRange[]) => unknown
  readonly registry: HighlightRegistryLike
}

/**
 * Finds the point of a text an offset names.
 *
 * @remarks
 * A break of the panel (a `<br>` a paste left, the end of a block) is a character of the text without a node: the point
 * of it is the end of the node before it, which is a valid end of a range. A token never starts at a break, so only the
 * ends of the ranges are looked for there.
 *
 * @param spans The text nodes of the panel.
 * @param offset The offset to find.
 *
 * @returns The node and the offset inside it, or `undefined` when the text has no such point.
 */
export function textPointOf(spans: readonly TextSpan[], offset: number): { node: Text; offset: number } | undefined {
  for (const span of spans) {
    const end = span.start + span.node.data.length

    if (offset >= span.start && offset <= end) {
      return { node: span.node, offset: offset - span.start }
    }
  }

  return undefined
}

/**
 * Reads the ranges of a panel, for the registry of the highlights.
 *
 * @param root The element of the panel.
 * @param text The text of the panel.
 *
 * @returns The ranges of every highlight name.
 */
export function highlightRangesOf(root: Node, text: string): Map<string, HighlightRange[]> {
  const ranges = new Map<string, HighlightRange[]>()
  const { spans } = panelTextOf(root)

  for (const [name, offsets] of tokenRangesOf(text)) {
    const list: HighlightRange[] = []

    for (const range of offsets) {
      const start = textPointOf(spans, range.start)
      const end = textPointOf(spans, range.end)

      if (start === undefined || end === undefined) {
        continue
      }

      list.push({ startNode: start.node, startOffset: start.offset, endNode: end.node, endOffset: end.offset })
    }

    if (list.length > 0) {
      ranges.set(name, list)
    }
  }

  return ranges
}

/**
 * The ranges of every panel of the page, by the slot of the panel.
 *
 * @remarks
 * The dialog shows two panels at once, and the registry of the page holds one highlight of a kind: the ranges of the two
 * panels are collected here, and the highlight of a kind carries the ranges of both. A slot is one panel of the dialog
 * (`main`, `instance`).
 */
const panelRanges = new Map<string, Map<string, HighlightRange[]>>()

/**
 * Builds the adapter of the browser, when it has the highlight API.
 *
 * @returns The adapter, or `undefined` when the browser can not color the text without the spans.
 */
function browserAdapter(): ScriptHighlightAdapter | undefined {
  const registry = globalThis.CSS?.highlights

  if (registry === undefined) {
    return undefined
  }

  return {
    makeHighlight: (ranges: readonly HighlightRange[]): unknown => {
      return new Highlight(
        ...ranges.map((range) => {
          return new StaticRange({
            startContainer: range.startNode,
            startOffset: range.startOffset,
            endContainer: range.endNode,
            endOffset: range.endOffset,
          })
        }),
      )
    },
    registry: {
      set: (name: string, highlight: unknown): void => {
        registry.set(name, highlight as Highlight)
      },
      delete: (name: string): void => {
        registry.delete(name)
      },
    },
  }
}

/**
 * Sets the highlights of the page from the ranges of the panels.
 *
 * @param adapter The API of the browser the highlights are made with.
 */
function refreshHighlights(adapter: ScriptHighlightAdapter): void {
  for (const name of Object.values(ASL_HIGHLIGHT_NAME_OF_KIND)) {
    if (name === undefined) {
      continue
    }

    const ranges: HighlightRange[] = []

    for (const byName of panelRanges.values()) {
      const list = byName.get(name)

      if (list !== undefined) {
        ranges.push(...list)
      }
    }

    if (ranges.length === 0) {
      adapter.registry.delete(name)

      continue
    }

    adapter.registry.set(name, adapter.makeHighlight(ranges))
  }
}

/**
 * Colors the text of a panel.
 *
 * @remarks
 * The text of the panel is read again on every call: a keystroke changes the node the ranges were made of, so the ranges
 * of the panel are rebuilt. The other panel keeps its ranges, which are valid while its own text does not change.
 *
 * @param slot The panel the ranges belong to (`main`, `instance`).
 * @param root The element of the panel.
 * @param text The text the ranges are built from.
 * @param adapter The API of the browser the highlights are made with, the one of the page by default.
 */
export function setPanelHighlightsOf(
  slot: string,
  root: Node,
  text: string,
  adapter: ScriptHighlightAdapter | undefined = browserAdapter(),
): void {
  if (adapter === undefined) {
    return
  }

  panelRanges.set(slot, highlightRangesOf(root, text))
  refreshHighlights(adapter)
}

/**
 * Drops the colors of a panel.
 *
 * @param slot The panel to drop (`main`, `instance`).
 * @param adapter The API of the browser the highlights are made with, the one of the page by default.
 */
export function clearPanelHighlightsOf(
  slot: string,
  adapter: ScriptHighlightAdapter | undefined = browserAdapter(),
): void {
  if (!panelRanges.delete(slot)) {
    return
  }

  if (adapter !== undefined) {
    refreshHighlights(adapter)
  }
}

/**
 * Drops the colors of every panel (the dialog closes).
 *
 * @param adapter The API of the browser the highlights are made with, the one of the page by default.
 */
export function clearAllPanelHighlightsOf(adapter: ScriptHighlightAdapter | undefined = browserAdapter()): void {
  panelRanges.clear()

  if (adapter === undefined) {
    return
  }

  for (const name of Object.values(ASL_HIGHLIGHT_NAME_OF_KIND)) {
    if (name !== undefined) {
      adapter.registry.delete(name)
    }
  }
}
