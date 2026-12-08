import type { RoomsDefinition, RoomsDocument, RoomsOperation, RoomsTexture } from './types.ts'

/**
 * The signature of a texture of a definition: everything of it the geometry keeps.
 *
 * @param texture The texture of a face.
 *
 * @returns The parts of the texture, as one text.
 */
function textureSignatureOf(texture: RoomsTexture): string {
  const parts = [texture.filename, texture.source, texture.sourcePath ?? '', texture.fitX, texture.fitY, texture.scale]

  return parts.join('|')
}

/**
 * The signature of one operation of a source.
 *
 * @remarks
 * The line of the operation is **not** in it: the same room written on another line builds the same level, and a blank
 * line above it is not a new geometry. The order of the alignments is kept, because two alignments on one axis are
 * applied in the order of the source.
 *
 * @param operation The operation to read.
 *
 * @returns The operation, as one text.
 */
function operationSignatureOf(operation: RoomsOperation): string {
  if (operation.type === 'room' || operation.type === 'room-remove') {
    const { size } = operation

    return `${operation.type} ${size.x} ${size.y} ${size.z} ${operation.definition} ${operation.alignments.join(' ')}`
  }

  if (operation.type === 'light') {
    return `light ${operation.brightness}`
  }

  if (operation.type === 'cursor') {
    return `cursor ${operation.action} ${operation.name}`
  }

  const { offset } = operation

  return `cursor-move ${offset.x} ${offset.y} ${offset.z}`
}

/**
 * Reads the signature of a definition: the textures of its faces, and nothing of its name.
 *
 * @remarks
 * The geometry of a room comes from the faces of its definition: the name of the definition is what the source writes,
 * and two definitions with the same faces build the same room.
 *
 * @param definition The definition to read.
 *
 * @returns The faces of the definition, as one text.
 */
export function definitionSignatureOf(definition: RoomsDefinition): string {
  return [...definition.faces]
    .toSorted(([one], [other]) => {
      return one.localeCompare(other)
    })
    .map(([face, texture]) => {
      return `${face}=${textureSignatureOf(texture)}`
    })
    .join(' ')
}

/**
 * Reads the signature of a document: one text for the sources that build the same level.
 *
 * @remarks
 * The editor rebuilds the level of a source after a pause, and a large level costs a second: a source that reads the
 * same is not a new geometry (2026-12-08, the owner: a press of Enter at the end of a line, a comment, the whitespace of
 * an indentation). The signature is the document with the places of the source left out: the definitions (in the order
 * the source has them), the operations (without their line) and the tile size of the pragma.
 *
 * @param document The document whose level the signature names.
 *
 * @returns The signature, one text for one level.
 */
export function documentSignatureOf(document: RoomsDocument): string {
  const parts: string[] = [`tile:${document.tileSize ?? ''}`]

  for (const [name, definition] of document.definitions) {
    parts.push(`define ${name} { ${definitionSignatureOf(definition)} }`)
  }

  for (const operation of document.operations) {
    parts.push(operationSignatureOf(operation))
  }

  return parts.join('\n')
}
