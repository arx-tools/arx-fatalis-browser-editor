/**
 * The modifiers a hotkey can ask for.
 *
 * @remarks
 * - `primary` is only allowed in the table: it is resolved to the platform modifier on load
 */
export type KeyboardModifier = 'alt' | 'ctrl' | 'meta' | 'shift'

/**
 * A modifier name as the action table may write it: `primary` means "Ctrl on Windows and Linux,
 * Cmd on macOS".
 */
export type KeyboardModifierInput = KeyboardModifier | 'primary'

/**
 * A key with the modifiers which have to be held with it.
 *
 * @remarks
 * - `mods` is the exact set: a combo without `mods` does not fire while Shift is held, so `Shift+F2` and `F2`
 * are two different combos
 * - **exactly one** of `code` and `key` is set. `code` is the **physical key** (`KeyboardEvent.code`, named after
 * the US layout), so a hotkey like `M` follows the same key wherever it sits. `key` is the **character** the key
 * types (`KeyboardEvent.key`, lower case), so a hotkey like `Ctrl+Z` follows the **label** on the key — and that
 * is what a shortcut like undo needs: the Hungarian keyboard is QWERTZ, so the key labeled `Z` sits where a US
 * keyboard has `Y` (its `code` is `KeyY`, its `key` is `z`), and a user presses the label, not the position.
 */
export type KeyCombo = {
  code?: string
  key?: string
  mods?: KeyboardModifier[]
}

/**
 * A combo as the action table writes it, `primary` included.
 */
export type KeyComboInput = {
  code?: string
  key?: string
  mods?: KeyboardModifierInput[]
}

/**
 * The part of a keyboard event the matching needs.
 *
 * @remarks
 * `key` is optional so a test can build an event of a combo that is matched by its physical key only.
 */
export type KeyboardEventLike = {
  altKey: boolean
  code: string
  ctrlKey: boolean
  key?: string
  metaKey: boolean
  shiftKey: boolean
}

/**
 * The modes a hotkey can be limited to.
 *
 * @remarks
 * - `editor` is always on
 * - `pointerLocked` while the mouse is captured by the scene
 * - `typing` while the event comes from a text field, so a hotkey does not disturb the input
 * - `dialog` while a dialog of the editor is open
 */
export type KeyboardMode = 'dialog' | 'editor' | 'pointerLocked' | 'typing'

/**
 * The canonical order of the modifiers, used by the formatting and the comparison.
 */
const modifierOrder: KeyboardModifier[] = ['ctrl', 'alt', 'shift', 'meta']

/**
 * The modifier a modifier key stands for.
 */
const modifierCodes: Record<string, KeyboardModifier> = {
  AltLeft: 'alt',
  AltRight: 'alt',
  ControlLeft: 'ctrl',
  ControlRight: 'ctrl',
  MetaLeft: 'meta',
  MetaRight: 'meta',
  ShiftLeft: 'shift',
  ShiftRight: 'shift',
}

/**
 * The keys whose `code` is a readable name on its own.
 */
const keyLabels: Record<string, string> = {
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  Backquote: '`',
  Backslash: '\\',
  Backspace: 'Backspace',
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Delete: 'Del',
  Enter: 'Enter',
  Equal: '=',
  Escape: 'Esc',
  // the physical modifier keys, for the rows of a `hold` action: a `ShiftLeft` combo is matched while Shift is held,
  // and the label of it is the name the author reads on the key
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  MetaLeft: 'Meta',
  MetaRight: 'Meta',
  Home: 'Home',
  Minus: '-',
  PageDown: 'PageDown',
  PageUp: 'PageUp',
  Period: '.',
  Quote: "'",
  Semicolon: ';',
  Slash: '/',
  Space: 'Space',
  Tab: 'Tab',
}

/**
 * Tells whether the platform of the browser is macOS, where `Cmd` is the primary modifier.
 *
 * @remarks
 * There is no `os.platform()` in the browser — `darwin` is node (`node:os`) — so the platform of the machine arrives
 * as the navigator's own string, and two of them say the same thing in different words: `navigator.platform` gives
 * `MacIntel`, `Win32` or `Linux x86_64`, while `navigator.userAgentData.platform` (chromium only, and only in a
 * secure context) gives `macOS`, `Windows` or `Linux`. The caller prefers the second and falls back to the first.
 *
 * The phone and the tablet of apple report `iPhone` and `iPad` (and an iPadOS 13+ in its desktop mode reports
 * `MacIntel`): the editor is a desktop tool and is not made for them, but `Cmd` is the right modifier there as well,
 * so they are read as a mac and nothing has to change if it ever opens on one.
 *
 * @param platform The platform string of the navigator.
 * @returns True for macOS, iOS and iPadOS.
 */
export function isMacPlatform(platform: string): boolean {
  return /mac|iphone|ipad/i.test(platform)
}

/**
 * Tells whether a key code is a modifier key.
 *
 * @param code The key code to check.
 * @returns The modifier it stands for, or undefined when it is a normal key.
 */
export function getModifierOfKey(code: string): KeyboardModifier | undefined {
  return modifierCodes[code]
}

/**
 * Resolves the modifiers of a combo: `primary` becomes the platform modifier, the list is unique and
 * in a canonical order so two equal sets look the same.
 *
 * @param mods The modifiers as the table wrote them.
 * @param isMac Whether the platform is macOS.
 * @returns The concrete modifiers.
 */
export function resolveModifiers(mods: KeyboardModifierInput[] | undefined, isMac: boolean): KeyboardModifier[] {
  const resolved = new Set<KeyboardModifier>()

  for (const mod of mods ?? []) {
    if (mod === 'primary') {
      if (isMac) {
        resolved.add('meta')
      } else {
        resolved.add('ctrl')
      }

      continue
    }

    resolved.add(mod)
  }

  return [...resolved].toSorted((left, right) => {
    return modifierOrder.indexOf(left) - modifierOrder.indexOf(right)
  })
}

/**
 * Resolves the combos of an action for the running platform: `primary` becomes a concrete modifier.
 *
 * @param keys The combos as the table wrote them.
 * @param isMac Whether the platform is macOS.
 * @returns The combos the runtime matches with.
 */
export function resolveKeys(keys: KeyComboInput[], isMac: boolean): KeyCombo[] {
  return keys.map((key) => {
    const mods = resolveModifiers(key.mods, isMac)

    // the shape of the table is kept: a code combo carries a code, a character combo carries the character, and
    // neither carries an `undefined` of the other one (the tests and the saved bindings compare them as they are)
    if (key.key === undefined) {
      return { code: key.code, mods }
    }

    return { key: key.key, mods }
  })
}

/**
 * Collects the modifiers which are down during an event, in the canonical order.
 *
 * @param event The event to read.
 * @returns The ones which are down.
 */
export function pressedModifiers(event: KeyboardEventLike): KeyboardModifier[] {
  const state: Array<[KeyboardModifier, boolean]> = [
    ['ctrl', event.ctrlKey],
    ['alt', event.altKey],
    ['shift', event.shiftKey],
    ['meta', event.metaKey],
  ]

  return state
    .filter(([, isDown]) => {
      return isDown
    })
    .map(([mod]) => {
      return mod
    })
}

/**
 * Tells whether an event fires a combo.
 *
 * @remarks
 * - the modifier set has to match exactly, so `Shift+F2` does not fire the plain `F2`
 * - when the combo is a modifier key itself (`ShiftLeft`), the modifier it stands for is left out of
 * the comparison: holding Shift sets `shiftKey` on the same event
 *
 * @param event The event to check.
 * @param combo The combo to match.
 * @returns True when the event is that combo.
 */
export function matchesCombo(event: KeyboardEventLike, combo: KeyCombo): boolean {
  // the label on the key, not the position of the key: the Hungarian layout is QWERTZ, so the key labeled Z is a
  // `KeyY` on the US layout the codes are named after (and vice versa)
  const typed = combo.key

  if (typed === undefined) {
    if (event.code !== combo.code) {
      return false
    }
  } else if (event.key?.toLowerCase() !== typed) {
    return false
  }

  let ownModifier: KeyboardModifier | undefined

  if (combo.code !== undefined) {
    ownModifier = getModifierOfKey(combo.code)
  }

  const wanted = (combo.mods ?? []).filter((mod) => {
    return mod !== ownModifier
  })
  const pressed = pressedModifiers(event).filter((mod) => {
    return mod !== ownModifier
  })

  if (wanted.length !== pressed.length) {
    return false
  }

  return wanted.every((mod, index) => {
    return pressed[index] === mod
  })
}

/**
 * The symbols macOS shows on the modifier keys.
 */
const macModifierSymbols: Record<KeyboardModifier, string> = {
  alt: '⌥',
  ctrl: '⌃',
  meta: '⌘',
  shift: '⇧',
}

/**
 * The names the other platforms show.
 */
const plainModifierNames: Record<KeyboardModifier, string> = {
  alt: 'Alt',
  ctrl: 'Ctrl',
  meta: 'Meta',
  shift: 'Shift',
}

/**
 * Formats one modifier.
 *
 * @param mod The modifier to format.
 * @param isMac Whether the platform is macOS, where a symbol is used.
 * @returns The readable form.
 */
export function formatModifier(mod: KeyboardModifier, isMac: boolean): string {
  let names = plainModifierNames

  if (isMac) {
    names = macModifierSymbols
  }

  return names[mod]
}

/**
 * Reads the readable label of a key code.
 *
 * @param code The key code, for example `KeyM`, `Digit1` or `F2`.
 * @returns The label, for example `M`, `1` or `F2`.
 */
export function getKeyLabel(code: string): string {
  const named = keyLabels[code]

  if (named !== undefined) {
    return named
  }

  if (code.startsWith('Key')) {
    return code.slice(3)
  }

  if (code.startsWith('Digit')) {
    return code.slice(5)
  }

  return code
}

/**
 * The parts of a combo: the modifiers first, in the canonical order, and the key at the end.
 *
 * @remarks
 * A part is one cap of the help: `Ctrl` and `Z` of `Ctrl+Z` are two of them, and the platform decides their words
 * (`⌘` and `Z` on an Apple keyboard).
 *
 * @param combo The combo to split.
 * @param isMac Whether the platform is macOS, where the symbols are used.
 *
 * @returns The parts, like `['Ctrl', 'Z']`.
 */
export function comboPartsOf(combo: KeyCombo, isMac: boolean): string[] {
  let label = combo.key

  if (label === undefined) {
    label = getKeyLabel(combo.code ?? '')
  } else {
    label = label.toUpperCase()
  }

  const names = (combo.mods ?? []).map((mod) => {
    return formatModifier(mod, isMac)
  })

  return [...names, label]
}

/**
 * Formats a combo the way the help and a settings panel show it.
 *
 * @param combo The combo to format.
 * @param isMac Whether the platform is macOS, where the symbols are used.
 * @returns The readable form, for example `Ctrl+Shift+F2`, `⌘M` or `Shift+F2`.
 */
export function formatCombo(combo: KeyCombo, isMac: boolean): string {
  const parts = comboPartsOf(combo, isMac)

  if (isMac) {
    return parts.join('')
  }

  return parts.join('+')
}

/**
 * Builds the canonical identity of a combo, so two combos can be compared and duplicates found.
 *
 * @param combo The combo to identify.
 * @returns A string like `ctrl+shift+keym`.
 */
export function getComboId(combo: KeyCombo): string {
  const mods = resolveModifiers(combo.mods, false)

  // the character is marked apart from the physical key: `Ctrl+Z` as a label and `Ctrl+Z` as the US position are
  // two different combos, and only one of them is meant
  if (combo.key === undefined) {
    return [...mods, (combo.code ?? '').toLowerCase()].join('+')
  }

  return [...mods, `char:${combo.key}`].join('+')
}

/**
 * Tells whether an event target is a place where the user types.
 *
 * @param target The target of the event, usually an `HTMLElement` or the `document`.
 * @returns True for a text field, a select box and a contenteditable element.
 */
export function isEditableTarget(target: unknown): boolean {
  if (target === null || typeof target !== 'object') {
    return false
  }

  const element = target as { isContentEditable?: unknown; tagName?: unknown }

  if (element.isContentEditable === true) {
    return true
  }

  if (typeof element.tagName !== 'string') {
    return false
  }

  return ['INPUT', 'SELECT', 'TEXTAREA'].includes(element.tagName)
}

/**
 * Tells whether the page holds a selected text of its own.
 *
 * @remarks
 * The selection of the level (the faces, the lights, the entities) lives in the stores of the editor, not in the page: a
 * text selection is the author's, and it is there to be copied. A collapsed selection (a caret) is not one, so the
 * editor keeps its hotkeys there (2026-11-28, the owner: Ctrl+C took the faces of the level while the name of an entity
 * was selected in the editor).
 *
 * A field keeps its own selection apart (`HTMLInputElement.selectionStart`), and a focused field is the `typing` mode,
 * where the hotkeys of the editor do not run at all: this test is about the text of the widgets.
 *
 * @returns True when a text of the page is selected, and the selection is not empty.
 */
export function hasSelectedText(): boolean {
  const page = globalThis as { getSelection?: () => Selection | null }

  if (typeof page.getSelection !== 'function') {
    return false
  }

  const selection = page.getSelection()

  if (selection === null || selection.isCollapsed) {
    return false
  }

  return selection.toString().trim() !== ''
}
