import { createXoConfig, rules } from '@arx-tools/config'
import tsParser from '@typescript-eslint/parser'
import unusedImports from 'eslint-plugin-unused-imports'
import vueParser from 'vue-eslint-parser'
import type { XoConfigItem } from 'xo'

// the annotation keeps the type portability: without it the inferred type points into the
// `node_modules` of the package, which typescript does not accept
const xoConfig: XoConfigItem[] = [
  ...createXoConfig({
    rootDir: import.meta.dirname,
    // the app sources and the build tooling have their own tsconfigs, the root one is a solution
    // config (`"files": []` + project references), which would leave every type unresolved and turn
    // the no-unsafe-* rules into a false positive generator
    sourceProject: './tsconfig.app.json',
    scriptProject: './tsconfig.node.json',
  }),
  {
    // the flat colors are a data table of the game's textures (1727 entries on one line): prettier would
    // spread it over the file, and the table is read by name, not by eye
    ignores: ['src/generator/flat-colors.json'],
  },
  {
    // The anchor generator is the dependency free plain JS module of the shared generator (the same source
    // as the anchor research). It keeps its own formatting and is checked by its type declarations.
    ignores: ['src/generator/anchor-generator.js'],
  },
  {
    // the storybook of the building blocks: the stories are dev tooling, and the typecheck covers them (the app
    // project includes them). The lint's type-aware parser does not resolve the framework's `Meta`/`StoryObj` types
    // (it reports error typed values on the meta), and the config of the storybook lives outside every tsconfig.
    ignores: ['.storybook/**', '**/*.stories.ts'],
  },
  {
    // the vue block below sets its own parser, and the browser environment does not come along with
    // it, so the dom globals the components use are named here; the two build values are compile
    // time constants the vite config injects (`define`), their type side is in `src/editor/vite-env.d.ts`
    files: ['src/**/*.ts', 'src/**/*.vue'],
    languageOptions: {
      globals: {
        EDITOR_INFO: 'readonly',
        cancelAnimationFrame: 'readonly',
        document: 'readonly',
        window: 'readonly',
        KeyboardEvent: 'readonly',
        Node: 'readonly',
        requestAnimationFrame: 'readonly',
        ResizeObserver: 'readonly',
      },
    },
  },
  {
    // the html ruleset targets documents (meta description, open graph, head order), this file is the
    // shell of a single page application, and its goatcounter snippet has to stay on one line, so
    // prettier can not reformat it either
    ignores: ['index.html'],
  },
  {
    // the wrapper coercion of the coding rules: a template hole takes the value as it is, and anything else asks the
    // value for its own text (`toString`) or compares it. The wrappers coerce everything (`Number(null)` and `Number('')`
    // are `0`), which reads as a value that was there when it was not (2026-11-29, the owner, TODO 111)
    files: ['src/**/*.ts', 'src/**/*.vue'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='String']",
          message:
            'Write the value into a template hole, or call its own toString(): String(x) coerces what it gets (TODO 111).',
        },
        {
          selector: "CallExpression[callee.name='Boolean']",
          message: 'Compare the value explicitly: Boolean(x) coerces what it gets (TODO 111).',
        },
      ],
    },
  },
  {
    plugins: {
      'unused-imports': unusedImports,
    },
    // single file vue components: xo has no vue support, so the parser comes from this repository
    files: ['src/**/*.vue'],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        // the script blocks are typescript, and the type aware rules need the app project
        parser: tsParser,
        // the plain typescript compiler does not accept `.vue` in a tsconfig, only the project
        // service of typescript-eslint can map the components to the app project
        extraFileExtensions: ['.vue'],
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      ...rules,
      // the jsdoc plugin does not recognize the typescript script block of an SFC and would ask for
      // the types inside the tags: the signature carries them
      'jsdoc/require-param-type': 'off',
      'jsdoc/require-returns-type': 'off',
    },
  },
  {
    // the wrapper coercion of the coding rules: a template hole takes the value as it is, and anything else asks the
    // value for its own text (`toString`) or compares it. The wrappers coerce everything (`Number(null)` and `Number('')`
    // are `0`), which reads as a value that was there when it was not (2026-11-29, the owner, TODO 111)
    files: ['src/**/*.ts', 'src/**/*.vue'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='String']",
          message:
            'Write the value into a template hole, or call its own toString(): String(x) coerces what it gets (TODO 111).',
        },
        {
          selector: "CallExpression[callee.name='Boolean']",
          message: 'Compare the value explicitly: Boolean(x) coerces what it gets (TODO 111).',
        },
      ],
    },
  },
  {
    plugins: {
      'unused-imports': unusedImports,
    },
    // the vite config, the playwright config and the scripts are build tooling, they belong to the node
    // project of the tsconfigs
    files: ['vite.config.ts', 'playwright.config.ts', 'scripts/**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './tsconfig.node.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules,
  },
  {
    // a script of the tooling is a command line program: it reads the repository with the synchronous calls of
    // node (there is nothing else to do while it waits), and it ends with the code of what it ran
    files: ['scripts/**/*.ts'],
    rules: {
      'n/no-sync': 'off',
      'unicorn/no-process-exit': 'off',
    },
  },
]

export default xoConfig
