import type { autocompletion, Completion } from '@codemirror/autocomplete'
import { foldedRanges } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { watch } from 'vue'
import {
  Decoration,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from '@codemirror/view'
import { bitmapOf, entryOfName, loadBitmap, textureCatalog } from '../textures/textureCatalog.ts'
import type { TextureEntry } from '../textures/textureEntry.ts'
import { t } from '../i18n/i18n.ts'
import type { RoomsCompletionChoice } from './completionChoices.ts'
import { hideTexturePreview, showTexturePreviewOf } from './texturePreview.ts'
import { textureTokensOf, type TextureToken } from './textureTokens.ts'

/**
 * The side of the picture of a texture in the line, in pixels.
 */
const LINE_PICTURE_SIZE = 16

/**
 * The side of the picture of a texture in the completion list, in pixels.
 */
const COMPLETION_PICTURE_SIZE = 14

/**
 * Draws the picture of a texture into a canvas, the way the tile of the texture mapper shows it.
 *
 * @remarks
 * The bitmap of a texture is decoded once, and the canvas reads it from the catalog. A texture the editor has not
 * decoded yet leaves the canvas empty until the file is read: the tile of the list and the row of the inspector show
 * the placeholder of the widget in the same way (2026-11-26, the owner).
 *
 * @param canvas The canvas to draw into.
 * @param entry The texture to draw, or `undefined` when the editor has no file for the name.
 */
function drawPictureOf(canvas: HTMLCanvasElement, entry: TextureEntry | undefined): void {
  function paint(): void {
    const context = canvas.getContext('2d')

    if (context === null) {
      return
    }

    context.clearRect(0, 0, canvas.width, canvas.height)

    if (entry === undefined) {
      return
    }

    const picture = bitmapOf(entry).value

    if (picture === undefined) {
      return
    }

    const scale = Math.max(canvas.width / picture.width, canvas.height / picture.height)
    const width = picture.width * scale
    const height = picture.height * scale

    context.drawImage(picture, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
  }

  paint()

  if (entry !== undefined && bitmapOf(entry).value === undefined) {
    void loadBitmap(entry).then(paint)
  }
}

/**
 * The picture of a texture in a box of the given side.
 *
 * @param entry The texture to draw.
 * @param size The side of the box, in pixels.
 *
 * @returns The canvas, with the picture when the file is decoded.
 */
function pictureOf(entry: TextureEntry | undefined, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')

  canvas.width = size
  canvas.height = size
  drawPictureOf(canvas, entry)

  return canvas
}

/**
 * Opens the texture picker for a token of the source.
 *
 * @param token The texture the picker changes.
 * @param rect The box of the thumbnail the pointer pressed.
 */
export type TextureThumbnailOpen = (token: TextureToken, rect: DOMRect) => void

/**
 * The thumbnail of a texture beside the word of the face line.
 */
class TextureThumbnailWidget extends WidgetType {
  /**
   * The texture the thumbnail stands beside.
   */
  private readonly token: TextureToken

  /**
   * The picker of the widget.
   */
  private readonly open: TextureThumbnailOpen

  /**
   * The generation of the catalog the picture was read from: a texture that arrives later changes it, and the editor
   * draws the picture of the new catalog instead of keeping the DOM of the old one.
   */
  private readonly generation: number

  /**
   * Builds the thumbnail of a texture.
   *
   * @param token The texture the thumbnail stands beside.
   * @param open The picker of the widget.
   * @param generation The generation of the catalog.
   */
  constructor(token: TextureToken, open: TextureThumbnailOpen, generation: number) {
    super()
    this.token = token
    this.open = open
    this.generation = generation
  }

  /**
   * Whether another widget shows the same texture from the same catalog: the editor keeps the DOM of the old one then.
   *
   * @param other The widget to compare.
   *
   * @returns Whether the two widgets show the same token of the same catalog.
   */
  override eq(other: TextureThumbnailWidget): boolean {
    return (
      other.generation === this.generation &&
      other.token.from === this.token.from &&
      other.token.to === this.token.to &&
      other.token.name === this.token.name
    )
  }

  /**
   * Builds the button of the thumbnail: the picture of the texture, and the picker on a press.
   *
   * @returns The button of the thumbnail.
   */
  override toDOM(): HTMLElement {
    const button = document.createElement('button')
    const entry = entryOfName(this.token.name)

    button.type = 'button'
    button.className = 'rooms-texture-thumb'
    button.setAttribute('aria-label', t('textures.pickOf', { name: this.token.name }))

    if (entry === undefined) {
      // the mark of a missing texture is a `?` of the style of the button: a text node would stand in the text of the
      // line, which the code mirror reads as the source (2026-12-12, the owner)
      button.classList.add('is-missing')
    } else {
      button.append(pictureOf(entry, LINE_PICTURE_SIZE))
    }

    button.addEventListener('mouseenter', () => {
      if (entry === undefined) {
        // the texture the line names is not in the editor: the preview shows the default one, with the caption of the
        // missing file (2026-12-12, the owner)
        const fallback = entryOfName('jorge-[stone].jpg')

        if (fallback !== undefined) {
          showTexturePreviewOf(
            fallback,
            button.getBoundingClientRect(),
            t('textures.previewMissing', { name: 'jorge-[stone].jpg' }),
          )
        }

        return
      }

      showTexturePreviewOf(entry, button.getBoundingClientRect())
    })
    button.addEventListener('mouseleave', () => {
      hideTexturePreview()
    })
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      hideTexturePreview()
      this.open(this.token, button.getBoundingClientRect())
    })

    return button
  }
}

/**
 * The thumbnails of the textures of a `.rooms` source, beside the words of the names.
 *
 * @remarks
 * The decoration is a button of the picture of the texture, after the name of the face line (or after the `off`): the
 * pointer presses it, and the picker of the widget opens at the box of the button (2026-12-12, the owner).
 *
 * @param open The picker of the widget.
 *
 * @returns The extension of the editor.
 */
export function textureThumbnailsOf(open: TextureThumbnailOpen): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      /**
       * The view of the plugin, so a texture that arrives after the source is drawn can ask for an update of it.
       */
      private readonly view: EditorView

      /**
       * The generation of the catalog the thumbnails were built from.
       */
      private generation = 0

      /**
       * The stop of the watch of the catalog.
       */
      private readonly stopWatch: () => void

      /**
       * Builds the thumbnails of the source of the view.
       *
       * @param view The view of the editor.
       */
      constructor(view: EditorView) {
        this.view = view
        this.decorations = this.build()
        // the data directory, the zip of a level and the files the user drops fill the catalog after the source is on
        // the screen: a texture that arrives later brings its picture to the line (2026-12-12, the owner)
        this.stopWatch = watch(textureCatalog.entries, () => {
          this.refresh()
        })
      }

      /**
       * Rebuilds the thumbnails when the text of the source changes.
       *
       * @param update The update of the view.
       */
      update(update: ViewUpdate): void {
        // a fold of a block hides the thumbnails of its faces too: the text of the block is not on the screen
        const foldsChanged = foldedRanges(update.state) !== foldedRanges(update.startState)

        if (foldsChanged || update.docChanged) {
          this.decorations = this.build()
        }
      }

      /**
       * Rebuilds the thumbnails from the catalog of the moment, and asks the view to draw them.
       */
      refresh(): void {
        this.generation = this.generation + 1
        this.decorations = this.build()
        this.view.dispatch({})
      }

      /**
       * Stops the watch of the catalog when the plugin goes.
       */
      destroy(): void {
        this.stopWatch()
      }

      /**
       * The decorations of the textures of the text.
       *
       * @returns The thumbnails, at the end of the words of the textures.
       */
      build(): DecorationSet {
        const folded = foldedRanges(this.view.state)
        const visible = textureTokensOf(this.view.state.doc.toString()).filter((token) => {
          // the `off` of a face has no texture to show (as the picker of a missing texture, the box would only ask)
          if (token.source === 'off') {
            return false
          }

          let hidden = false

          folded.between(token.to, token.to, () => {
            hidden = true
          })

          return !hidden
        })

        return Decoration.set(
          visible.map((token) => {
            return Decoration.widget({
              widget: new TextureThumbnailWidget(token, open, this.generation),
              side: 1,
            }).range(token.to)
          }),
        )
      }
    },
    {
      decorations: (plugin) => {
        return plugin.decorations
      },
    },
  )
}

/**
 * The entry of a texture choice of the completion list: the picture of the word, when the choice is a texture.
 *
 * @param completion The choice of the list.
 * @param completion.entry The texture of the choice, when the choice is a texture.
 *
 * @returns The texture of the choice, or `undefined` for the words of the language.
 */
function textureOfChoiceOf(completion: { readonly entry?: TextureEntry }): TextureEntry | undefined {
  return completion.entry
}

/**
 * The renderer of the completion list that puts the picture of a texture before the name of the choice.
 *
 * @remarks
 * The list of the code mirror is a row of the icon, the name and the detail; the renderer of the textures adds the
 * picture before the icon, the way the color of a VS Code suggestion stands before its name (2026-12-12, the owner).
 *
 * @returns The renderer to the options of the autocompletion.
 */
export function textureOptionsOf(): NonNullable<NonNullable<Parameters<typeof autocompletion>[0]>['addToOptions']> {
  return [
    {
      position: 10,
      render(completion: Completion): Node | null {
        const choice = completion as RoomsCompletionChoice
        const entry = textureOfChoiceOf(choice)

        if (entry === undefined) {
          return null
        }

        const box = document.createElement('span')

        box.className = 'rooms-completion-thumb'
        box.append(pictureOf(entry, COMPLETION_PICTURE_SIZE))

        return box
      },
    },
  ]
}
