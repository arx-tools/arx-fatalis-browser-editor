import { t as tr } from '../i18n/i18n.ts'
import { TEXTURE_GROUPS, type TextureGroup } from './search.ts'
import { textureGroupOfName } from './textureCatalog.ts'

/**
 * Reads the group of a texture, by its name.
 */
export type TextureGroupReader = (name: string) => TextureListSource | undefined

/**
 * The group a texture of a list belongs to: the three of the texture filter, and `missing` for a name no source of the
 * editor has.
 *
 * @remarks
 * A list of textures (the selection inspector, the clipboard inspector) shows the textures under the caption of their
 * source, so a texture the level names but no source has is worth a look of its own: it draws with the placeholder.
 */
export type TextureListSource = TextureGroup | 'missing'

/**
 * The order the groups of a list are shown in.
 *
 * @remarks
 * The order of the filter first (the game's materials, the game's items, the level's own), and the missing ones last:
 * a list keeps its place while the textures of a copy move from one group to another (2026-11-26, the owner).
 */
export const TEXTURE_LIST_ORDER: readonly TextureListSource[] = ['arx-materials', 'arx-items', 'custom', 'missing']

/**
 * One texture of a list, with how many faces draw with it.
 */
export type ListedTexture = {
  /**
   * How many faces of the list draw with it.
   */
  readonly count: number
  /**
   * The name the level calls the texture.
   */
  readonly name: string
}

/**
 * The textures of a list that come from one source.
 */
export type TextureListGroup = {
  /**
   * How many faces the group has.
   */
  readonly faces: number
  /**
   * The caption of the group, like `Arx Fatalis materials`.
   */
  readonly label: string
  /**
   * Where the textures come from.
   */
  readonly source: TextureListSource
  /**
   * The textures of the group, in the order the list gave them.
   */
  readonly textures: readonly ListedTexture[]
}

/**
 * The caption of a group of a list.
 *
 * @remarks
 * The three groups of the filter have their caption in {@link TEXTURE_GROUPS}, so a list and the filter name a source the
 * same way; a texture no source has is `Missing`.
 *
 * @param source The group of the list.
 *
 * @returns The caption of the group.
 */
export function textureListLabelOf(source: TextureListSource): string {
  if (source === 'missing') {
    return tr('ui.modules.textures.textureGroups.missing')
  }

  for (const group of TEXTURE_GROUPS) {
    if (group.value === source) {
      return group.label
    }
  }

  return source
}

/**
 * Groups the textures of a list by where they come from.
 *
 * @remarks
 * The groups come in {@link TEXTURE_LIST_ORDER}, and a group the list has no texture of is left out: the caller renders
 * the sections it gets. The textures keep the order the list gave them (the selection inspector and the clipboard
 * inspector both list the ones with the most faces first).
 *
 * @param textures The textures of the list, with the faces that draw with them.
 * @param groupOfName The reader of the group of a texture, by its name: the catalog of the editor, or a fake of a test.
 *
 * @returns The groups of the list, in their order.
 */
export function textureGroupsOf(
  textures: readonly ListedTexture[],
  groupOfName: TextureGroupReader = textureGroupOfName,
): readonly TextureListGroup[] {
  const groups = new Map<TextureListSource, ListedTexture[]>()

  for (const texture of textures) {
    const source = groupOfName(texture.name) ?? 'missing'
    const list = groups.get(source)

    if (list === undefined) {
      groups.set(source, [texture])
    } else {
      list.push(texture)
    }
  }

  const result: TextureListGroup[] = []

  for (const source of TEXTURE_LIST_ORDER) {
    const list = groups.get(source)

    if (list === undefined) {
      continue
    }

    let faces = 0

    for (const texture of list) {
      faces = faces + texture.count
    }

    result.push({ faces, label: textureListLabelOf(source), source, textures: list })
  }

  return result
}
