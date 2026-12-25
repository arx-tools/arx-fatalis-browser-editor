import type { Widget } from '@lumino/widgets'
import AnchorControlsWidget from './components/widgets/AnchorControlsWidget/AnchorControlsWidget.vue'
import ClipboardWidget from './components/widgets/ClipboardWidget/ClipboardWidget.vue'
import RoomInspectorWidget from './components/widgets/RoomInspectorWidget/RoomInspectorWidget.vue'
import EntityListWidget from './components/widgets/EntityListWidget/EntityListWidget.vue'
import EntityEditorWidget from './components/widgets/EntityEditorWidget/EntityEditorWidget.vue'
import FaceFlagMapperWidget from './components/widgets/FaceFlagMapperWidget/FaceFlagMapperWidget.vue'
import GroupInspectorWidget from './components/widgets/GroupInspectorWidget/GroupInspectorWidget.vue'
import CameraControlsWidget from './components/widgets/CameraControlsWidget/CameraControlsWidget.vue'
import FixedViewWidget from './components/widgets/FixedViewWidget/FixedViewWidget.vue'
import KeyboardShortcutsWidget from './components/widgets/KeyboardShortcutsWidget/KeyboardShortcutsWidget.vue'
import JumpToLocationWidget from './components/widgets/JumpToLocationWidget/JumpToLocationWidget.vue'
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
 * same kind can live on the dock. The picker still adds a kind once for now, until the UI of the instances is designed.
 *
 * The statistics and the controls are placeholders for now: the real numbers and the key table come with
 * the later rounds.
 */
export const widgetDefinitions: readonly WidgetDefinition[] = [
  {
    kind: WIDGET_KINDS.view3d,
    label: '3D View',
    group: 'rendering',
    create: (): Widget => {
      return new VueWidget(View3DWidget)
    },
  },
  {
    kind: WIDGET_KINDS.fixedView,
    label: 'Fixed View',
    group: 'rendering',
    create: (_label, instance): Widget => {
      return new VueWidget(FixedViewWidget, { instance })
    },
  },
  {
    kind: WIDGET_KINDS.minimap,
    label: 'Minimap Controls',
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(MinimapWidget)
    },
  },
  {
    kind: WIDGET_KINDS.cameraControls,
    label: 'Camera Controls',
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(CameraControlsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.jumpToLocation,
    label: 'Jump to Location',
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(JumpToLocationWidget)
    },
  },
  {
    kind: WIDGET_KINDS.lightingControls,
    label: 'Global Lighting Controls',
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(LightingControlsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.editSettings,
    label: 'Translate Snapping Controls',
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(EditSettingsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.csgOperations,
    label: 'CSG Operations',
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(CsgOperationsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.normalsControls,
    label: 'Normals Controls',
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(NormalsControlsWidget)
    },
  },
  {
    kind: WIDGET_KINDS.undoRedo,
    label: 'Undo and Redo',
    contentSized: true,
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(UndoRedoWidget)
    },
  },
  {
    kind: WIDGET_KINDS.roomInspector,
    label: 'Room Inspector',
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(RoomInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.roomsEditor,
    label: '.rooms Editor',
    group: 'controls',
    create: (): Widget => {
      return new VueWidget(RoomsEditorWidget)
    },
  },
  {
    kind: WIDGET_KINDS.entityList,
    label: 'Entity Inspector',
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(EntityListWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.entityEditor,
    label: 'Entity Editor',
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(EntityEditorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.groupInspector,
    label: 'Group Inspector',
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(GroupInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.anchorControls,
    label: 'Anchor Controls',
    contentSized: true,
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(AnchorControlsWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.mapStatistics,
    label: 'Map Statistics',
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(MapStatisticsWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.polygonInspector,
    label: 'Polygon Inspector',
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(PolygonInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.textures,
    label: 'Texture Mapper',
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(TextureMapperWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.selectionInspector,
    label: 'Selection Inspector',
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(SelectionInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.faceFlagMapper,
    label: 'Face Flag Mapper',
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(FaceFlagMapperWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.clipboard,
    label: 'Clipboard',
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(ClipboardWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.lightInspector,
    label: 'Light Inspector',
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(LightInspectorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.lightEditor,
    label: 'Light Editor',
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(LightEditorWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.uvMapper,
    label: 'UV Mapper',
    group: 'controls',
    create: (label): Widget => {
      return new VueWidget(UvMapperWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.keyboardShortcuts,
    label: 'Keyboard Shortcuts',
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(KeyboardShortcutsWidget, { label })
    },
  },
  {
    kind: WIDGET_KINDS.renderPerformance,
    label: 'Render Performance',
    contentSized: true,
    group: 'info',
    create: (label): Widget => {
      return new VueWidget(RenderPerformanceWidget, { label })
    },
  },
]
