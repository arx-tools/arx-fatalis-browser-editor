import { DockLayout, DockPanel, Widget } from '@lumino/widgets'
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { watchBorderDrag, type BorderDragWatcher } from '../layout/borderDrag/drag.ts'
import { dockWidgets } from '../layout/dockWidgets.ts'
import { toLayoutNode } from '../layout/dockConfig.ts'
import { createLayoutApply } from '../layout/layoutApply.ts'
import { customLayout, factoryPresets, type PresetId } from '../layout/layoutPresets.ts'
import {
  addBlankLayout,
  createFactoryLayoutList,
  createFallbackBlankLayout,
  moveLayoutItem,
  parseLayoutList,
  renameLayoutItem,
  removeLayoutItem,
  ensureBlankFallback,
  resetFactoryLayouts,
  type LayoutList,
} from '../layout/layoutList.ts'
import {
  canRedoOf,
  canUndoOf,
  createLayoutHistory,
  historyOf,
  parseLayoutHistories,
  serializeLayoutHistories,
  redoOf,
  stateOf,
  undoOf,
  withHistory,
  withLayoutState,
  withoutHistory,
  type LayoutHistories,
  type LayoutHistory,
} from '../layout/layoutHistory.ts'
import { LayoutEditor, type MountWidgetOverlay } from '../layout/layoutEditor.ts'
import {
  collectWidgetNodes,
  instanceOfNode,
  keptLockOf,
  layoutEquals,
  layoutShapeEquals,
  lockAxesOfInstance,
  lockedBoxOf,
  lockWidgetTo,
  type LayoutNode,
  type LockAxes,
} from '../layout/layoutNode.ts'
import { createWidget, widgetInstance, widgetKind, type WidgetDefinition } from '../layout/widgetDefinition.ts'
import { persistedRef } from '../persistedRef/persistedRef.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The handle of a running shell: the dock itself plus the operations the header and the picker need.
 */
export type EditorShell = {
  /**
   * The element the dock is attached to: the drop area of a drag.
   */
  readonly host: HTMLElement
  /**
   * The dock panel the widgets live in.
   */
  readonly dock: DockPanel
  /**
   * The widget kinds the shell can put on the dock.
   */
  readonly definitions: readonly WidgetDefinition[]
  /**
   * The kinds that are currently on the dock. It is reactive, so the picker follows the dock.
   */
  readonly placedKinds: Ref<readonly string[]>
  /**
   * The widget instances that are currently on the dock, in the order of the dock. It is reactive, so the UI can follow
   * the instances when two widgets of a kind are on the dock.
   */
  readonly placedInstances: Ref<readonly string[]>
  /**
   * Tells whether the layout edit mode is on (the open lock). It is reactive, so the lock button and
   * the escape key stay in sync.
   */
  readonly isEditing: Ref<boolean>
  /**
   * Tells whether the widget picker is open. It is reactive, so the manager and the escape key follow
   * it.
   */
  readonly pickerOpen: Ref<boolean>
  /**
   * The presets the header offers, with the steps their own history can take.
   */
  readonly presets: ComputedRef<readonly PresetOption[]>
  /**
   * The preset the dropdown shows as selected: the layout the dock is on.
   */
  readonly selectedPreset: ComputedRef<PresetId>
  /**
   * The layout editor of the dock.
   */
  readonly editor: LayoutEditor
  /**
   * Turns the edit mode on or off.
   *
   * @param editing `true` for edit mode (open lock), `false` for the normal, locked layout.
   */
  setEditing: (editing: boolean) => void
  /**
   * Opens or closes the widget picker.
   *
   * @param open `true` to open the popup, `false` to close it.
   */
  setPickerOpen: (open: boolean) => void
  /**
   * Creates a widget of the kind and puts it into the dock.
   *
   * @param kind The identifier of the widget kind.
   * @param options Where the widget goes (a lumino insertion mode and a reference widget).
   *
   * @returns The new widget.
   */
  addWidget: (kind: string, options?: DockPanel.IAddOptions) => Widget
  /**
   * Removes every widget of a kind from the dock, the way the trash of the picker row does.
   *
   * @param kind The identifier of the widget kind.
   */
  removeWidgetByKind: (kind: string) => void
  /**
   * Removes one widget instance from the dock.
   *
   * @param instance The identifier of the widget instance.
   */
  removeWidgetByInstance: (instance: string) => void
  /**
   * Puts a preset on the dock, at the state its history is on.
   *
   * @param id The preset to apply.
   */
  applyPreset: (id: string) => void
  /**
   * Takes a layout one step back in its own history (a row that is not on the screen switches to it first).
   *
   * @param id The preset of the row the button belongs to.
   */
  undoPreset: (id: PresetId) => void
  /**
   * Makes the step of a layout again.
   *
   * @param id The preset of the row the button belongs to.
   */
  redoPreset: (id: PresetId) => void
  /**
   * Adds a blank custom layout to the end of the list and switches to it.
   *
   * @returns The identifier of the new layout.
   */
  addLayout: () => string
  /**
   * Deletes a layout. Deleting the active layout switches to the first remaining one, or to a fresh blank layout
   * when none remained.
   *
   * @param id The layout to delete.
   */
  removeLayout: (id: string) => void
  /**
   * Moves a layout to another position of the list.
   *
   * @param id The layout to move.
   * @param toIndex The index it should end on.
   */
  moveLayout: (id: string, toIndex: number) => void
  /**
   * Restores the factory layouts and keeps the custom layouts after them.
   */
  resetLayouts: () => void
  /**
   * Renames a layout.
   *
   * @param id The layout to rename.
   * @param label The new name.
   */
  renameLayout: (id: string, label: string) => void
  /**
   * Tells whether the reset of the layouts would change something.
   */
  readonly canResetLayouts: ComputedRef<boolean>
  /**
   * Disposes the widgets and the dock, so a hot reload does not leave a live shell behind.
   */
  dispose: () => void
}

/**
 * One row of the preset dropdown of the header.
 */
export type PresetOption = {
  /**
   * The identifier the dropdown selects it by.
   */
  readonly id: PresetId
  /**
   * The name shown in the dropdown.
   */
  readonly label: string
  /**
   * Tells whether the layout has a step to take back.
   */
  readonly canUndo: boolean
  /**
   * Tells whether the layout has a step to make again.
   */
  readonly canRedo: boolean
}

/**
 * Builds the dock of the shell and puts the stored (or the default) layout into it.
 *
 * @remarks
 * - lumino only inserts its own node into the host: sizing it is the host's job (the `.Dock` rule of
 * `components/Dock.vue` puts it on `inset: 0`)
 * - every size change of the host has to refit the layout, which is what the resize observer does
 * - `Escape` leaves the edit mode; the drag of a widget handles its own `Escape` earlier, so the two
 * do not fire for the same press
 * - the layout is persisted in the `localStorage` under the `layout` key through a `persistedRef`: the
 * lumino config itself is not serializable (its tab areas carry widget instances), so the stored form
 * is the `LayoutNode` tree
 *
 * @param host The element the dock is attached to.
 * @param definitions The widget kinds the shell can put on the dock. The shell has no registry of its
 * own: the caller passes it, so a test can pass plain widgets instead of the real (vue) widgets.
 * @param mountOverlay Mounts the overlay of the edit mode; the app passes the Vue component, a test
 * passes a stand-in, so this module has no `.vue` import either.
 *
 * @returns The handle of the shell.
 *
 * @throws When the kind is not in the widget registry.
 */
export function createEditorShell(
  host: HTMLElement,
  definitions: readonly WidgetDefinition[],
  mountOverlay: MountWidgetOverlay,
): EditorShell {
  const dock = new DockPanel()
  dock.spacing = 4

  // `Widget.attach` puts the node into the host and fits it to the host size
  Widget.attach(dock, host)

  // the editor is built before the layout functions are written: the lock reaches them through this, and it is
  // called at click time, when everything is in place
  /**
   * What happens after a widget was locked, until the layout functions are written.
   */
  function afterLockChangedPlaceholder(): void {
    // the editor is built before the layout functions are: nothing to do until then
  }

  let afterLockChanged: () => void = afterLockChangedPlaceholder

  /**
   * The watcher of the border drags, or `undefined` before it is built.
   *
   * @remarks
   * The pass must not run while a border is dragged — a rebuild takes the handle away from under the pointer — so the
   * watcher is asked first, and the drag itself corrects the sizes of the locked widgets by hand. The watcher is built
   * after the functions it calls, so the field is filled later.
   */
  const borderDrag: { watcher?: BorderDragWatcher } = {}

  /**
   * The timer that waits for a drag to end, or `undefined` when none is running.
   */
  let sizesTimer: ReturnType<typeof setTimeout> | undefined

  const editor = new LayoutEditor(dock, host, mountOverlay, (): void => {
    afterLockChanged()
  })
  const isEditing = ref(false)
  const pickerOpen = ref(false)

  /**
   * Reads the kind of a live widget.
   *
   * @param widget The widget to read.
   *
   * @returns The kind, or `undefined` for a widget that did not come from this shell.
   */
  function kindOf(widget: Widget): string | undefined {
    return widgetKind(widget)
  }

  /**
   * Reads the instance of a live widget.
   *
   * @param widget The widget to read.
   *
   * @returns The instance id, or `undefined` for a widget that did not come from this shell.
   */
  function instanceOf(widget: Widget): string | undefined {
    return widgetInstance(widget)
  }

  /**
   * The layout the dock is on: the preset the header shows, and the row the steps belong to.
   *
   * @remarks
   * It is **chosen**, not derived from the tree: a tweak belongs to the preset it started from, so the dropdown keeps
   * saying which layout the user is working on (the old model derived it, and a changed preset became `Custom`).
   */
  const activePreset = persistedRef<PresetId>({
    key: 'layoutPreset',
    defaultValue: 'viewer',
    persistInLocalStorage: true,
  })

  /**
   * The layouts of the header dropdown and the manage dialog: the factory ones and the custom ones, in their order.
   */
  const layoutList = persistedRef<LayoutList>({
    key: 'layoutList',
    defaultValue: createFactoryLayoutList(),
    persistInLocalStorage: true,
    deserialize: parseLayoutList,
  })

  /**
   * The history of every layout: the states it went through, and where each one is.
   *
   * @remarks
   * A preset starts from its factory tree, and every tweak of the user is a state on top of it. The histories are kept
   * in the browser, so a reload brings back what each layout was left like. The keys of the browser (`Ctrl+Z`) belong
   * to the **map** history: a layout step is a button of the dropdown only.
   */
  const histories = persistedRef<LayoutHistories>({
    key: 'layoutHistories',
    defaultValue: {},
    persistInLocalStorage: true,
    debounce: 250,
    serialize: serializeLayoutHistories,
    deserialize: parseLayoutHistories,
  })

  /**
   * Reads the history of a preset.
   *
   * @param id The preset to read.
   *
   * @returns The history of that preset.
   */
  function historyFor(id: PresetId): LayoutHistory {
    return historyOf(histories.value, id)
  }

  /**
   * Stores the history of a preset.
   *
   * @param id The preset the history belongs to.
   * @param history The history to store.
   */
  function saveHistory(id: PresetId, history: LayoutHistory): void {
    histories.value = withHistory(histories.value, id, history)
  }

  const selectedPreset = computed<PresetId>(() => {
    return activePreset.value
  })

  const presets = computed<readonly PresetOption[]>(() => {
    return layoutList.value.map((layout): PresetOption => {
      const history = historyFor(layout.id)

      return {
        id: layout.id,
        label: layout.label,
        canUndo: canUndoOf(history),
        canRedo: canRedoOf(history),
      }
    })
  })

  // the dock changes are lumino's, not vue's: the signal of the dock refreshes the reactive lists
  const placedKinds = ref<readonly string[]>([])
  const placedInstances = ref<readonly string[]>([])

  /**
   * Reads the kinds and the instances that are on the dock into the reactive lists.
   */
  function refreshPlaced(): void {
    const widgets = dockWidgets(dock)

    placedKinds.value = widgets
      .map((widget) => {
        return widgetKind(widget)
      })
      .filter((kind): kind is string => {
        return kind !== undefined
      })
    placedInstances.value = widgets
      .map((widget) => {
        return widgetInstance(widget)
      })
      .filter((instance): instance is string => {
        return instance !== undefined
      })
  }

  /**
   * Reads the live tree of the dock.
   *
   * @remarks
   * The tree is what the dock has now, and the history of the active preset is what keeps it: the steps are written
   * where the pass of the sizes settles (see {@link recordLayout}).
   *
   * @returns The tree of the dock, or `undefined` when the dock has none.
   */
  function readDockLayout(): LayoutNode | undefined {
    const { layout } = dock

    if (!(layout instanceof DockLayout)) {
      return undefined
    }

    return toLayoutNode(layout.saveLayout(), kindOf, instanceOf) ?? undefined
  }

  /**
   * Reads the kinds of the dock and the tree of the layout.
   */
  function syncLayout(): void {
    refreshPlaced()
  }

  /**
   * The managed layout of the dock: the sizes, the locks and the rebuild of the tree.
   *
   * @remarks
   * The pass has its own module (`layout/layoutApply.ts`), so the lock logic is a unit of its own: this is where the
   * shell binds it to the dock, the host, the widget registry and the edits of the tree.
   */
  const apply = createLayoutApply({
    dock,
    host,
    definitions,
    decorate: (widget) => {
      editor.decorate(widget)
    },
    undecorate: (widget) => {
      editor.undecorate(widget)
    },
    isDragActive: () => {
      return borderDrag.watcher?.isActive() === true
    },
    refreshOverlays: () => {
      editor.refreshOverlays()
    },
    syncLayout,
  })

  /**
   * Writes the size a locked widget has now into its lock.
   *
   * @remarks
   * A change of the layout by the user (a widget dropped beside a locked one, a widget removed, a border dragged) is
   * **stronger** than a lock: the size it gave a locked widget becomes its new lock, the way a border drag writes its
   * end (`applyDragEdges`). Without this the pass of the sizes puts the old lock back a quarter of a second later, and
   * the widget that was just added beside it is squeezed to the leftover room.
   *
   * The sides follow the axes of the live dock: a widget that gains a neighbor on the other axis (a widget dropped
   * under the key help) keeps the side it had and takes the size of the new split as the second one, and a widget that
   * loses that neighbor goes back to one side, so its free axis follows the dock again (2026-11-25, the owner).
   */
  function refreshLocks(): void {
    // the timer of a drag can fire after the dock is gone (a hot reload, a closed page): there is no tree to read then
    if (dock.isDisposed) {
      return
    }

    const tree = toLayoutNode(dock.saveLayout(), widgetKind, widgetInstance)

    for (const widget of dockWidgets(dock)) {
      const lock = lockedBoxOf(widget)

      if (lock === undefined) {
        continue
      }

      const instance = widgetInstance(widget)
      let axes: LockAxes = { width: true, height: true }

      if (tree !== null && instance !== undefined) {
        axes = lockAxesOfInstance(tree, instance)
      }

      const rect = widget.node.getBoundingClientRect()
      const width = Math.round(rect.width)
      const height = Math.round(rect.height)

      if (width <= 0 || height <= 0) {
        continue
      }

      const kept = keptLockOf(axes, width, height)

      if (kept === undefined) {
        continue
      }

      if (kept.width === lock.width && kept.height === lock.height) {
        continue
      }

      lockWidgetTo(widget, kept)
    }
  }

  /**
   * Puts the tree of the dock on the history of the active preset.
   *
   * @remarks
   * A layout change of the user (a drop beside a locked widget, a removal, a border drag) is one step of the preset it
   * was made on. The step is written where the pass of the sizes has settled, so the sizes of the pass are what the
   * history keeps: a step back then puts the same pixels on the screen, and not the guesses the dock had during the
   * drag.
   */
  function recordLayout(): void {
    // the dock has the tree of the pass by now: the pass rebuilt it from the plan a moment ago
    const tree = readDockLayout()

    if (tree === undefined) {
      return
    }

    saveHistory(activePreset.value, withLayoutState(historyFor(activePreset.value), tree))
  }

  /**
   * Asks for the sizes to be worked out when the user stops dragging a border.
   *
   * @remarks
   * The pass **rebuilds** the dock, and a rebuild in the middle of a drag takes the handle away from under the pointer:
   * the drag would stop after the first pixel, and the layout would jump back to where it was. So a change that comes
   * from a drag waits for the drag to end — a quarter of a second without a change — and only the last position of the
   * border is applied.
   *
   * The wait is also where a **drop** settles: the new split is on the screen a moment after the widget was added, and
   * the locks are read from the boxes then (see {@link refreshLocks}), so the pass works the layout out from the sizes
   * the user just made instead of the sizes the preset pinned.
   */
  function requestManagedSizesAfterDrag(): void {
    if (sizesTimer !== undefined) {
      clearTimeout(sizesTimer)
    }

    sizesTimer = setTimeout(() => {
      sizesTimer = undefined

      // the sizes the dock settled on are the new locks, and the tree has to be read again before the pass works the
      // layout out from it: the boxes of a drop are only final once the browser laid the dock out (the signal of the
      // layout comes before that), so this is the place where the lock can follow the user
      refreshLocks()
      syncLayout()
      apply.applyManagedSizes()
      // the sizes of the pass are the step the history keeps: a step back puts the same pixels on the screen
      recordLayout()
    }, 250)
  }

  /**
   * Gives the next instance of a kind its identifier.
   *
   * @remarks
   * The first widget of a kind keeps the kind as its instance, so the single-widget layouts and the saved settings keep
   * their identity. A second widget of the same kind gets a numbered id; the number skips every instance the dock, the
   * factory layouts and the histories already know, so a reloaded layout can not collide with a new widget.
   *
   * @param kind The kind of the widget to add.
   *
   * @returns The instance id of the new widget.
   */
  function instanceIdFor(kind: string): string {
    const onDock = dockWidgets(dock)
    const kindIsOnDock = onDock.some((widget) => {
      return widgetKind(widget) === kind
    })

    if (!kindIsOnDock) {
      return kind
    }

    const used = new Set<string>()

    for (const widget of onDock) {
      const instance = widgetInstance(widget)

      if (instance !== undefined) {
        used.add(instance)
      }
    }

    for (const preset of factoryPresets) {
      for (const leaf of collectWidgetNodes(preset.layout)) {
        used.add(instanceOfNode(leaf))
      }
    }

    for (const history of Object.values(histories.value)) {
      if (history === undefined) {
        continue
      }

      for (const state of history.states) {
        for (const leaf of collectWidgetNodes(state)) {
          used.add(instanceOfNode(leaf))
        }
      }
    }

    let index = 2

    while (used.has(`${kind}#${index}`)) {
      index = index + 1
    }

    return `${kind}#${index}`
  }

  /**
   * Creates a widget of the kind, decorates it for the edit mode and puts it into the dock.
   *
   * @param kind The identifier of the widget kind.
   * @param options Where the widget goes (a lumino insertion mode and a reference widget).
   *
   * @returns The new widget.
   *
   * @throws When the kind is not in the widget registry.
   */
  function addWidget(kind: string, options?: DockPanel.IAddOptions): Widget {
    const definition = definitions.find((candidate) => {
      return candidate.kind === kind
    })

    if (definition === undefined) {
      throw new Error(tr('ui.modules.shell.createEditorShell.unknownWidgetKindP0', { p0: kind }))
    }

    const widget = createWidget(definition, instanceIdFor(kind))
    editor.decorate(widget)

    // a new widget never lands in a tab area: lumino's default mode is `tab-after`, which would hide the
    // widget behind a tab (and the layout tree could not store it), so the default is a new column
    dock.addWidget(widget, options ?? { mode: 'split-right', ref: null })
    syncLayout()
    // a widget of the user is a step of the layout: the pass that settles it is what the history keeps
    requestManagedSizesAfterDrag()

    return widget
  }

  /**
   * Removes every widget of a kind from the dock.
   *
   * @param kind The identifier of the widget kind.
   */
  function removeWidgetByKind(kind: string): void {
    const widgets = dockWidgets(dock).filter((candidate) => {
      return widgetKind(candidate) === kind
    })

    if (widgets.length === 0) {
      return
    }

    for (const widget of widgets) {
      editor.removeWidget(widget)
    }

    syncLayout()
    requestManagedSizesAfterDrag()
  }

  /**
   * Removes one widget instance from the dock.
   *
   * @param instance The identifier of the widget instance.
   */
  function removeWidgetByInstance(instance: string): void {
    const widget = dockWidgets(dock).find((candidate) => {
      return widgetInstance(candidate) === instance
    })

    if (widget !== undefined) {
      editor.removeWidget(widget)
      syncLayout()
      requestManagedSizesAfterDrag()
    }
  }

  /**
   * Turns the edit mode on or off.
   *
   * @param editing `true` for edit mode (open lock), `false` for the normal, locked layout.
   */
  function setEditing(editing: boolean): void {
    isEditing.value = editing
    editor.setUnlocked(editing)
  }

  /**
   * Puts a preset on the dock, at the state its own history is on.
   *
   * @remarks
   * Switching **keeps every history**: a layout that was tweaked is left on its last state, and coming back puts that
   * state on the dock, with its cursor where it was.
   *
   * The preset that is already on the dock is **not built again** (TODO 281): choosing its menu row while it is active
   * is not a change, and a rebuild would throw the state of the widgets away (the camera of the walkable view, the
   * pointer lock). The tree is what says whether the layout is still that preset's: a shape that
   * differs is the way back to the preset's own state, and a switch that is still on its way settles to the same shape.
   *
   * @param id The preset to apply.
   */
  function applyPreset(id: string): void {
    if (
      layoutList.value.every((layout) => {
        return layout.id !== id
      })
    ) {
      return
    }

    const target = stateOf(historyFor(id))
    const current = readDockLayout()

    if (current !== undefined && activePreset.value === id && layoutShapeEquals(current, target)) {
      return
    }

    activePreset.value = id
    apply.applyLayout(target)
  }

  /**
   * Adds a blank custom layout and switches to it.
   *
   * @returns The identifier of the new layout.
   */
  function addLayout(): string {
    const { list, item } = addBlankLayout(layoutList.value)

    layoutList.value = list
    saveHistory(item.id, createLayoutHistory(customLayout))
    activePreset.value = item.id
    apply.applyLayout(customLayout)

    return item.id
  }

  /**
   * Deletes a layout, switching to the first remaining one when it was active.
   *
   * @param id The layout to delete.
   */
  function removeLayout(id: string): void {
    const wasActive = activePreset.value === id
    const remaining = removeLayoutItem(layoutList.value, id)

    if (remaining.length === layoutList.value.length) {
      return
    }

    histories.value = withoutHistory(histories.value, id)

    if (remaining.length === 0) {
      const fallback = createFallbackBlankLayout()

      layoutList.value = [fallback]
      saveHistory(fallback.id, createLayoutHistory(customLayout))
      activePreset.value = fallback.id
      apply.applyLayout(customLayout)

      return
    }

    layoutList.value = remaining

    if (wasActive) {
      const next = remaining[0]

      activePreset.value = next.id
      apply.applyLayout(stateOf(historyFor(next.id)))
    }
  }

  /**
   * Moves a layout to another position of the list.
   *
   * @param id The layout to move.
   * @param toIndex The index it should end on.
   */
  function moveLayout(id: string, toIndex: number): void {
    const next = moveLayoutItem(layoutList.value, id, toIndex)

    if (next !== layoutList.value) {
      layoutList.value = next
    }
  }

  /**
   * Restores the factory layouts and keeps the custom layouts after them.
   */
  function resetLayouts(): void {
    const custom = layoutList.value.filter((layout) => {
      return layout.custom
    })
    const next = resetFactoryLayouts(layoutList.value)
    const nextHistories: Record<string, LayoutHistory> = {}

    for (const preset of factoryPresets) {
      if (preset.id === 'custom') {
        continue
      }

      nextHistories[preset.id] = createLayoutHistory(preset.layout)
    }

    for (const layout of custom) {
      nextHistories[layout.id] = historyFor(layout.id)
    }

    layoutList.value = next
    histories.value = nextHistories

    if (
      next.every((layout) => {
        return layout.id !== activePreset.value
      })
    ) {
      activePreset.value = next[0]?.id ?? 'viewer'
    }

    applyPreset(activePreset.value)
  }

  /**
   * Renames a layout.
   *
   * @param id The layout to rename.
   * @param label The new name.
   */
  function renameLayout(id: string, label: string): void {
    const next = renameLayoutItem(layoutList.value, id, label)

    if (next !== layoutList.value) {
      layoutList.value = next
    }
  }

  const canResetLayouts = computed<boolean>(() => {
    const current = layoutList.value
    const expected = resetFactoryLayouts(current)

    if (current.length !== expected.length) {
      return true
    }

    if (
      current.some((layout, index) => {
        const target = expected[index]

        return layout.id !== target?.id || layout.label !== target?.label || layout.custom !== target?.custom
      })
    ) {
      return true
    }

    return factoryPresets.some((preset) => {
      if (preset.id === 'custom') {
        return false
      }

      const history = historyOf(histories.value, preset.id)

      return history.states.length !== 1 || history.index !== 0 || !layoutEquals(stateOf(history), preset.layout)
    })
  })

  /**
   * Takes a layout one step back in its own history.
   *
   * @remarks
   * The steps of a row are **its own**: the menu shows the state of every layout (which one has a step to take), and a
   * step of a row that is not on the screen switches to it first, so the button does what it says.
   *
   * @param id The preset of the row.
   */
  function undoPreset(id: PresetId): void {
    const history = historyFor(id)

    if (!canUndoOf(history)) {
      return
    }

    const next = undoOf(history)

    activePreset.value = id
    saveHistory(id, next)
    apply.applyLayout(stateOf(next))
  }

  /**
   * Makes the step of a layout again.
   *
   * @param id The preset of the row (a row that is not on the screen switches to it first).
   */
  function redoPreset(id: PresetId): void {
    const history = historyFor(id)

    if (!canRedoOf(history)) {
      return
    }

    const next = redoOf(history)

    activePreset.value = id
    saveHistory(id, next)
    apply.applyLayout(stateOf(next))
  }

  /**
   * Handles the escape key: the popup closes first, the edit mode only after that.
   *
   * @param event The keydown event of the document.
   */
  function handleKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') {
      return
    }

    if (pickerOpen.value) {
      pickerOpen.value = false
      return
    }

    if (isEditing.value) {
      setEditing(false)
    }
  }

  // the old blank slot of the factory is not a layout of the list anymore: an older build may have stored it as a row,
  // and its history stays in the storage after it was dropped; the list keeps only the layouts the user has
  if (
    layoutList.value.some((layout) => {
      return layout.id === 'custom'
    })
  ) {
    layoutList.value = removeLayoutItem(layoutList.value, 'custom')
  }

  if (histories.value.custom !== undefined) {
    histories.value = withoutHistory(histories.value, 'custom')
  }

  // an empty list can not be the resting state: deleting the last layout creates a fresh blank one
  layoutList.value = ensureBlankFallback(layoutList.value)

  // the starting layout: the active preset at the state its history is on (its factory tree, when the browser has no
  // history for it yet). The old `layout`/`layoutCustom` keys are dropped by the owner's decision: a layout is started
  // from the presets, with its own history
  if (
    layoutList.value.every((layout) => {
      return layout.id !== activePreset.value
    })
  ) {
    activePreset.value = layoutList.value[0]?.id ?? 'viewer'
  }

  apply.applyLayout(stateOf(historyFor(activePreset.value)))

  dock.layoutModified.connect(() => {
    const tree = toLayoutNode(dock.saveLayout(), kindOf, instanceOf)

    // the dock echoes a rebuild of the pass: that is not a change of the user
    if (apply.isRebuilding || (tree !== null && apply.appliedTree !== null && layoutEquals(tree, apply.appliedTree))) {
      return
    }

    syncLayout()
    requestManagedSizesAfterDrag()
  })

  afterLockChanged = (): void => {
    // a lock is a fixed size in the tree, so the whole layout is worked out again from it — and it is a step of the
    // layout the user made, so the history keeps it (the echo of the pass is not seen as a change, the step is here)
    apply.applyManagedSizes()
    syncLayout()
    recordLayout()
  }

  borderDrag.watcher = watchBorderDrag(host, {
    tree: () => {
      const { layout } = dock

      if (!(layout instanceof DockLayout)) {
        return null
      }

      return toLayoutNode(layout.saveLayout(), kindOf, instanceOf)
    },
    widgets: () => {
      return dockWidgets(dock)
    },
    spacing: dock.spacing,
    onEnded: () => {
      // the lock of the widgets was written by the watcher: the tree has to be read again, and the sizes of the whole
      // dock are worked out from the (possibly new) locks
      syncLayout()
      apply.requestManagedSizes()
    },
  })

  const resizeObserver = new ResizeObserver(() => {
    apply.requestManagedSizes()
    dock.fit()
  })
  resizeObserver.observe(host)

  document.addEventListener('keydown', handleKeyDown)

  // the first layout pass: the widgets get their real size here (after the browser laid the host out)
  let prepareFrame: number | undefined
  const firstFit = requestAnimationFrame(() => {
    apply.applyManagedSizes()
    dock.fit()

    // the fixed views of the presets are made ready on the next frame: the first layout paints without them, and a
    // switch to a layout that has another one does not build it from scratch (TODO 281)
    prepareFrame = requestAnimationFrame(() => {
      apply.prepareWidgets()
    })
  })

  return {
    host,
    dock,
    definitions,
    placedKinds,
    placedInstances,
    editor,
    isEditing,
    pickerOpen,
    presets,
    selectedPreset,
    setEditing,
    setPickerOpen: (open: boolean): void => {
      pickerOpen.value = open
    },
    addWidget,
    removeWidgetByKind,
    removeWidgetByInstance,
    applyPreset,
    undoPreset,
    redoPreset,
    addLayout,
    removeLayout,
    moveLayout,
    resetLayouts,
    renameLayout,
    canResetLayouts,
    dispose: (): void => {
      cancelAnimationFrame(firstFit)

      if (prepareFrame !== undefined) {
        cancelAnimationFrame(prepareFrame)
      }

      resizeObserver.disconnect()
      document.removeEventListener('keydown', handleKeyDown)
      dock.layoutModified.disconnect(syncLayout)
      borderDrag.watcher?.dispose()
      setEditing(false)
      pickerOpen.value = false
      editor.dispose()

      // `DockLayout` does not dispose its children (only `PanelLayout` does), so the widgets go first:
      // their Vue apps have to be unmounted
      for (const widget of dockWidgets(dock)) {
        widget.dispose()
      }

      apply.disposeReady()
      dock.dispose()
    },
  }
}
