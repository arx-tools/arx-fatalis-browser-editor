import type { Widget } from '@lumino/widgets'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The kind of every widget the shell created, so the layout can be saved and the picker can tell
 * which kinds are already on the dock.
 */
const kinds = new WeakMap<Widget, string>()

/**
 * The instance id of every widget the shell created, so a layout with two widgets of a kind stays unambiguous and a
 * widget keeps its own state.
 */
const instances = new WeakMap<Widget, string>()

/**
 * The category of a widget in the picker.
 *
 * @remarks
 * The categories are what the popup groups its rows by: what **draws** the level (`rendering`), what
 * **drives** the view (`controls`) and what only **shows** something about the level (`info`).
 */
export type WidgetGroup = 'controls' | 'info' | 'rendering'

/**
 * One category of the picker.
 */
export type WidgetGroupDescription = {
  /**
   * The identifier of the category.
   */
  readonly id: WidgetGroup
  /**
   * The name shown above the rows of the category.
   */
  readonly label: string
}

/**
 * The categories of the picker, in the order the popup shows them.
 */
export const widgetGroups: readonly WidgetGroupDescription[] = [
  {
    id: 'rendering',
    get label(): string {
      return tr('ui.modules.layout.widgetDefinition.rendering')
    },
  },
  {
    id: 'controls',
    get label(): string {
      return tr('ui.modules.layout.widgetDefinition.controls')
    },
  },
  {
    id: 'info',
    get label(): string {
      return tr('ui.modules.layout.widgetDefinition.info')
    },
  },
]

/**
 * Everything the shell needs to know about one widget kind.
 */
export type WidgetDefinition = {
  /**
   * A stable identifier, also used as the `data-picker-kind` attribute of the picker rows.
   */
  readonly kind: string
  /**
   * The name of the widget: the overlay, the picker and the hotkey table all use this.
   */
  readonly label: string
  /**
   * The category the picker lists the widget under.
   */
  readonly group: WidgetGroup
  /**
   * Whether the widget is content: its rows and fields decide how tall it wants to be.
   *
   * @remarks
   * A **view** (the walkable one and the fixed one) is not content: it is a canvas without a natural height, it
   * fills the space it is given, and it is what grows when the window does. The **lists and forms** (the statistics,
   * the inspector, the key table, the camera form, the jump row) are content: they want as much height as their rows
   * take, and the layout gives them a minimum of it when there is room (see `contentFit.ts`).
   */
  readonly contentSized?: boolean
  /**
   * Creates a new, unparented widget of the kind and instance.
   *
   * @remarks
   * The label comes along, so a widget that shows its own title (the info widgets do) can pass it to the
   * component instead of spelling the name twice.
   *
   * @param label The label of the definition, the same text the dock and the picker show.
   * @param instance The identifier of the widget instance, when it is not the singleton of its kind.
   */
  readonly create: (label: string, instance?: string) => Widget
}

/**
 * Creates a widget of the given kind and instance, sets its title label and remembers its identity.
 *
 * @param definition The widget kind to create.
 * @param instance The identifier of the instance; the kind itself when it is omitted, so the single widget of a kind
 * keeps the layout and the state it had before the instance ids.
 *
 * @returns A new, unparented widget.
 */
export function createWidget(definition: WidgetDefinition, instance = definition.kind): Widget {
  const widget = definition.create(definition.label, instance)
  widget.title.label = definition.label
  widget.node.dataset.widget = definition.label
  widget.node.dataset.widgetKind = definition.kind
  widget.node.dataset.widgetInstance = instance
  kinds.set(widget, definition.kind)
  instances.set(widget, instance)

  return widget
}

/**
 * Tells the kind of a widget the shell created.
 *
 * @param widget The widget to look up.
 *
 * @returns The kind, or `undefined` when the widget was not created by {@link createWidget}.
 */
export function widgetKind(widget: Widget): string | undefined {
  return kinds.get(widget)
}

/**
 * Tells the instance of a widget the shell created.
 *
 * @param widget The widget to look up.
 *
 * @returns The instance id, or `undefined` when the widget was not created by {@link createWidget}.
 */
export function widgetInstance(widget: Widget): string | undefined {
  return instances.get(widget)
}
