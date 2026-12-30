import { glob, readFile } from 'node:fs/promises'
import { parse } from 'vue/compiler-sfc'

/**
 * One hardcoded, user-facing text found in a Vue template.
 */
export type HardcodedUiText = {
  /**
   * The file of the text, relative to the repository root, with forward slashes.
   */
  readonly file: string
  /**
   * Where the text stands: a text node, a fixed attribute, or a literal directive.
   */
  readonly where: string
  /**
   * The text itself, trimmed.
   */
  readonly text: string
}

/**
 * The attributes and component props whose fixed text the user reads or hears.
 */
const UI_ATTRIBUTES = new Set([
  'alt',
  'aria-description',
  'aria-label',
  'aria-roledescription',
  'aria-valuetext',
  'field-label',
  'label',
  'placeholder',
  'title',
  'tooltip',
  'whitespace-label',
])

/**
 * The Vue files whose hardcoded UI text is still waiting for its slice of TODO 554.
 *
 * @remarks
 * A slice removes the files it extracted. The guard fails on a hardcoded UI text in a file that is no longer listed,
 * so a new hardcoded label cannot slip into a migrated file. The list must stay empty at the end of TODO 554.
 */
export const PENDING_I18N_FILES = new Set<string>([
  'src/editor/components/DataDirPicker.vue',
  'src/editor/components/ExportMap.vue',
  'src/editor/components/ImportArchive.vue',
  'src/editor/components/ImportMap.vue',
  'src/editor/components/ImportObj.vue',
  'src/editor/components/MapManager.vue',
  'src/editor/components/MapsToOpen.vue',
  'src/editor/components/WidgetPicker.vue',
  'src/editor/components/codeEditor/CodeEditorFooter.vue',
  'src/editor/components/widgets/AnchorControlsWidget/AnchorControlsWidget.vue',
  'src/editor/components/widgets/ClipboardWidget/ClipboardWidget.vue',
  'src/editor/components/widgets/CsgOperationsWidget/CsgOperationsWidget.vue',
  'src/editor/components/widgets/EditSettingsWidget/EditSettingsWidget.vue',
  'src/editor/components/widgets/EntityListWidget/EntityListWidget.vue',
  'src/editor/components/widgets/EntityListWidget/EntityScriptTreeRows.vue',
  'src/editor/components/widgets/EntityListWidget/EntityScriptsModal.vue',
  'src/editor/components/widgets/EntityListWidget/ScriptPanel.vue',
  'src/editor/components/widgets/FaceFlagMapperWidget/FaceFlagMapperWidget.vue',
  'src/editor/components/widgets/FixedViewWidget/FixedViewWidget.vue',
  'src/editor/components/widgets/GroupInspectorWidget/GroupInspectorWidget.vue',
  'src/editor/components/widgets/LightEditorWidget/LightColorPicker.vue',
  'src/editor/components/widgets/LightEditorWidget/LightEditorWidget.vue',
  'src/editor/components/widgets/LightInspectorWidget/LightInspectorWidget.vue',
  'src/editor/components/widgets/LightingControlsWidget/LightingControlsWidget.vue',
  'src/editor/components/widgets/MinimapWidget/MinimapWidget.vue',
  'src/editor/components/widgets/NormalsControlsWidget/NormalsControlsWidget.vue',
  'src/editor/components/widgets/RoomInspectorWidget/RoomInspectorWidget.vue',
  'src/editor/components/widgets/RoomsEditorWidget/ResetSourceDialog.vue',
  'src/editor/components/widgets/RoomsEditorWidget/RoomsEditorWidget.vue',
  'src/editor/components/widgets/RoomsEditorWidget/TexturePicker.vue',
  'src/editor/components/widgets/SelectionInspectorWidget/SelectionInspectorWidget.vue',
  'src/editor/components/widgets/TextureMapperWidget/TextureMapperWidget.vue',
  'src/editor/components/widgets/UndoRedoWidget/UndoRedoWidget.vue',
  'src/editor/components/widgets/UvMapperWidget/UvMapperWidget.vue',
  'src/editor/components/widgets/View3DWidget/View3DWidget.vue',
  'src/editor/components/widgets/shared/InlineNameInput.vue',
])

/**
 * Reads a quoted literal expression of a directive.
 *
 * @param expression The expression source of the directive.
 *
 * @returns The text of the literal, or `undefined` when the expression is dynamic.
 */
function literalTextOf(expression: string | undefined): string | undefined {
  if (expression === undefined) {
    return undefined
  }

  const trimmed = expression.trim()
  const quote = trimmed[0]

  if (quote !== "'" && quote !== '"' && quote !== '`') {
    return undefined
  }

  if (trimmed.at(-1) !== quote || trimmed.includes('${')) {
    return undefined
  }

  return trimmed.slice(1, -1)
}

/**
 * A prop of a template node, as far as the guard reads it.
 */
type TemplateProp = {
  readonly type?: number
  readonly name?: string
  readonly arg?: { readonly content?: string }
  readonly exp?: { readonly content?: string }
  readonly value?: { readonly content?: string }
}

/**
 * A node of the template AST, as far as the guard walks it.
 */
type TemplateNode = {
  readonly type?: number
  readonly content?: string
  readonly children?: unknown[]
  readonly branches?: unknown[]
  readonly props?: readonly TemplateProp[]
}

/**
 * Reads the hardcoded text of the UI props of a template node.
 *
 * @param props The props of the node.
 * @param file The path of the file, for the report.
 *
 * @returns The fixed user-facing attributes and literal directives.
 */
function propHitsOf(props: readonly TemplateProp[] | undefined, file: string): HardcodedUiText[] {
  const hits: HardcodedUiText[] = []

  for (const prop of props ?? []) {
    if (prop.type === 6) {
      const text = (prop.value?.content ?? '').trim()

      if (prop.name !== undefined && UI_ATTRIBUTES.has(prop.name) && /\p{Letter}/u.test(text)) {
        hits.push({ file, where: `attribute ${prop.name}`, text })
      }

      continue
    }

    if (prop.type !== 7) {
      continue
    }

    let attribute = prop.name

    if (prop.name === 'bind') {
      attribute = prop.arg?.content
    }

    const text = literalTextOf(prop.exp?.content)

    if (text !== undefined && attribute !== undefined && UI_ATTRIBUTES.has(attribute) && /\p{Letter}/u.test(text)) {
      hits.push({ file, where: `directive ${attribute}`, text })
    }
  }

  return hits
}

/**
 * Finds the hardcoded, user-facing text of one Vue source.
 *
 * @param source The text of the `.vue` file.
 * @param file The path of the file, for the report.
 *
 * @returns The text nodes, fixed UI attributes and literal UI directives that the template carried.
 */
export function hardcodedUiTextsOfSource(source: string, file: string): HardcodedUiText[] {
  const { descriptor } = parse(source, { filename: file })

  if (descriptor.template === null) {
    return []
  }

  const { ast } = descriptor.template
  const hits: HardcodedUiText[] = []

  if (ast === undefined) {
    return []
  }

  function walk(node: unknown): void {
    if (node === null || typeof node !== 'object') {
      return
    }

    const value = node as TemplateNode

    if (value.type === 2) {
      const text = (value.content ?? '').trim()

      if (/\p{Letter}/u.test(text)) {
        hits.push({ file, where: 'text', text })
      }
    } else if (value.type === 1) {
      hits.push(...propHitsOf(value.props, file))
    }

    for (const child of value.children ?? []) {
      walk(child)
    }

    for (const branch of value.branches ?? []) {
      walk(branch)
    }
  }

  walk(ast)

  return hits
}

/**
 * Finds the hardcoded, user-facing text of every Vue file under `src/editor`.
 *
 * @returns The hits, sorted by file and then by their order in the template.
 */
export async function hardcodedUiTextsOf(): Promise<HardcodedUiText[]> {
  const hits: HardcodedUiText[] = []
  const files: string[] = []

  // the tests run on a lib without Array.fromAsync
  for await (const file of glob('src/editor/**/*.vue')) {
    files.push(file)
  }

  for (const file of files.toSorted()) {
    const source = await readFile(file, 'utf8')

    hits.push(...hardcodedUiTextsOfSource(source, file))
  }

  return hits
}
