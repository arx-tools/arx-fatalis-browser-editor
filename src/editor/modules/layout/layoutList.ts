import { t as tr } from '../i18n/i18n.ts'
import { factoryPresets } from './layoutPresets.ts'

/**
 * One layout of the header dropdown.
 */
export type LayoutItem = {
  /**
   * The stable identifier the active layout and its history are stored under.
   */
  readonly id: string
  /**
   * The name shown in the dropdown and in the manage dialog.
   */
  readonly label: string
  /**
   * Whether the layout is a custom one: the factory reset keeps it.
   */
  readonly custom: boolean
}

/**
 * The layouts of the header dropdown, in their order.
 */
export type LayoutList = readonly LayoutItem[]

/**
 * The layout the editor opens with, when it has no custom one.
 */
export const FALLBACK_LAYOUT_ITEM: LayoutItem = {
  id: 'layout-blank',
  get label(): string {
    return tr('ui.modules.layout.layoutList.blank')
  },
  custom: true,
}

/**
 * Builds the default list: the factory presets, without the old `Blank` row.
 *
 * @returns The factory layouts of a fresh browser.
 */
export function createFactoryLayoutList(): LayoutList {
  return factoryPresets
    .filter((preset) => {
      return preset.id !== 'custom'
    })
    .map((preset): LayoutItem => {
      return { id: preset.id, label: preset.label, custom: false }
    })
}

/**
 * Builds the blank layout that is created when the last layout is deleted.
 *
 * @returns A blank layout item.
 */
export function createFallbackBlankLayout(): LayoutItem {
  return { ...FALLBACK_LAYOUT_ITEM }
}

/**
 * Ensures that the list is not empty: an empty list gets a fresh blank layout.
 *
 * @param list The list to check.
 *
 * @returns The list with a blank layout when it was empty.
 */
export function ensureBlankFallback(list: LayoutList): LayoutList {
  if (list.length > 0) {
    return list
  }

  return [createFallbackBlankLayout()]
}

/**
 * Adds a new blank layout to the end of the list.
 *
 * @param list The current layouts.
 *
 * @returns The new list and the new item.
 */
export function addBlankLayout(list: LayoutList): { list: LayoutList; item: LayoutItem } {
  const used = new Set<string>()

  for (const item of list) {
    used.add(item.id)
    used.add(item.label)
  }

  let index = 1

  while (used.has(`layout-${index}`) || used.has(`Layout ${index}`)) {
    index = index + 1
  }

  const item: LayoutItem = {
    id: `layout-${index}`,
    get label(): string {
      return tr('ui.modules.layout.layoutList.layoutP0', { p0: index })
    },
    custom: true,
  }

  return { list: [...list, item], item }
}

/**
 * Removes a layout from the list.
 *
 * @param list The current layouts.
 * @param id The layout to remove.
 *
 * @returns The list without the layout.
 */
export function removeLayoutItem(list: LayoutList, id: string): LayoutList {
  return list.filter((item) => {
    return item.id !== id
  })
}

/**
 * Renames a layout.
 *
 * @param list The current layouts.
 * @param id The layout to rename.
 * @param label The new name.
 *
 * @returns The list with the renamed layout, or the original one when the name is empty or unchanged.
 */
export function renameLayoutItem(list: LayoutList, id: string, label: string): LayoutList {
  const trimmed = label.trim()

  if (trimmed === '') {
    return list
  }

  const index = list.findIndex((layout) => {
    return layout.id === id
  })

  if (index === -1 || list[index]?.label === trimmed) {
    return list
  }

  return list.map((layout) => {
    if (layout.id !== id) {
      return layout
    }

    return { ...layout, label: trimmed }
  })
}

/**
 * Moves a layout to another position of the list.
 *
 * @param list The current layouts.
 * @param id The layout to move.
 * @param toIndex The index it should end on.
 *
 * @returns The reordered list, or the original one when the move changes nothing.
 */
export function moveLayoutItem(list: LayoutList, id: string, toIndex: number): LayoutList {
  const fromIndex = list.findIndex((item) => {
    return item.id === id
  })

  if (fromIndex === toIndex || fromIndex === -1 || toIndex < 0 || toIndex >= list.length) {
    return list
  }

  const next = [...list]
  const [item] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, item)

  return next
}

/**
 * Restores the factory layouts and keeps the custom ones after them.
 *
 * @param list The current layouts.
 *
 * @returns The factory layouts in their original order, followed by the custom layouts.
 */
export function resetFactoryLayouts(list: LayoutList): LayoutList {
  return [
    ...createFactoryLayoutList(),
    ...list.filter((item) => {
      return item.custom
    }),
  ]
}

/**
 * Reads the layouts from the storage.
 *
 * @param raw The raw value of the storage.
 *
 * @returns The layouts, or `undefined` when the value is not one.
 */
export function parseLayoutList(raw: string): LayoutList | undefined {
  let value: unknown

  try {
    value = JSON.parse(raw)
  } catch {
    return undefined
  }

  if (!Array.isArray(value)) {
    return undefined
  }

  const items: LayoutItem[] = []
  const ids = new Set<string>()

  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return undefined
    }

    const { id, label, custom } = entry as { id?: unknown; label?: unknown; custom?: unknown }

    if (
      typeof id !== 'string' ||
      id === '' ||
      typeof label !== 'string' ||
      label === '' ||
      typeof custom !== 'boolean'
    ) {
      return undefined
    }

    if (ids.has(id)) {
      return undefined
    }

    ids.add(id)
    items.push({ id, label, custom })
  }

  return items
}
