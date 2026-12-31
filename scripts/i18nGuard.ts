import { glob, readFile } from 'node:fs/promises'
import ts from 'typescript'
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
export const PENDING_I18N_FILES = new Set<string>()

/**
 * The long reference texts that stay English for now: the ASL and .rooms documentation tables.
 *
 * @remarks
 * The user interface is translated; these reference descriptions are technical documentation and get their own
 * translation round later. The guard does not enforce them until that round removes them from here.
 */
export const REFERENCE_I18N_FILES = new Set<string>([
  'src/editor/components/PaletteSwatches.vue',
  'src/editor/modules/asl/commandDocs.ts',
  'src/editor/modules/asl/systemVariables.ts',
  'src/editor/modules/roomsDsl/completionChoices.ts',
])

/**
 * The property names whose string values the user reads or hears.
 */
const TS_UI_PROPERTIES = new Set([
  'action',
  'ariaLabel',
  'caption',
  'description',
  'error',
  'heading',
  'hint',
  'label',
  'message',
  'placeholder',
  'reason',
  'summary',
  'text',
  'title',
  'tooltip',
])

/**
 * The variable names whose string values are user-facing messages.
 */
const TS_UI_VARIABLES = new Set([
  'description',
  'error',
  'failure',
  'hint',
  'label',
  'message',
  'note',
  'reason',
  'summary',
  'text',
  'title',
])

/**
 * The functions whose string arguments are user-facing text.
 */
const TS_UI_CALLS = new Set(['diagnosticAtTokenOf', 'report', 'reportProblem', 'symbolPopupOf'])

/**
 * The starts of the technical values the guard leaves alone.
 */
const TECHNICAL_PREFIXES = [
  'http:',
  'https:',
  'data:',
  'rgb(',
  'rgba(',
  'hsl(',
  'hsla(',
  '#',
  '<',
  '>',
  '@',
  '--',
  'var(',
  'calc(',
  'url(',
  'M',
  'uniform ',
  'varying ',
  'attribute ',
  'void ',
  'float ',
  '#ifdef',
  '#include',
  'precision ',
  '__',
]

/**
 * The fragments of a shader or texture name the guard leaves alone.
 */
const TECHNICAL_FRAGMENTS = ['gl_Position', 'gl_FragColor', 'sampler2D', 'vec2', 'vec3', 'vec4', 'texture2D']

/**
 * The extensions of build-time file names the guard leaves alone.
 */
const TECHNICAL_EXTENSIONS = [
  '.bmp',
  '.jpg',
  'jpeg',
  '.png',
  '.tga',
  '.zip',
  '.rar',
  '.7z',
  '.tar',
  '.obj',
  '.mtl',
  '.dlf',
  '.fts',
  '.llf',
  '.ftl',
  '.rooms',
  '.ts',
  '.vue',
  '.js',
  '.json',
]

/**
 * Tells whether a build-time string is a technical value, not a text of the interface.
 *
 * @param text The text to check.
 *
 * @returns True when the text is technical and not translated.
 */
function isTechnicalTextOf(text: string): boolean {
  const value = text.trim()

  if (!/[A-Za-z]{2}/u.test(value) || value.includes('\n') || value.includes('\r')) {
    return true
  }

  if (
    TECHNICAL_PREFIXES.some((prefix) => {
      return value.startsWith(prefix)
    })
  ) {
    return true
  }

  if (
    TECHNICAL_FRAGMENTS.some((fragment) => {
      return value.includes(fragment)
    })
  ) {
    return true
  }

  if (
    TECHNICAL_EXTENSIONS.some((extension) => {
      return value.toLowerCase().endsWith(extension)
    })
  ) {
    return true
  }

  const first = value.charAt(0)

  if (!value.includes(' ') && first === first.toLowerCase()) {
    return true
  }

  if (value.includes(' ')) {
    return false
  }

  return first !== first.toUpperCase()
}

/**
 * The text of a string or template literal, with the holes of the template as `{p0}`, `{p1}`.
 *
 * @param node The AST node to read.
 * @returns The text, or `undefined` when the node is not a literal.
 */
function literalTextOfTypeScript(node: ts.Node | undefined): string | undefined {
  if (node === undefined) {
    return undefined
  }

  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text
  }

  if (ts.isTemplateExpression(node)) {
    return (
      node.head.text +
      node.templateSpans
        .map((span, index) => {
          return `{p${index}}${span.literal.text}`
        })
        .join('')
    )
  }

  return undefined
}

/**
 * Finds the hardcoded UI text of a TypeScript source.
 *
 * @param source The TypeScript source, or the script block of a `.vue` file.
 * @param file The path of the file, for the report.
 *
 * @returns The text literals that the common UI shapes still carry.
 */
export function hardcodedUiTextsOfTypeScript(source: string, file: string): HardcodedUiText[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const hits: HardcodedUiText[] = []

  function push(node: ts.Node, where: string): void {
    const text = literalTextOfTypeScript(node)

    if (text !== undefined && !isTechnicalTextOf(text)) {
      hits.push({ file, where: `script ${where}`, text: text.trim() })
    }
  }

  // the guard reads the UI shapes of one file in one walk
  // eslint-disable-next-line complexity
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isImportEqualsDeclaration(node)) {
      return
    }

    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && TS_UI_PROPERTIES.has(node.name.text)) {
      push(node.initializer, `property ${node.name.text}`)
    }

    if (ts.isReturnStatement(node) && node.expression !== undefined) {
      push(node.expression, 'return')
    }

    if (
      ts.isThrowStatement(node) &&
      ts.isNewExpression(node.expression) &&
      node.expression.arguments !== undefined &&
      node.expression.arguments.length > 0
    ) {
      push(node.expression.arguments[0], 'throw')
    }

    if (ts.isCallExpression(node)) {
      let name: string | undefined

      if (ts.isIdentifier(node.expression)) {
        name = node.expression.text
      }

      if (name !== undefined && TS_UI_CALLS.has(name)) {
        for (const argument of node.arguments) {
          push(argument, `call ${name}`)
        }
      }
    }

    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      TS_UI_VARIABLES.has(node.name.text) &&
      node.initializer !== undefined
    ) {
      push(node.initializer, 'assignment')
    }

    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left) &&
      TS_UI_VARIABLES.has(node.left.text)
    ) {
      push(node.right, 'assignment')
    }

    ts.forEachChild(node, visit)
  }

  visit(sf)

  return hits
}

/**
 * Finds the hardcoded UI text of the TypeScript modules and the script blocks of the Vue files.
 *
 * @returns The hits outside the reference documentation.
 */
export async function hardcodedUiTextsOfScripts(): Promise<HardcodedUiText[]> {
  const hits: HardcodedUiText[] = []
  const files: string[] = []

  // the tests run on a lib without Array.fromAsync
  for await (const file of glob('src/editor/**/*.{ts,vue}')) {
    files.push(file)
  }

  for (const file of files.toSorted()) {
    if (
      file.endsWith('.d.ts') ||
      file.endsWith('.stories.ts') ||
      file.includes('/messages/') ||
      file.includes('/modules/i18n/') ||
      REFERENCE_I18N_FILES.has(file)
    ) {
      continue
    }

    const source = await readFile(file, 'utf8')

    if (file.endsWith('.ts')) {
      hits.push(...hardcodedUiTextsOfTypeScript(source, file))
    } else {
      const { descriptor } = parse(source, { filename: file })

      for (const [index, block] of [descriptor.script, descriptor.scriptSetup].entries()) {
        if (block !== null && block !== undefined) {
          hits.push(...hardcodedUiTextsOfTypeScript(block.content, `${file}#${index}`))
        }
      }
    }
  }

  return hits
}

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
