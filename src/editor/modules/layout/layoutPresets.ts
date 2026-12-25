import { emptyLayout, type ChildSize, type LayoutNode } from './layoutNode.ts'
import { WIDGET_KINDS } from './widgetKinds.ts'

/**
 * The identifier of a preset of the dock layout.
 */
export type PresetId = 'custom' | 'editor' | 'entities' | 'lighter' | 'painter' | 'rooms' | 'rooms-editor' | 'viewer'

/**
 * One factory preset of the layout.
 */
export type FactoryPreset = {
  /**
   * The identifier the header selects it by.
   */
  readonly id: PresetId
  /**
   * The name shown in the dropdown of the header.
   */
  readonly label: string
  /**
   * The tree the preset puts on the dock.
   */
  readonly layout: LayoutNode
}

/**
 * The height of the row of the undo and redo buttons, in pixels.
 *
 * @remarks
 * The buttons are 22 px high with 8 px of padding around them, and the owner asked for a **locked** 60 px row: under
 * the uv mapper in the `Painter` (2026-11-06), and under the polygon inspector in the `Editor` (2026-11-09), so the two
 * steps of the history are a click away from the work.
 */
const UNDO_ROW_HEIGHT = 60

/**
 * The height of the entity editor over the entity inspector, in pixels.
 *
 * @remarks
 * The owner's size for the first widget of the entity work (2026-11-26): **350 × 200**, locked, in the left column of
 * the `Entities` preset, so the list under it takes the rest of the column without a lock of its own.
 */
const ENTITY_EDITOR_HEIGHT = 200

/**
 * The height of the undo and redo row of the `Editor` preset, in pixels.
 *
 * @remarks
 * The owner's plate (2026-11-21): the row under the group inspector, 350 wide and 50 high, with the two steps of the
 * history a click away from the settings.
 */
const EDITOR_UNDO_ROW_HEIGHT = 50

/**
 * The height of the Translate Snapping Controls widget of the `Editor` preset, in pixels.
 *
 * @remarks
 * The owner's plate (2026-11-21): the settings row is the master switch and the three snap types with enough air for the
 * power buttons and the threshold (the widget's old name was Edit Settings). It is 350 by **160** since 2026-11-23, and
 * the group inspector takes the room under the CSG operations.
 */
const EDIT_SETTINGS_HEIGHT = 160

/**
 * The height of the CSG Operations widget of the `Editor` preset, in pixels.
 *
 * @remarks
 * The first editor slice of the CSG (TODO 206): two volume slots and the four operations on the right column. The owner
 * had not sized it yet; 200 gives the two rows of the slots and the two rows of the buttons room, and the group
 * inspector takes what is left.
 */
const CSG_OPERATIONS_HEIGHT = 200

/**
 * The height of the temporary Anchor Controls widget of the `Editor` preset, in pixels.
 *
 * @remarks
 * The owner's temporary anchor panel (2026-12-20): the show/hide eye, the mode dropdown, the hint under it and the
 * eye of the vertical ticks. The 200 leaves room for the three rows and the hint, and the group inspector takes what
 * the other locks leave.
 */
const ANCHOR_CONTROLS_HEIGHT = 200

/**
 * The height of the lighting controls of the `Lighter` preset, in pixels.
 *
 * @remarks
 * The widget has the profile, the luminosity (the flat and the rainbow profiles have one of their own), the static and
 * dynamic light switches, the particles and the flat normals switch. The owner raised the box of the preset to 180
 * (2026-12-19): the flat normals joined the rows, and the extra height keeps them in the middle with air around them.
 */
const LIGHTING_CONTROLS_HEIGHT = 180

/**
 * The height of the Normals Controls widget of the `Lighter` preset, in pixels.
 *
 * @remarks
 * The owner moved the normals from the `Editor` preset to the `Lighter` one on 2026-12-19: they sit under the global
 * lighting controls, locked to 120 high, and the group inspector takes their old place in the `Editor` column.
 */
const LIGHTER_NORMALS_HEIGHT = 120

/**
 * A child of a split that follows the layout, as a share of the space the locks leave.
 *
 * @remarks
 * The ratio is the share of the space the locks leave, and the free children of a split share it between themselves:
 * the tree the dock is read back from normalizes them to **one**, so a preset writes them that way too, or the header
 * would take the preset for a modified layout (`layoutEquals`).
 *
 * @param ratio The share of the free space.
 *
 * @returns The size spec of a free child.
 */
function auto(ratio: number): ChildSize {
  return { kind: 'auto', ratio }
}

/**
 * A child of a split that keeps a pixel size along the axis of the split.
 *
 * @remarks
 * The size is the **lock** of the widget, and it is not one number but the axis of the split it sits in: a child of a
 * horizontal split is locked to a width, a child of a vertical one to a height. A widget locked to a box therefore has
 * a `fixed` size on **two** levels of the tree — the width on the horizontal split and the height on the vertical one —
 * and the pass reads the two sides back as one box (`applyLocks`). A widget with a split on one axis only (the key help
 * of the viewer, beside the view) has a `fixed` size on that level alone and keeps the side, the other one follows the
 * dock (2026-11-25, the owner). The presets below are spelled out with what the owner measured (the sizes on the badge
 * of the plate, 2026-11-01).
 *
 * @param px The size along the axis of the split.
 *
 * @returns The size spec of a locked child.
 */
function fixed(px: number): ChildSize {
  return { kind: 'fixed', px }
}

/**
 * The height of the top view of the `Editor` preset, in pixels.
 *
 * @remarks
 * The owner's plate (2026-11-21): the plan is 350 by 300, and the two elevations take the rest of the column under it.
 */
const EDITOR_TOP_VIEW_HEIGHT = 300

/**
 * The layout for the level work: the three fixed views on the left, the walkable view in the middle and the settings
 * and the groups on the right.
 *
 * @remarks
 * The owner arranged this one in the editor (2026-11-21, the plate of the layout): the left column is three instances
 * of the Fixed View widget, locked to 350 wide; the top view is locked to 300 high, and the left and front views take
 * the rest of the column under it. The three instances use the same kind, which shows the multiple-widget support of
 * the layout. The middle column is the **walkable view alone**: the camera form is not in this layout (the pose of
 * the view is on its HUD), so no widget of the middle is locked and it takes what the two columns leave. The right
 * column is locked to 350 wide: the undo and redo row to 50, the **Translate Snapping Controls** to 160 and the
 * **CSG Operations** to 200; the group inspector takes what the locks leave, and the temporary **Anchor Controls**
 * sits under it, locked to 200 (2026-12-20).
 *
 * The locks are the sizes the owner read off the badge of the plate in the edit mode (2026-11-01, and the plate of
 * 2026-11-21 for this arrangement). The three fixed views came back on 2026-12-25, as three instances of the one
 * Fixed View widget.
 */
export const editorLayout: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [fixed(350), auto(1), fixed(350)],
  children: [
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(EDITOR_TOP_VIEW_HEIGHT), auto(0.5), auto(0.5)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.fixedView },
        { type: 'widget', kind: WIDGET_KINDS.fixedView, instance: `${WIDGET_KINDS.fixedView}#left` },
        { type: 'widget', kind: WIDGET_KINDS.fixedView, instance: `${WIDGET_KINDS.fixedView}#front` },
      ],
    },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [
        fixed(EDITOR_UNDO_ROW_HEIGHT),
        fixed(EDIT_SETTINGS_HEIGHT),
        fixed(CSG_OPERATIONS_HEIGHT),
        auto(1),
        fixed(ANCHOR_CONTROLS_HEIGHT),
      ],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.undoRedo },
        { type: 'widget', kind: WIDGET_KINDS.editSettings },
        { type: 'widget', kind: WIDGET_KINDS.csgOperations },
        { type: 'widget', kind: WIDGET_KINDS.groupInspector },
        { type: 'widget', kind: WIDGET_KINDS.anchorControls },
      ],
    },
  ],
}

/**
 * The height of the light editor of the `Lighter` preset, in pixels.
 *
 * @remarks
 * The light work reads the fields of one light, and the editor's conditions (the fire, the flare) add rows to it: the
 * owner measured the box at **580** (2026-11-23, the largest state: the flicker, the four numbers of the fire and the
 * flare all open, with the rule above the fields). The color picker of the same day (the patch beside the sliders, no
 * hex) took a row off the fields, and the undo row moved to the top of the column: the list under the editor takes what
 * is left.
 */
const LIGHTER_EDITOR_HEIGHT = 580

/**
 * The height of the undo row of the `Lighter` preset, in pixels.
 *
 * @remarks
 * The owner's plate (2026-11-23): the same 50 as the undo row of the `Editor`, at the top of the left column, over the
 * light editor: the color picker took a row off the fields, and the freed space is the undo's.
 */
const LIGHTER_UNDO_ROW_HEIGHT = 50

/**
 * The height of the jump row of the `Lighter` preset, in pixels.
 *
 * @remarks
 * The owner's plate (2026-11-23): the jump moved from the camera row to the bottom of the right column (350 by 60),
 * under the top view.
 */
const LIGHTER_JUMP_HEIGHT = 60

/**
 * The layout of the light work: the light editor and its list on the left, the view in the middle, the controls on the
 * right.
 *
 * @remarks
 * The owner's arrangement (2026-11-23): the **left** column, top down: the **undo row** (350 by 50), the **Light
 * Editor** at 350 by 580 (its fields are conditional, and a fire light brings four rows), and the **Light Inspector**
 * taking the rest. The middle is the **walkable view** alone (2026-11-23, the owner: the camera form is not needed in
 * this layout; the light work reads the lights on the view, and the camera is moved by the pointer lock and the
 * inspector). The **right** column, top down: the **Global Lighting Controls** (350 by 180), the **Normals Controls**
 * (350 by 120, locked), the **top view** taking the rest (the plan of the level), and the **jump row** (350 by 60) at
 * the bottom. The left and the front views left the preset with this plate: the light work reads the lights and the
 * walkable view, and the top view is the plan it needs. The normals joined the column on 2026-12-19.
 */
export const lighterLayout: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [fixed(350), auto(1), fixed(350)],
  children: [
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(LIGHTER_UNDO_ROW_HEIGHT), fixed(LIGHTER_EDITOR_HEIGHT), auto(1)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.undoRedo },
        { type: 'widget', kind: WIDGET_KINDS.lightEditor },
        { type: 'widget', kind: WIDGET_KINDS.lightInspector },
      ],
    },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(LIGHTING_CONTROLS_HEIGHT), fixed(LIGHTER_NORMALS_HEIGHT), auto(1), fixed(LIGHTER_JUMP_HEIGHT)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.lightingControls },
        { type: 'widget', kind: WIDGET_KINDS.normalsControls },
        { type: 'widget', kind: WIDGET_KINDS.fixedView },
        { type: 'widget', kind: WIDGET_KINDS.jumpToLocation },
      ],
    },
  ],
}

/**
 * The layout for looking at a level: the keys on the left, the walkable view in the middle and the plan, the jump, the
 * numbers of the renderer and the minimap in the right column.
 *
 * @remarks
 * - the keys take the **left** column, locked to 350 wide (2026-11-15, the owner): they are the reference of the reader,
 * so they sit beside the view at every row, not under a column of widgets
 * - the **clipboard inspector** is under the keys, locked to 350 x 400 (2026-12-01, the owner): the copy and the paste
 * are a step away from the keys, and the keys keep the rest of the column, free along the height
 * - the middle column is the walkable view, the whole height of the dock: this layout is not for editing, it is for
 * walking around and reading the number under the crosshair
 * - the right column is locked to 350 wide, the same as the left one (2026-11-22, the owner): the plan to 403 high, the
 * jump to 70, and the numbers of the renderer take what the two locks leave; the minimap sits at the bottom right,
 * under the numbers, locked to 340 high (2026-12-23, the owner)
 *
 * The locks are the sizes the owner read off the badge of the plate (2026-11-01).
 */
export const viewerLayout: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [fixed(350), auto(1), fixed(350)],
  children: [
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [auto(1), fixed(400)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.keyboardShortcuts },
        { type: 'widget', kind: WIDGET_KINDS.clipboard },
      ],
    },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(403), fixed(70), auto(1), fixed(340)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.fixedView },
        { type: 'widget', kind: WIDGET_KINDS.jumpToLocation },
        { type: 'widget', kind: WIDGET_KINDS.renderPerformance },
        { type: 'widget', kind: WIDGET_KINDS.minimap },
      ],
    },
  ],
}

/**
 * The height of the Face Flag Mapper widget of the `Painter` preset, in pixels.
 *
 * @remarks
 * The owner set it to 350 on 2026-12-19: the flags, the blend and the merge button fit in it, and the selection
 * inspector takes the room the locks leave above it.
 */
const FACE_FLAG_MAPPER_HEIGHT = 350

/**
 * The layout of the texture work: the two inspectors on the left, the walkable view in the middle, and the uv mapper,
 * the steps of the history and the texture list on the right.
 *
 * @remarks
 * The owner arranged this one in the editor (2026-11-04): the column of the work is the **right** one — the texture list
 * with the uv mapper above it — and the left column has the two inspectors. The numbers are the sizes he read off the
 * plates of the edit mode: the polygon inspector 185 high and the uv mapper 430; both columns are 350 wide
 * (2026-11-22, the owner).
 * The **keys left the preset** (2026-11-16, the owner): the selection inspector takes the room under the polygon
 * inspector, which is the list the painter works from. The **Face Flag Mapper** joined the column under the selection
 * inspector on 2026-12-19, locked to 350 high. The **undo and redo** row under the uv mapper is his later request
 * (2026-11-06): a locked 60 px strip, so the two steps of the history are a click away from the texture work.
 * The painters do not need the fixed view, and the middle column is the **walkable view alone**: the camera form
 * is not in this layout (the pose of the view is on its HUD), so no widget of the middle is locked and it takes what
 * the two columns leave.
 */
export const painterLayout: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [fixed(350), auto(1), fixed(350)],
  children: [
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(185), auto(1), fixed(FACE_FLAG_MAPPER_HEIGHT)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.polygonInspector },
        { type: 'widget', kind: WIDGET_KINDS.selectionInspector },
        { type: 'widget', kind: WIDGET_KINDS.faceFlagMapper },
      ],
    },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(430), fixed(UNDO_ROW_HEIGHT), auto(1)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.uvMapper },
        { type: 'widget', kind: WIDGET_KINDS.undoRedo },
        { type: 'widget', kind: WIDGET_KINDS.textures },
      ],
    },
  ],
}

/**
 * The layout of the room work: the statistics, the walkable view and the rooms.
 *
 * @remarks
 * The owner measured the layout of the round (2026-11-13): the statistics at **200** high and the selection inspector
 * under it on the left, the walkable view in the middle, and the top view at **260** on the right; both columns are
 * **350** wide (2026-11-22, the owner). The undo and
 * redo row takes its **60** there (2026-11-17, the owner: the steps of the work under the plan), and the room inspector
 * takes what the two locks leave. The walkable view's own readout carries the camera (the camera controls widget is not
 * on this layout), and the room map is the surface the round works on.
 *
 * The `Rooms` name is what the header shows (2026-11-07, the owner). The **Selection Inspector** stays under the
 * numbers (2026-11-10): the fill of the selection paints the faces turned toward the camera only, so a fill that takes
 * a whole room also takes the faces behind the camera, and the count of the widget is what says how much came along.
 */
export const roomsLayout: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [fixed(350), auto(1), fixed(350)],
  children: [
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(200), auto(1)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.mapStatistics },
        { type: 'widget', kind: WIDGET_KINDS.selectionInspector },
      ],
    },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(260), fixed(UNDO_ROW_HEIGHT), auto(1)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.fixedView },
        { type: 'widget', kind: WIDGET_KINDS.undoRedo },
        { type: 'widget', kind: WIDGET_KINDS.roomInspector },
      ],
    },
  ],
}

/**
 * The layout of the entity work: the rooms preset, copied.
 *
 * @remarks
 * The owner asked for a copy of the rooms layout (2026-11-22) and then rearranged it for the entity work: the **entity
 * list** is the **left column** (in place of the statistics and the selection inspector), the walkable view is the
 * middle, and the right column is the plan, the history and the **selection inspector** (in the place the list had in the
 * copy, for a while). The tree is written out (and not cloned from the rooms one) so the two layouts can part ways.
 *
 * The **entity editor** came over the list (2026-11-26, the owner): the 350 wide column is split in two, the editor takes
 * a locked **200** at the top and the list what is left, so the editor keeps its size and the list does not have to be
 * locked (the count of the entities needs the room more than the editor does). The editor is the first write of an
 * entity: the drop to the floor of TODO 199, and the spawn of the player.
 */
export const entitiesLayout: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [fixed(350), auto(1), fixed(350)],
  children: [
    // the left column: the editor of the picked entity over the list of them (the owner, 2026-11-26)
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(ENTITY_EDITOR_HEIGHT), auto(1)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.entityEditor },
        // the list takes the whole rest of the column: it is the read of the entities, and the editor above it is the
        // write of one (the owner, 2026-11-22: the entity work reads the entities and not the numbers of the level)
        { type: 'widget', kind: WIDGET_KINDS.entityList },
      ],
    },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(260), fixed(UNDO_ROW_HEIGHT), auto(1)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.fixedView },
        { type: 'widget', kind: WIDGET_KINDS.undoRedo },
        // the selection inspector takes the place the list had in the copy of the rooms layout, for a while (the
        // owner, 2026-11-22): the pick of an entity is TODO 240, and until then the faces of the selection are the
        // read of the work
        { type: 'widget', kind: WIDGET_KINDS.selectionInspector },
      ],
    },
  ],
}

/**
 * The width of the `.rooms` editor column of the `Rooms Editor` preset, in pixels.
 *
 * @remarks
 * The owner's request (2026-12-05): the source is the work of the layout, so it takes the wider side of the dock. The
 * number is the first plate of the preset; the author rearranges it on the layout and the header keeps the arrangement
 * under this preset.
 */
const ROOMS_EDITOR_WIDTH = 560

/**
 * The height of the undo and redo row of the `Rooms Editor` preset, in pixels.
 *
 * @remarks
 * The same 50 as the row of the `Editor` and the `Lighter`, over the `.rooms` editor: the steps of the level are a click
 * away from the source, and the text itself keeps its own undo (the native one of the field).
 */
const ROOMS_EDITOR_UNDO_ROW_HEIGHT = 50

/**
 * The layout of the `.rooms` work: the source on the left, the walkable view in the middle.
 *
 * @remarks
 * The owner's request (2026-12-05): the `.rooms` editor and the undo and redo row are on one layout with the walkable
 * view, so the text and the level are seen together. The text takes the left column (the work is the source), the row
 * of the history sits over it, and the walkable view takes what the column leaves.
 */
export const roomsEditorLayout: LayoutNode = {
  type: 'split',
  orientation: 'horizontal',
  sizes: [fixed(ROOMS_EDITOR_WIDTH), auto(1)],
  children: [
    {
      type: 'split',
      orientation: 'vertical',
      sizes: [fixed(ROOMS_EDITOR_UNDO_ROW_HEIGHT), auto(1)],
      children: [
        { type: 'widget', kind: WIDGET_KINDS.undoRedo },
        { type: 'widget', kind: WIDGET_KINDS.roomsEditor },
      ],
    },
    { type: 'widget', kind: WIDGET_KINDS.view3d },
  ],
}

/**
 * The layout the editor starts with.
 *
 * @remarks
 * It is the **`Viewer`** (2026-10-31, the owner's decision): the editor opens on the walkable view, with the keys on
 * the left and the fixed view beside it. The `Editor` preset — the fixed view, the camera row and the numbers —
 * is one click away in the dropdown of the header.
 */
export const defaultLayout: LayoutNode = viewerLayout

/**
 * The layout of an empty dock: the `Blank` preset.
 *
 * @remarks
 * The owner's request (2026-11-06): a layout with **no widget at all**, so the dock starts as a bare canvas and every
 * widget of it is dragged in from the picker. The dock shows the invitation of `Dock.vue` in the middle while it is
 * empty, locked and unlocked alike.
 */
export const customLayout: LayoutNode = emptyLayout

/**
 * The presets the header offers, in the order of the dropdown.
 *
 * @remarks
 * The `Viewer` is first because it is the one the editor starts with ({@link defaultLayout}): the row of the active
 * layout is the top of the list, so the dropdown opens on the entry the header shows. The `Editor` (the layout of the
 * level work) follows it, the `Painter` (the texture work, 2026-11-04) and the `.rooms Editor` (2026-12-05) close the
 * factory ones, and the `Blank` ({@link customLayout}, 2026-11-06; `Custom` until the owner renamed it) is the last row:
 * the empty dock the user builds on his own. The identifier of that row stays `custom`, because it is the key the
 * browser stores the active layout and its history under.
 */
export const factoryPresets: readonly FactoryPreset[] = [
  { id: 'viewer', label: 'Viewer', layout: viewerLayout },
  { id: 'editor', label: 'Editor', layout: editorLayout },
  { id: 'painter', label: 'Painter', layout: painterLayout },
  { id: 'rooms', label: 'Rooms', layout: roomsLayout },
  { id: 'lighter', label: 'Lighter', layout: lighterLayout },
  { id: 'entities', label: 'Entities', layout: entitiesLayout },
  { id: 'rooms-editor', label: '.rooms Editor', layout: roomsEditorLayout },
  { id: 'custom', label: 'Blank', layout: customLayout },
]

/**
 * Finds a factory preset by its identifier.
 *
 * @param id The identifier to look up.
 *
 * @returns The preset, or `undefined` when the identifier is unknown.
 */
export function factoryPreset(id: string): FactoryPreset | undefined {
  return factoryPresets.find((preset) => {
    return preset.id === id
  })
}
