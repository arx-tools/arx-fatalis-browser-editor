/**
 * A material of an MTL file, read from the commands the editor understands.
 */
export type MtlMaterial = {
  /**
   * The name the OBJ names the material with.
   */
  readonly name: string
  /**
   * The file of the diffuse texture, when the material names one.
   */
  readonly textureName?: string
}

/**
 * The lines of an OBJ or MTL file, with the line continuations joined.
 *
 * @param raw The text of the file.
 *
 * @returns The lines, without the comments and the empty ones.
 */
function linesOf(raw: string): string[] {
  const lines: string[] = []

  for (const line of raw.replaceAll(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const trimmed = line.trim()

    if (trimmed === '' || trimmed.startsWith('#')) {
      continue
    }

    lines.push(trimmed)
  }

  return lines
}

/**
 * Reads the names of the material libraries an OBJ file names.
 *
 * @param raw The text of the OBJ file.
 *
 * @returns The paths of the `mtllib` lines, in the order of the file.
 */
export function mtllibsOfObj(raw: string): string[] {
  const names: string[] = []

  for (const line of linesOf(raw)) {
    const [command, ...rest] = line.split(/\s+/)

    if (command === 'mtllib') {
      const name = rest.join(' ').trim()

      if (name !== '') {
        names.push(name)
      }
    }
  }

  return names
}

/**
 * The file name of a path of an OBJ or MTL file.
 *
 * @param path The path, with either slash or backslash.
 *
 * @returns The last part of the path.
 */
export function fileNameOfPath(path: string): string {
  return path.split(/[/\\]/u).at(-1) ?? path
}

/**
 * The texture a `map_Kd` line names.
 *
 * @param raw The rest of the line.
 *
 * @returns The texture path, or `undefined` when the line is empty.
 */
function textureOfMapKd(raw: string): string | undefined {
  const path = raw.trim().replace(/^"(?<path>.*)"$/u, '$<path>')

  if (path === '') {
    return undefined
  }

  // a map line may carry options before the file: the last word is the path then
  if (path.startsWith('-')) {
    return path.split(/\s+/u).at(-1)
  }

  return path
}

/**
 * Reads the materials of an MTL file.
 *
 * @remarks
 * The editor reads the name of the material and the diffuse texture (`map_Kd`), which is what a face of the OBJ needs to
 * draw with the material's picture. The other commands of the MTL (the colors, the shininess, the flags) stay out for
 * now.
 *
 * @param raw The text of the MTL file.
 *
 * @returns The materials, by their name.
 */
export function parseMtl(raw: string): Map<string, MtlMaterial> {
  const materials = new Map<string, MtlMaterial>()
  let current: { name: string; textureName?: string } | undefined

  function remember(): void {
    if (current !== undefined) {
      materials.set(current.name, { name: current.name, textureName: current.textureName })
    }
  }

  for (const line of linesOf(raw)) {
    const [command, ...rest] = line.split(/\s+/)

    if (command === 'newmtl') {
      remember()
      current = { name: rest.join(' ').trim() }

      continue
    }

    if (command === 'map_Kd' && current !== undefined) {
      const textureName = textureOfMapKd(rest.join(' '))

      if (textureName !== undefined) {
        current = { ...current, textureName }
      }
    }
  }

  remember()

  return materials
}
