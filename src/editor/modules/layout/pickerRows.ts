import { widgetGroups, type WidgetDefinition, type WidgetGroup } from './widgetDefinition.ts'

/**
 * One row of the widget picker.
 */
export type PickerRow = {
  /**
   * The identifier of the widget kind the row offers.
   */
  readonly kind: string
  /**
   * The name shown on the row.
   */
  readonly label: string
  /**
   * How many widgets of the kind are on the dock.
   *
   * @remarks
   * The row shows the number next to its name when it is not zero. The row stays draggable at every count, so a second
   * widget of the kind can be added; the trash removes every widget of the kind from the layout.
   */
  readonly count: number
}

/**
 * One category of the picker: the heading and the rows below it.
 */
export type PickerGroup = {
  /**
   * The identifier of the category.
   */
  readonly group: WidgetGroup
  /**
   * The name shown above the rows.
   */
  readonly label: string
  /**
   * The rows of the category, in the alphabetical order of their names.
   */
  readonly rows: readonly PickerRow[]
}

/**
 * Builds the grouped rows of the widget picker.
 *
 * @remarks
 * - every row is draggable, and the count of the kind on the dock is what the row shows; the trash removes every widget
 * of the kind, while the edit mode of the layout removes one instance with the overlay of the widget (TODO 519)
 * - the categories come in the order of {@link widgetGroups}, and a category with no widget is left
 * out, so the popup never shows an empty heading
 * - the computation is pure, so it is tested without a browser; the component only renders the result
 *
 * @param definitions The widget kinds the shell offers.
 * @param placedKinds The kinds that are currently on the dock; a kind appears once per widget on the dock.
 *
 * @returns One entry per category that has at least one widget.
 */
export function pickerRows(definitions: readonly WidgetDefinition[], placedKinds: readonly string[]): PickerGroup[] {
  const counts = new Map<string, number>()

  for (const kind of placedKinds) {
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }

  return widgetGroups.flatMap((category) => {
    const rows = definitions
      .filter((definition) => {
        return definition.group === category.id
      })
      .map((definition) => {
        return { kind: definition.kind, label: definition.label, count: counts.get(definition.kind) ?? 0 }
      })
      .toSorted((first, second) => {
        return first.label.localeCompare(second.label, 'en')
      })

    if (rows.length === 0) {
      return []
    }

    return [{ group: category.id, label: category.label, rows }]
  })
}
