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
import type { CameraViewMode } from './components/widgets/FixedViewWidget/cameraAlign.ts'
import { WIDGET_KINDS } from './modules/layout/widgetKinds.ts'
import { VueWidget } from './modules/vueWidget/VueWidget.ts'
import type { WidgetDefinition, WidgetGroup } from './modules/layout/widgetDefinition.ts'

/**
 * One fixed direction of the level and the widget that shows it.
 */
type FixedViewDefinition = {
  /**
   * The kind of the widget, also its key in the saved layout.
   */
  readonly kind: string
  /**
   * The name of the widget in the picker and the overlay.
   */
  readonly label: string
  /**
   * The direction the widget shows the level from.
   */
  readonly mode: CameraViewMode
  /**
   * The category of the picker the widget goes to.
   */
  readonly group: WidgetGroup
}

/**
 * The six fixed direction views.
 *
 * @remarks
 * They are the small overviews of a level editor (the THEO Game Maker layout): a widget per direction,
 * always framed on the level, with no pointer lock and no camera fields of its own. The widget is
 * `FixedViewWidget`, the module behind it is `components/widgets/FixedViewWidget/fixedView.ts`.
 */
const fixedViews: readonly FixedViewDefinition[] = [
  { kind: WIDGET_KINDS.topView, label: 'Top View', mode: 'top', group: 'rendering' },
  { kind: WIDGET_KINDS.bottomView, label: 'Bottom View', mode: 'bottom', group: 'rendering' },
  { kind: WIDGET_KINDS.frontView, label: 'Front View', mode: 'front', group: 'rendering' },
  { kind: WIDGET_KINDS.backView, label: 'Back View', mode: 'back', group: 'rendering' },
  { kind: WIDGET_KINDS.leftView, label: 'Left View', mode: 'left', group: 'rendering' },
  { kind: WIDGET_KINDS.rightView, label: 'Right View', mode: 'right', group: 'rendering' },
]

/**
 * The widget kinds of the shell.
 *
 * A kind exists at most once on the dock (the picker marks the placed kinds instead of letting them
 * be dragged in twice), so the `kind` is a stable identifier of both the widget and its place in the
 * saved layout.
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
  ...fixedViews.map((view) => {
    return {
      kind: view.kind,
      label: view.label,
      group: view.group,
      create: (): Widget => {
        return new VueWidget(FixedViewWidget, { mode: view.mode })
      },
    }
  }),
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
