import type { Extension } from '@codemirror/state'
import { EditorView, hoverTooltip } from '@codemirror/view'
import type { ArxMap } from '../../../generator/ArxMap.ts'
import { t } from '../i18n/i18n.ts'
import { entityRowsOf } from '../level/entities/entityRows.ts'
import { aslTokensOf, type AslToken } from './tokens.ts'

/**
 * The thing an entity reference of a script points at.
 */
export type EntityReferenceTarget =
  | {
      /**
       * The reference names an entity of the level.
       */
      readonly kind: 'entity'
      /**
       * The index of the entity in the DLF list.
       */
      readonly index: number
      /**
       * The name of the entity, the way the game writes it.
       */
      readonly name: string
    }
  | {
      /**
       * The reference names the player of the level.
       */
      readonly kind: 'player'
      /**
       * The word the script writes for the player.
       */
      readonly name: 'player'
    }

/**
 * A word of a script which names a thing of the level, with its place in the source.
 */
export type EntityReferenceAt = {
  /**
   * The word of the script, the way it writes it.
   */
  readonly name: string
  /**
   * The first character of the word.
   */
  readonly from: number
  /**
   * The character after the word.
   */
  readonly to: number
}

/**
 * Reads the entity references of a level, by their lowercase name.
 *
 * @remarks
 * An entity is named by its full instance name (`human_base_0082`, `light_door_0113`), and the player has the word
 * `player`. A name the level carries more than once keeps its first entity in the list.
 *
 * @param map The level to read, or `undefined` while there is none.
 *
 * @returns The references, by their lowercase name.
 */
export function entityReferencesOf(map: ArxMap | undefined): ReadonlyMap<string, EntityReferenceTarget> {
  const references = new Map<string, EntityReferenceTarget>()

  if (map === undefined) {
    return references
  }

  for (const row of entityRowsOf(map)) {
    const key = row.entityName.toLowerCase()

    if (!references.has(key)) {
      references.set(key, { kind: 'entity', index: row.index, name: row.entityName })
    }
  }

  references.set('player', { kind: 'player', name: 'player' })

  return references
}

/**
 * A token of a line with its range in the source.
 */
type PositionedToken = {
  readonly token: AslToken
  readonly from: number
  readonly to: number
}

/**
 * Tells whether a token has no visible character.
 *
 * @param token The token of the line.
 *
 * @returns True for a whitespace token.
 */
function isSpaceOf(token: AslToken): boolean {
  return token.kind === 'plain' && token.text.trim() === ''
}

/**
 * Reads the previous visible token of a line.
 *
 * @param tokens The tokens of the line.
 * @param from The index to search backwards from.
 *
 * @returns The index of the previous visible token, or `undefined` when there is none.
 */
function previousVisibleOf(tokens: readonly PositionedToken[], from: number): number | undefined {
  for (let index = from; index >= 0; index--) {
    const entry = tokens[index]

    if (entry !== undefined && !isSpaceOf(entry.token)) {
      return index
    }
  }

  return undefined
}

/**
 * Normalizes a command word the way the engine compares it.
 *
 * @param text The word of the script.
 *
 * @returns The word lowercase and without underscores.
 */
function normalizedCommandOf(text: string): string {
  return text.toLowerCase().replaceAll('_', '')
}

/**
 * Tells whether a string token is the argument of `INVENTORY ADD_FROM_SCENE`.
 *
 * @param tokens The tokens of the line.
 * @param index The index of the string token.
 *
 * @returns True when the string is the entity name of the command.
 */
function isInventoryFromSceneArgumentOf(tokens: readonly PositionedToken[], index: number): boolean {
  const subcommand = previousVisibleOf(tokens, index - 1)

  if (subcommand === undefined || normalizedCommandOf(tokens[subcommand]?.token.text ?? '') !== 'addfromscene') {
    return false
  }

  const command = previousVisibleOf(tokens, subcommand - 1)

  return command !== undefined && normalizedCommandOf(tokens[command]?.token.text ?? '') === 'inventory'
}

/**
 * Reads the reference under a place of a script.
 *
 * @remarks
 * A plain word is a reference, and so is the quoted entity name of the `INVENTORY ADD_FROM_SCENE` command: the command
 * names the entity of the item the player takes from the scene. A command, a variable, a label, a comment and every
 * other string are not. The engine reads the names without case, so the caller compares the word without case too.
 *
 * @param text The text of the script.
 * @param offset The place of the pointer, from the start of the source.
 *
 * @returns The word and its range, or `undefined` when the place is not on an entity name.
 */
export function entityReferenceAtOf(text: string, offset: number): EntityReferenceAt | undefined {
  const lineStart = text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1
  const newline = text.indexOf('\n', offset)
  let lineEnd = text.length

  if (newline !== -1) {
    lineEnd = newline
  }

  const lineText = text.slice(lineStart, lineEnd)
  let at = 0
  const tokens = aslTokensOf(lineText).map((token): PositionedToken => {
    const from = lineStart + at
    const to = from + token.text.length

    at = at + token.text.length

    return { token, from, to }
  })
  const index = tokens.findIndex((entry) => {
    return offset >= entry.from && offset < entry.to
  })

  if (index === -1) {
    return undefined
  }

  const entry = tokens[index]

  if (entry === undefined) {
    return undefined
  }

  if (entry.token.kind === 'plain') {
    return { name: entry.token.text, from: entry.from, to: entry.to }
  }

  if (entry.token.kind !== 'string' || !isInventoryFromSceneArgumentOf(tokens, index)) {
    return undefined
  }

  const name = entry.token.text.slice(1, -1)

  if (name === '') {
    return undefined
  }

  return { name, from: entry.from + 1, to: entry.to - 1 }
}

/**
 * Builds the info popup of an entity reference.
 *
 * @param word The word of the script.
 * @param target The thing the word names.
 * @param jumpTo What the call to action does.
 *
 * @returns The box of the popup.
 */
function entityReferencePopupOf(
  word: string,
  target: EntityReferenceTarget,
  jumpTo: (target: EntityReferenceTarget) => void,
): HTMLElement {
  const dom = document.createElement('div')
  const line = document.createElement('p')
  const namePart = document.createElement('code')
  const note = document.createElement('p')
  const linkLine = document.createElement('p')
  const link = document.createElement('a')
  let kind = t('entityReference.entityKind')
  let description = t('entityReference.entityDescription')
  let action = t('entityReference.jumpToEntity')

  if (target.kind === 'player') {
    kind = t('entityReference.playerKind')
    description = t('entityReference.playerDescription')
    action = t('entityReference.jumpToPlayer')
  }

  dom.className = 'asl-symbol-popup asl-entity-popup'
  line.className = 'asl-symbol-popup-value'
  namePart.textContent = word
  line.append(namePart, document.createTextNode(t('entityReference.kind', { kind })))
  dom.append(line)

  note.className = 'asl-symbol-popup-note'
  note.textContent = description
  dom.append(note)

  linkLine.className = 'asl-entity-popup-link-line'
  link.href = '#'
  link.textContent = action
  link.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    jumpTo(target)
  })
  linkLine.append(link)
  dom.append(linkLine)

  return dom
}

/**
 * The info popup of an entity reference, on a plain hover.
 *
 * @param targetOf Reads the reference of a word, when the level has it.
 * @param jumpTo What the call to action of the popup does.
 *
 * @returns The extension of the editor.
 */
export function entityReferenceTooltipsOf(
  targetOf: (name: string) => EntityReferenceTarget | undefined,
  jumpTo: (target: EntityReferenceTarget) => void,
): Extension {
  return hoverTooltip((view, pos) => {
    const reference = entityReferenceAtOf(view.state.doc.toString(), pos)

    if (reference === undefined) {
      return null
    }

    const target = targetOf(reference.name)

    if (target === undefined) {
      return null
    }

    return {
      pos: reference.from,
      end: reference.to,
      above: true,
      create: (): { dom: HTMLElement } => {
        return { dom: entityReferencePopupOf(reference.name, target, jumpTo) }
      },
    }
  })
}

/**
 * The control click on an entity reference of a script.
 *
 * @param targetOf Reads the reference of a word, when the level has it.
 * @param jumpTo What the click does.
 *
 * @returns The extension of the editor.
 */
export function entityReferenceJumpsOf(
  targetOf: (name: string) => EntityReferenceTarget | undefined,
  jumpTo: (target: EntityReferenceTarget) => void,
): Extension {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (!event.ctrlKey && !event.metaKey) {
        return false
      }

      const place = view.posAtCoords({ x: event.clientX, y: event.clientY })

      if (place === null) {
        return false
      }

      const reference = entityReferenceAtOf(view.state.doc.toString(), place)

      if (reference === undefined) {
        return false
      }

      const target = targetOf(reference.name)

      if (target === undefined) {
        return false
      }

      event.preventDefault()
      jumpTo(target)

      return true
    },
  })
}
