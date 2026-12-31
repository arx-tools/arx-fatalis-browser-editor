import type { Widget } from '@lumino/widgets'
import AnchorControlsWidget from './components/widgets/AnchorControlsWidget/AnchorControlsWidget.vue'
import ClipboardWidget from './components/widgets/ClipboardWidget/ClipboardWidget.vue'
import RoomInspectorWidget from './components/widgets/RoomInspectorWidget/RoomInspectorWidget.vue'
import EntityListWidget from './components/widgets/EntityListWidget/EntityListWidget.vue'
import FaceFlagMapperWidget from './components/widgets/FaceFlagMapperWidget/FaceFlagMapperWidget.vue'
import GroupInspectorWidget from './components/widgets/GroupInspectorWidget/GroupInspectorWidget.vue'
import CameraControlsWidget from './components/widgets/CameraControlsWidget/CameraControlsWidget.vue'
import FixedViewWidget from './components/widgets/FixedViewWidget/FixedViewWidget.vue'
import KeyboardShortcutsWidget from './components/widgets/KeyboardShortcutsWidget/KeyboardShortcutsWidget.vue'
import MinimapWidget from './components/widgets/MinimapWidget/MinimapWidget.vue'
import NormalsControlsWidget from './components/widgets/NormalsControlsWidget/NormalsControlsWidget.vue'
import LightingControlsWidget from './components/widgets/LightingControlsWidget/LightingControlsWidget.vue'
import EditSettingsWidget from './components/widgets/EditSettingsWidget/EditSettingsWidget.vue'
import CsgOperationsWidget from './components/widgets/CsgOperationsWidget/CsgOperationsWidget.vue'
import PolygonInspectorWidget from './components/widgets/PolygonInspectorWidget/PolygonInspectorWidget.vue'
import MapStatisticsWidget from './components/widgets/MapStatisticsWidget/MapStatisticsWidget.vue'
import RenderPerformanceWidget from './components/widgets/RenderPerformanceWidget/RenderPerformanceWidget.vue'
import RoomsEditorWidget from './components/widgets/RoomsEditorWidget/RoomsEditorWidget.vue'
import SelectionInspectorWidget from './components/widgets/SelectionInspectorWidget/SelectionInspectorWidget.vue'
import LightEditorWidget from './components/widgets/LightEditorWidget/LightEditorWidget.vue'
import LightInspectorWidget from './components/widgets/LightInspectorWidget/LightInspectorWidget.vue'
import TextureMapperWidget from './components/widgets/TextureMapperWidget/TextureMapperWidget.vue'
import UndoRedoWidget from './components/widgets/UndoRedoWidget/UndoRedoWidget.vue'
import UvMapperWidget from './components/widgets/UvMapperWidget/UvMapperWidget.vue'
import View3DWidget from './components/widgets/View3DWidget/View3DWidget.vue'
import { WIDGET_KINDS } from './modules/layout/widgetKinds.ts'
import { VueWidget } from './modules/vueWidget/VueWidget.ts'
import type { WidgetDefinition } from './modules/layout/widgetDefinition.ts'
import { t as tr } from './modules/i18n/i18n.ts'

/**
 * One fixed view of the level.
 *
 * @remarks
 * The widget is `FixedViewWidget`; its direction is chosen in the dropdown of the widget, so one kind covers the six
 * directions.
 */

/**
 * The widget kinds of the shell.
 *
 * The kind names the widget definition; a widget instance has its own identifier in the layout, so two widgets of the
 * same kind can live on the dock, and the picker adds an instance per drag.
 *
 * The statistics and the controls are placeholders for now: the real numbers and the key table come with
 * the later rounds.
 */
export const widgetDefinitions: readonly WidgetDefinition[] = [
  {
    kind: WIDGET_KINDS.view3d,
    get label(): string {
      return tr('ui.widgetDefinitions.3dView')
    },
    group: 'rendering',
    create: (): Widget => {
      return new VueWidget(View3DWidget)
    },
  },
  {
    kind: WIDGET_KINDS.fixedView,
    get label(): string {
      return tr('ui.widgetDefinitions.fixedView')
    },
    group: 'rendering',
    create: (_label, instance): Widget => {
      return new VueWidget(FixedViewWidget, { instance })
    },
  },
  {
    kind: WIDGET_KINDS.minimap,
    get label(): string {
      return tr('ui.widgetDefinitions.minimapControls')
    },
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(MinimapWidget)
    },
  },
  {
    kind: WIDGET_KINDS.cameraControls,
    get label(): string {
      return tr('ui.widgetDefinitions.cameraControls')
    },
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(CameraControlsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.lightingControls,
    get label(): string {
      return tr('ui.widgetDefinitions.globalLightingControls')
    },
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(LightingControlsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.editSettings,
    get label(): string {
      return tr('ui.widgetDefinitions.translateSnappingControls')
    },
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(EditSettingsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.csgOperations,
    get label(): string {
      return tr('ui.widgetDefinitions.csgOperations')
    },
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(CsgOperationsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.normalsControls,
    get label(): string {
      return tr('ui.widgetDefinitions.normalsControls')
    },
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(NormalsControlsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.undoRedo,
    get label(): string {
      return tr('ui.widgetDefinitions.undoAndRedo')
    },
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(UndoRedoWidget)
    },
  },
  {
    kind: WIDGET_KINDS.roomInspector,
    get label(): string {
      return tr('ui.widgetDefinitions.roomInspector')
    },
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(RoomInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.roomsEditor,
    get label(): string {
      return tr('ui.widgetDefinitions.roomsEditor')
    },
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(RoomsEditorWidget)
    },
  },
  {
    kind: WIDGET_KINDS.entityList,
    get label(): string {
      return tr('ui.widgetDefinitions.entityInspector')
    },
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(EntityListWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.groupInspector,
    get label(): string {
      return tr('ui.widgetDefinitions.groupInspector')
    },
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(GroupInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.anchorControls,
    get label(): string {
      return tr('ui.widgetDefinitions.anchorControls')
    },
    contentSized: true,
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(AnchorControlsWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.mapStatistics,
    get label(): string {
      return tr('ui.widgetDefinitions.mapStatistics')
    },
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(MapStatisticsWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.polygonInspector,
    get label(): string {
      return tr('ui.widgetDefinitions.polygonInspector')
    },
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(PolygonInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.textures,
    get label(): string {
      return tr('ui.widgetDefinitions.textureInspector')
    },
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(TextureMapperWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.selectionInspector,
    get label(): string {
      return tr('ui.widgetDefinitions.selectionInspector')
    },
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(SelectionInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.faceFlagMapper,
    get label(): string {
      return tr('ui.widgetDefinitions.faceFlagMapper')
    },
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(FaceFlagMapperWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.clipboard,
    get label(): string {
      return tr('ui.widgetDefinitions.clipboard')
    },
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(ClipboardWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.lightInspector,
    get label(): string {
      return tr('ui.widgetDefinitions.lightInspector')
    },
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(LightInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.lightEditor,
    get label(): string {
      return tr('ui.widgetDefinitions.lightEditor')
    },
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(LightEditorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.uvMapper,
    get label(): string {
      return tr('ui.widgetDefinitions.uvMapper')
    },
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(UvMapperWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.keyboardShortcuts,
    get label(): string {
      return tr('ui.widgetDefinitions.keyboardShortcuts')
    },
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(KeyboardShortcutsWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.renderPerformance,
    get label(): string {
      return tr('ui.widgetDefinitions.renderPerformance')
    },
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(RenderPerformanceWidget, { label })
    },
  },
]
