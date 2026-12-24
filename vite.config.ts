import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ServerResponse } from 'node:http'
import vue from '@vitejs/plugin-vue'
import { config as loadEnv } from 'dotenv'
import { defineConfig, type Plugin } from 'vite'

/**
 * Where the levels of the game live in the `pkware-test-files` repository.
 */
const LEVELS_REMOTE_BASE = 'https://raw.githubusercontent.com/arx-tools/pkware-test-files/main'

/**
 * Where the levels of the game are downloaded from, when the machine has no checkout of the repository.
 *
 * @remarks
 * The folder is a **cache**: a level is downloaded once, and the file is served from here from then on — by the browser
 * tests of a run, and by the next run of the same machine or of the ci (the workflow keeps this folder between two
 * runs). It lives under `node_modules/`, so it is never committed and `npm ci` may take it away.
 */
const LEVELS_CACHE_DIR = 'node_modules/.cache/arx-levels'

/**
 * The route the packed level files of the game are read from, on the development server.
 *
 * @remarks
 * The **e2e** reads the levels a spec opens from here: the fixture data dir of a run (`tests/e2e/support/levelFixture.ts`)
 * downloads the three files of a level once, and no spec touches the network (2026-11-14, the owner: *„legyen cache,
 * hogy a CI/CD is gyorsabb legyen"*). A level of the game is a map of the data dir, and the fixture is the folder that
 * holds it (2026-11-23, the owner: the `fromOriginalArxLevel` parameter of the old api is gone).
 *
 * The route serves them in three steps: the checkout of the repository next to this one (`../pkware-test-files`, a clone
 * of it beside the editor), the cache under `node_modules/`, and — the first time a level is asked on a machine without
 * either — the repository itself, whose answer is written into the cache. A shipped editor has no server behind it, and
 * no level to download: it opens the levels of the data directory only.
 *
 * The route takes a path of three pieces (`arx-fatalis/level8/level8.dlf`): no piece may climb out of the folder, and
 * only a machine of the server may ask (the same rule as the routes of the zip and the data directory).
 *
 * @returns The plugin that adds the route to the server.
 */
function localLevelRoute(): Plugin {
  return {
    name: 'arx-local-levels',
    apply: 'serve',
    configureServer(server): void {
      const editorDir = fileURLToPath(new URL('.', import.meta.url))
      const checkout = resolve(editorDir, '..', 'pkware-test-files')
      const cache = resolve(editorDir, LEVELS_CACHE_DIR)

      /**
       * Sends a file of the disk as the answer of the route.
       *
       * @param path The file to send.
       * @param response The answer of the route.
       */
      function sendFile(path: string, response: ServerResponse): void {
        response.setHeader('Content-Type', 'application/octet-stream')
        // the file of a level of the game never changes: the browser may keep it for a day
        response.setHeader('Cache-Control', 'public, max-age=86400')
        createReadStream(path)
          .on('error', () => {
            response.statusCode = 404
            response.end(`No such file: ${path}`)
          })
          .pipe(response)
      }

      /**
       * Tells whether a file of the disk exists.
       *
       * @param path The file to look at.
       *
       * @returns True when the path is a file.
       */
      async function isFileOf(path: string): Promise<boolean> {
        try {
          const found = await stat(path)

          return found.isFile()
        } catch {
          return false
        }
      }

      server.middlewares.use('/__local-levels', (request, response) => {
        const address = request.socket.remoteAddress ?? ''
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)
        const requested = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
        const parts = requested.split('/').filter((part) => {
          return part !== '' && part !== '.' && part !== '..'
        })

        if (!local) {
          response.statusCode = 403
          response.end('The local levels route is for the machine of the server.')

          return
        }

        if (parts.length !== 3) {
          response.statusCode = 400
          response.end('The local levels route serves a folder, a level and a file: arx-fatalis/level8/level8.dlf')

          return
        }

        const relative = parts.join('/')
        const inCheckout = resolve(checkout, relative)
        const inCache = resolve(cache, relative)

        void (async (): Promise<void> => {
          if (await isFileOf(inCheckout)) {
            sendFile(inCheckout, response)

            return
          }

          if (await isFileOf(inCache)) {
            sendFile(inCache, response)

            return
          }

          try {
            const answer = await fetch(`${LEVELS_REMOTE_BASE}/${relative}`)

            if (!answer.ok) {
              response.statusCode = 404
              response.end(`The repository has no ${relative}: ${String(answer.status)}`)

              return
            }

            const bytes = Buffer.from(await answer.arrayBuffer())

            await mkdir(dirname(inCache), { recursive: true })
            await writeFile(inCache, bytes)

            response.setHeader('Content-Type', 'application/octet-stream')
            response.setHeader('Cache-Control', 'public, max-age=86400')
            response.end(bytes)
          } catch (error) {
            response.statusCode = 502
            response.end(`The level could not be downloaded: ${String(error)}`)
          }
        })()
      })
    },
  }
}

/**
 * The extensions of an archive a level can come in.
 *
 * @remarks
 * The ZIP is read by JSZip and the rest by libarchive.js; the extension here is only what the development route of a
 * local file serves and what the file picker offers. The reader decides by the magic bytes, so a renamed archive works
 * too.
 */
const ARCHIVE_EXTENSIONS = ['.zip', '.rar', '.7z', '.tar', '.tgz', '.gz'] as const

/**
 * The route the page asks an archive of the disk from, on the development server.
 *
 * @remarks
 * The browser can not read a `file://` url of a page served over http, so `?fromZip=file:///…` (or a plain path)
 * can not be fetched by the editor itself. The development server can read the disk, so it serves the file: the
 * editor asks for it here, and the response is the bytes of the archive.
 *
 * It is a **development** route (`apply: 'serve'`): the shipped editor has no server behind it, and an archive of the
 * disk is chosen there in the picker of the header. It only answers a request of the machine it runs on and only a
 * file with an archive extension, so a server bound to a network address does not become a file reader.
 *
 * @returns The plugin that adds the route to the server.
 */
function localZipRoute(): Plugin {
  return {
    name: 'arx-local-zip',
    apply: 'serve',
    configureServer(server): void {
      server.middlewares.use('/__local-zip', (request, response) => {
        const address = request.socket.remoteAddress ?? ''
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)
        const requested = new URL(request.url ?? '/', 'http://localhost').searchParams.get('path') ?? ''
        const lower = requested.toLowerCase()

        if (!local) {
          response.statusCode = 403
          response.end('The local archive route is for the machine of the server.')

          return
        }

        if (
          ARCHIVE_EXTENSIONS.every((extension) => {
            return !lower.endsWith(extension)
          })
        ) {
          response.statusCode = 400
          response.end('The local archive route serves .zip, .rar, .7z and .tar files.')

          return
        }

        response.setHeader('Content-Type', 'application/octet-stream')
        createReadStream(requested)
          .on('error', () => {
            response.statusCode = 404
            response.end(`No such file: ${requested}`)
          })
          .pipe(response)
      })
    },
  }
}

/**
 * The files libarchive.js needs, by their names in its package.
 */
const LIBARCHIVE_FILES = ['worker-bundle.js', 'libarchive.wasm'] as const

/**
 * Serves and copies the worker and the WebAssembly binary of libarchive.js.
 *
 * @remarks
 * The library keeps its worker and its wasm module beside each other, and the worker loads the wasm by its own URL; the
 * two files can not be bundled like the JavaScript. The development server serves them under the base of the editor,
 * and the build copies them beside the output, so `Archive.init` finds them at `libarchive/worker-bundle.js`. They are
 * only fetched when a RAR, 7z or TAR archive is opened; a ZIP never loads them.
 *
 * @returns The plugin that serves and copies the files.
 */
function libArchiveAssets(): Plugin {
  const source = fileURLToPath(new URL('node_modules/libarchive.js/dist/', import.meta.url))
  let output = 'dist'

  return {
    name: 'arx-libarchive-assets',
    configResolved(config): void {
      output = resolve(config.root, config.build.outDir)
    },
    configureServer(server): void {
      server.middlewares.use((request, response, next) => {
        const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
        const under = path.startsWith('/editor/libarchive/') || path.startsWith('/libarchive/')

        if (!under) {
          next()

          return
        }

        const name = LIBARCHIVE_FILES.find((candidate) => {
          return path.endsWith(`/${candidate}`)
        })

        if (name === undefined) {
          next()

          return
        }

        void readFile(join(source, name))
          .then((bytes) => {
            let contentType = 'text/javascript'

            if (name.endsWith('.wasm')) {
              contentType = 'application/wasm'
            }

            response.setHeader('Content-Type', contentType)
            response.setHeader('Cache-Control', 'public, max-age=300')
            response.end(bytes)
          })
          .catch(() => {
            response.statusCode = 404
            response.end(`No such file: ${name}`)
          })
      })
    },
    async closeBundle(): Promise<void> {
      const target = join(output, 'libarchive')

      await mkdir(target, { recursive: true })

      for (const name of LIBARCHIVE_FILES) {
        await copyFile(join(source, name), join(target, name))
      }
    },
  }
}

/**
 * The extensions a texture of the game may have.
 *
 * @remarks
 * A level names its textures the way the game reads them, which is usually with the extension, but not always: a
 * container may say `[glass]_windows2` while the file is `[glass]_windows2.jpg`.
 */
const TEXTURE_EXTENSIONS = ['', '.jpg', '.bmp', '.png', '.jpeg'] as const

/**
 * The extension a texture name may carry, though the file of the game has another one.
 *
 * @remarks
 * The game is of a windows that reads a texture by its stem: level 8 names `[stone]_human_castle_wall1.bmp`, and the
 * file of the game is a `.jpg`. The stem is what the folder is matched against.
 */
const EXTENSION_END = /\.(?:jpe?g|bmp|png|tga)$/iu

/**
 * Reads the name of a texture without its extension.
 *
 * @param name The name a level gives its texture.
 *
 * @returns The name without an image extension at its end.
 */
function stemOf(name: string): string {
  return name.replace(EXTENSION_END, '')
}

/**
 * The shapes a data directory may keep a file in.
 *
 * @remarks
 * A copy of the game's data may have the dlf and the llf of a level in `graph/levels`, and the scene (`fast.fts`) in
 * `game/graph/levels`: a file is tried in the folder itself first, then under `game/`.
 */
const DATA_PREFIXES = ['', 'game/'] as const

/**
 * The folder of the interactive entity models and scripts, inside the data directory.
 */
const INTERACTIVE_FOLDER = 'graph/obj3d/interactive'

/**
 * The content type of a file, by its extension.
 *
 * @param path The path of the file.
 *
 * @returns The type the browser reads the file as.
 */
function contentTypeOf(path: string): string {
  const extension = extname(path).toLowerCase()

  if (extension === '.jpg' || extension === '.jpeg') {
    return 'image/jpeg'
  }

  if (extension === '.png') {
    return 'image/png'
  }

  if (extension === '.bmp') {
    return 'image/bmp'
  }

  if (extension === '.zip') {
    return 'application/zip'
  }

  return 'application/octet-stream'
}

/**
 * One entry of a folder: its path and whether it is a folder of its own.
 */
interface FolderEntry {
  /**
   * The path of the entry.
   */
  readonly path: string
  /**
   * Whether the entry is a folder (the walk of a path needs the folders too).
   */
  readonly directory: boolean
}

/**
 * The folder listings, by the folder: a folder is listed once, the game's textures are in one folder and the page asks
 * for a texture of it many times.
 */
const listings = new Map<string, Map<string, FolderEntry>>()

/**
 * Lists the entries of a folder, by their name in lower case.
 *
 * @param folder The folder to list.
 *
 * @returns The path of every entry, keyed by the name in lower case.
 */
async function listingOf(folder: string): Promise<Map<string, FolderEntry>> {
  const cached = listings.get(folder)

  if (cached !== undefined) {
    return cached
  }

  const entries = await readdir(folder, { withFileTypes: true })
  const found = new Map<string, FolderEntry>()

  for (const entry of entries) {
    found.set(entry.name.toLowerCase(), { path: join(folder, entry.name), directory: entry.isDirectory() })
  }

  listings.set(folder, found)

  return found
}

/**
 * Finds a file of the data directory, the way the game finds it.
 *
 * @remarks
 * The game is of a windows that does not care about case, the folders of a linux do, and a copy of the data may keep a
 * path in a case of its own (`GAME/GRAPH/Levels/Level2/fast.fts` beside `graph/levels/level2`). Every **segment** of the
 * path is therefore matched against the listing of its parent in lower case, so a level folder is found whatever its
 * case is.
 *
 * @param root The folder of the data directory.
 * @param path The path inside it, like `game/graph/levels/level2/fast.fts`.
 *
 * @returns The path of the file on the disk, or `undefined` when the folder has no such file.
 */
async function resolveInDataDir(root: string, path: string): Promise<FolderEntry | undefined> {
  let current = root
  const segments = path.split('/').filter((segment) => {
    return segment !== ''
  })

  for (const segment of segments) {
    let entries: Map<string, FolderEntry>

    try {
      entries = await listingOf(current)
    } catch {
      return undefined
    }

    const found = entries.get(segment.toLowerCase())

    if (found === undefined) {
      return undefined
    }

    current = found.path
  }

  // the entry of the last segment: a file or a folder, the caller knows which one it wants
  try {
    const entries = await listingOf(dirname(current))
    const last = entries.get(basename(current).toLowerCase())

    return last ?? { path: current, directory: false }
  } catch {
    return { path: current, directory: false }
  }
}

/**
 * Finds a file of the data directory.
 *
 * @param root The folder of the data directory.
 * @param path The path inside it, like `game/graph/levels/level2/fast.fts`.
 *
 * @returns The path of the file on the disk, or `undefined` when the folder has no such file.
 */
async function fileInDataDir(root: string, path: string): Promise<string | undefined> {
  const found = await resolveInDataDir(root, path)

  if (found === undefined || found.directory) {
    return undefined
  }

  return found.path
}

/**
 * Finds a file of a level folder, in either shape of the data directory.
 *
 * @param root The folder of the data directory.
 * @param path The path inside the level folder, like `level8/fast.fts`.
 *
 * @returns The path of the file on the disk, or `undefined` when neither shape has it.
 */
async function levelInDataDir(root: string, path: string): Promise<string | undefined> {
  for (const prefix of DATA_PREFIXES) {
    const found = await fileInDataDir(root, `${prefix}graph/levels/${path}`)

    if (found !== undefined) {
      return found
    }
  }

  return undefined
}

/**
 * Lists the level folders of a data directory.
 *
 * @remarks
 * The folders are named after the numbers of the levels, and a level is the folder that has the three files of it: the
 * scene (`fast.fts`), the dlf and the llf. The page asks for this **once**, instead of asking for the three files of
 * thirty levels (a console full of 404s, and a round of requests for every miss).
 *
 * @param root The folder of the data directory.
 *
 * @returns The numbers of the levels the folder has, in order.
 */
async function levelNumbersOf(root: string): Promise<number[]> {
  const numbers = new Set<number>()
  const names = new Set<string>()

  // the names of the level folders, from the two shapes the game's data may keep them in
  for (const prefix of DATA_PREFIXES) {
    const levelsFolder = await resolveInDataDir(root, `${prefix}graph/levels`)

    if (levelsFolder?.directory !== true) {
      continue
    }

    try {
      for (const entry of await readdir(levelsFolder.path, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          names.add(entry.name)
        }
      }
    } catch {
      // a folder that can not be read has no levels
    }
  }

  for (const name of names) {
    const digits = /^level(?<number>\d+)$/iu.exec(name)?.groups?.number

    if (digits === undefined) {
      continue
    }

    const number = Number(digits)

    // the three files of a level may sit in **two** folders (the dlf and the llf beside the map, the scene under
    // `game/`), so **each file** is looked for in both shapes
    const [fts, dlf, llf] = await Promise.all([
      levelInDataDir(root, `${name}/fast.fts`),
      levelInDataDir(root, `${name}/level${String(number)}.dlf`),
      levelInDataDir(root, `${name}/level${String(number)}.llf`),
    ])

    if (fts !== undefined && dlf !== undefined && llf !== undefined) {
      numbers.add(number)
    }
  }

  return [...numbers].toSorted((left, right) => {
    return left - right
  })
}

/**
 * The lists of the textures of the data directories, by the folder: a list is a walk of a few thousand files, and the
 * page asks for it once per folder.
 */
const textureListings = new Map<string, string[]>()

/**
 * Lists the image files of a data directory.
 *
 * @remarks
 * The texture list of the editor shows every texture a face can be painted with, and the game's are the files of
 * `graph/obj3d/textures`. The page can not walk a folder of the disk, so the route answers with the names a level calls
 * them: relative to the texture folder, with the subfolders of the game (`spells/`, `refinement/`) in the path
 * (`spells/fire.bmp`).
 *
 * @param root The folder of the data directory.
 *
 * @returns The names of the texture files, in order.
 */
async function textureNamesOf(root: string): Promise<string[]> {
  const cached = textureListings.get(root)

  if (cached !== undefined) {
    return cached
  }

  const names = new Set<string>()

  for (const prefix of DATA_PREFIXES) {
    const folder = await resolveInDataDir(root, `${prefix}graph/obj3d/textures`)

    if (folder?.directory !== true) {
      continue
    }

    try {
      for (const entry of await readdir(folder.path, { recursive: true })) {
        if (!EXTENSION_END.test(entry)) {
          continue
        }

        // the walk gives the path of the platform: the page reads the names of the game, with slashes
        names.add(entry.split(sep).join('/'))
      }
    } catch {
      // a folder that can not be read has no textures
    }
  }

  const listed = [...names].toSorted()

  textureListings.set(root, listed)

  return listed
}

/**
 * The interactive trees of the data directories, by the folder: a tree is a walk of a few thousand files, and the
 * page asks for it once per folder.
 */
const interactiveListings = new Map<
  string,
  { readonly folders: readonly string[]; readonly scripts: readonly string[]; readonly models: readonly string[] }
>()

/**
 * Lists every folder, every ASL script and every FTL model of the interactive tree of a data directory.
 *
 * @remarks
 * The paths are relative to `graph/obj3d/interactive` and in lower case, the way the game's files are keyed and the
 * entity inspector draws the folders (TODO 484). Every folder is kept, even one with no script, so a model folder with
 * a missing script still has its node.
 *
 * @param root The folder of the data directory.
 *
 * @returns The folders, scripts and models, in order.
 */
async function entityScriptEntriesOf(root: string): Promise<{
  readonly folders: readonly string[]
  readonly scripts: readonly string[]
  readonly models: readonly string[]
}> {
  const cached = interactiveListings.get(root)

  if (cached !== undefined) {
    return cached
  }

  const folders = new Set<string>()
  const scripts = new Set<string>()
  const models = new Set<string>()

  /**
   * Walks one folder of the interactive tree.
   *
   * @param folder The folder on the disk.
   * @param relative The path of the folder inside the interactive tree.
   */
  async function walk(folder: string, relative: string): Promise<void> {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = `${relative}${entry.name}`.toLowerCase()

      if (entry.isDirectory()) {
        folders.add(path)
        await walk(join(folder, entry.name), `${path}/`)

        continue
      }

      if (entry.name.toLowerCase().endsWith('.asl')) {
        scripts.add(path)
      } else if (entry.name.toLowerCase().endsWith('.ftl')) {
        models.add(path)
      }
    }
  }

  for (const prefix of DATA_PREFIXES) {
    const interactive = await resolveInDataDir(root, `${prefix}${INTERACTIVE_FOLDER}`)

    if (interactive?.directory !== true) {
      continue
    }

    try {
      await walk(interactive.path, '')
    } catch {
      // a folder that can not be read has no scripts
    }
  }

  const listed = {
    folders: [...folders].toSorted(),
    scripts: [...scripts].toSorted(),
    models: [...models].toSorted(),
  }

  interactiveListings.set(root, listed)

  return listed
}

/**
 * The route the page reads the **data directory of the game** from, on the development server.
 *
 * @remarks
 * A zip of a level carries the textures the author added, and not the ones of the game itself; the level files of the
 * original levels are not in the editor either. All of them are on the disk of the developer, and the page can not read
 * the disk, so the development server serves one file of one folder (`?dataDir=/home/lali/arx/arx-data`).
 *
 * The route is a **development** one (`apply: 'serve'`), answers the machine it runs on only, and only reads a file
 * **inside** the folder it is given: a server bound to a network address does not become a reader of the whole disk.
 * The scene of a level and its other files may sit in two places (`graph/` and `game/graph/`), and a texture may be
 * named without its extension, so both are tried before the answer is a 404.
 *
 * @returns The plugin that adds the route to the server.
 */
function localDataRoute(): Plugin {
  return {
    name: 'arx-local-data',
    apply: 'serve',
    configureServer(server): void {
      server.middlewares.use('/__local-data', (request, response) => {
        const address = request.socket.remoteAddress ?? ''
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)
        const params = new URL(request.url ?? '/', 'http://localhost').searchParams
        const root = resolve(params.get('root') ?? '')
        const requested = params.get('path') ?? ''

        if (!local) {
          response.statusCode = 403
          response.end('The local data route is for the machine of the server.')

          return
        }

        if (params.get('root') === null) {
          response.statusCode = 400
          response.end('The local data route needs a root.')

          return
        }

        // the textures of the folder, once: the texture list of the editor shows them all
        if (requested === 'textures') {
          void (async (): Promise<void> => {
            const textures = await textureNamesOf(root)

            response.setHeader('Content-Type', 'application/json')
            response.end(JSON.stringify({ textures }))
          })()

          return
        }

        // the levels of the folder, once: the page lists the maps of the header with it
        if (requested === 'levels') {
          void (async (): Promise<void> => {
            const levels = await levelNumbersOf(root)

            response.setHeader('Content-Type', 'application/json')
            response.end(JSON.stringify({ levels }))
          })()

          return
        }

        // the interactive tree of the game, once: the entity inspector lists every folder and script of it
        if (requested === 'entity-scripts') {
          void (async (): Promise<void> => {
            const entries = await entityScriptEntriesOf(root)

            response.setHeader('Content-Type', 'application/json')
            response.end(JSON.stringify(entries))
          })()

          return
        }

        if (requested === '') {
          response.statusCode = 400
          response.end('The local data route needs a path.')

          return
        }

        void (async (): Promise<void> => {
          // a file that carries its own extension (a model like an FTL) is served as it is: the walk below is for the
          // textures, whose name may miss the extension or carry another one
          for (const prefix of DATA_PREFIXES) {
            const exact = await fileInDataDir(root, `${prefix}${requested}`)

            if (exact === undefined) {
              continue
            }

            try {
              const bytes = await readFile(exact)

              response.setHeader('Content-Type', contentTypeOf(exact))
              response.end(bytes)

              return
            } catch {
              // the next shape
            }
          }

          // the folder is matched against the stem of the name, with the extensions the game may have
          const folder = dirname(requested)
          const stem = stemOf(basename(requested))
          const names = TEXTURE_EXTENSIONS.map((extension) => {
            return `${stem}${extension}`
          })

          for (const prefix of DATA_PREFIXES) {
            for (const name of names) {
              const found = await fileInDataDir(root, `${prefix}${folder}/${name}`)

              if (found === undefined) {
                continue
              }

              try {
                const bytes = await readFile(found)

                response.setHeader('Content-Type', contentTypeOf(found))
                response.end(bytes)

                return
              } catch {
                // the next shape, or the next extension
              }
            }
          }

          response.statusCode = 404
          response.end(`No file ${requested} in ${root}`)
        })()
      })
    },
  }
}

/**
 * The commit of this build.
 *
 * The commit is only known in the release workflow (it sets GITHUB_SHA), a local build says "local".
 *
 * @returns The first seven characters of the commit, or `local`.
 */
function commitOf(): string {
  return process.env.GITHUB_SHA?.slice(0, 7) ?? 'local'
}

/**
 * The day this build was made.
 *
 * @returns The date as an ISO day (`2026-11-12`).
 */
function builtAtOf(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * The version, the commit and the build date of this build, so the deployed editor can be told apart
 * from an older one.
 *
 * @param version The version of `package.json`.
 *
 * @returns The one line build info the shell header shows.
 */
export default defineConfig(async () => {
  // the ports live in `.env`, next to this config (`.env.sample` documents them, and the defaults below are
  // the same numbers, so a clone without a `.env` works too)
  loadEnv({ path: fileURLToPath(new URL('.env', import.meta.url)) })

  const packageJson = JSON.parse(await readFile(new URL('package.json', import.meta.url), 'utf8')) as {
    name: string
    version: string
    homepage: string
  }

  return {
    // The editor is served from https://arx-tools.github.io/editor/ - the website copies the
    // whole content of dist/ into its public/editor/ folder. The asset paths have to start with
    // /editor/, and the hashed file names of the assets make the browser fetch a new one after
    // every build without any ?v= suffix.
    base: '/editor/',
    plugins: [vue(), localZipRoute(), localDataRoute(), localLevelRoute(), libArchiveAssets()],
    build: {
      // the level, the dock, vue and three in one chunk is a megabyte the browser takes in one piece, and
      // every deploy of the editor makes it download the level code again. The split below does not make
      // the first load smaller (the same code is in it, measured: 4 chunks, 978 KB, 265 KB gzip), it makes
      // the pieces cacheable: a deploy that touches only the editor's own code leaves the two vendor chunks
      // in the browser's cache. The biggest piece is three itself (579 KB), hence the raised limit
      chunkSizeWarningLimit: 600,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'three', test: /node_modules[/\\](?:three|three-mesh-bvh)[/\\]/ },
              { name: 'libarchive', test: /node_modules[/\\]libarchive\.js[/\\]/ },
              { name: 'vendor', test: /node_modules[/\\]/ },
            ],
          },
        },
      },
    },
    server: {
      // the port belongs to this project (see `.env`), and it is not a suggestion: a taken port has to fail,
      // a quiet move to the next one would hide the collision the port is there to avoid
      port: Number(process.env.DEV_PORT ?? 5556),
      strictPort: true,
      // the hot module replacement is off: the page is refreshed for a new feature, and a module the HMR keeps
      // stale (the export that wrote the old palette) costs more than the refresh
      hmr: false,
    },
    clearScreen: false,
    define: {
      // the header of the shell renders it, so it is a compile time constant instead of a
      // placeholder in index.html (the header is a vue component, the html can not reach into it)
      // the same build, in the shape the manifest of an export carries: which build of which program
      // wrote the archive, and where its code lives
      EDITOR_INFO: JSON.stringify({
        name: packageJson.name,
        version: packageJson.version,
        commit: commitOf(),
        builtAt: builtAtOf(),
        url: packageJson.homepage,
      }),
    },
  }
})
