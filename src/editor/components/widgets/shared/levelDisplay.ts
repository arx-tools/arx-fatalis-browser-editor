import { computed, type ComputedRef, type ShallowRef } from 'vue'
import { isAnchorsVisible } from '../../../modules/anchors/anchorMode.ts'
import { onKeyboardAction, onKeyboardToggle, startKeyboard } from '../../../modules/keyboard/keyboard.ts'
import { isTexturesVisible, setTexturesVisible } from '../../../modules/level/edit/levelTextures.ts'
import { persistedRef } from '../../../modules/persistedRef/persistedRef.ts'

/**
 * Whether the wireframe of the level is drawn over the mesh.
 *
 * @remarks
 * It is a **view preference**: a `persistedRef` in the `localStorage`, so the editor comes back the way it
 * was left, and not in the url (a shared link shows the level the way the reader wants it). The widgets read
 * it, so the walkable view and the fixed view draw the same wireframe at the same time. The default is
 * off: the wireframe is a debug aid, not the look of the level.
 */
export const isWireframeVisible = persistedRef<boolean>({
  key: 'wireframeVisible',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Whether the wireframe of the level shows the export tile grid.
 *
 * @remarks
 * The export grid is the child of the wireframe: it only says which lines the wireframe draws, so it has no effect while
 * the wireframe is off. With the grid on, the lines follow the baked polygons (the tile grid the export writes); with it
 * off, the lines of the model faces of a `.rooms` source show the large faces before the bake. The switch belongs to the
 * `.rooms` editor, and has no keyboard shortcut of its own.
 */
export const isExportGridVisible = persistedRef<boolean>({
  key: 'exportGridVisible',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Whether the mesh of the level is drawn.
 *
 * @remarks
 * The same kind of switch as the wireframe: a view preference in a `persistedRef`, without the url and the
 * localStorage. Turning it off leaves the wireframe (and the selection's overlays) on the scene, which is the
 * way to read the shape of a level without the surfaces in the way.
 */
export const isMeshVisible = persistedRef<boolean>({
  key: 'meshVisible',
  defaultValue: true,
  persistInLocalStorage: true,
})

/**
 * Whether the faces of the level can be picked.
 *
 * @remarks
 * The pick reads the **meshes**, not the pixels: a hidden mesh stays in the scene, and a ray through a face the author
 * does not see would take it (2026-12-01, the owner: the level was hidden with `M`, and a click took a face of it). The
 * wireframe is the shape of the level on the screen, so it counts as a visible level: a face can be picked while the
 * lines stand in the place of the mesh. A view with neither has nothing to pick.
 *
 * @returns True while the mesh or the wireframe of the level is drawn.
 */
export function isLevelPickable(): boolean {
  return isMeshVisible.value || isWireframeVisible.value
}

/**
 * Whether the level is drawn as a map of its rooms.
 *
 * @remarks
 * It is a view preference like the wireframe: a `persistedRef` in the `localStorage`, so the editor comes back
 * the way it was left. The rooms are colored so that two rooms joined by a portal never share a color (see
 * `generator/rooms.ts`), and every face takes a flat color of its room: the textures are not drawn while the map
 * is on, because the point is to see the rooms of the level.
 */
export const isRoomColorsVisible = persistedRef<boolean>({
  key: 'roomColorsVisible',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Whether the outline of the portals of the level is drawn.
 *
 * @remarks
 * It is a view preference like the room map: a `persistedRef` in the `localStorage`, so the editor comes back the way
 * it was left. The outline shows where the game joins two rooms, which is the first read of a portal before the room
 * and portal round makes them editable. Like the room map it sits under the mesh: it is not drawn while that is off.
 */
export const isPortalsVisible = persistedRef<boolean>({
  key: 'portalsVisible',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Whether the light sources of the level are drawn as markers.
 *
 * @remarks
 * The lights are the `map.lights` of the LLF: the walkable view draws them as sparkles that keep the color of the light
 * and take their size from its `fallStart`, and the fixed views as fixed yellow dots. It is a view preference like the
 * others, in the `localStorage`, so the editor comes back the way it was left. The default is off: the markers are a
 * debug aid, not the look of the level.
 */
export const isLightsVisible = persistedRef<boolean>({
  key: 'lightsVisible',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Whether the normals of the level are drawn.
 *
 * @remarks
 * The normals are a debug aid like the wireframe: a line in the middle of every face and one on every corner, built by
 * `normalsOverlay.ts`. Only the walkable view draws them (2026-11-23, the owner): the fixed views keep their flat map.
 * The switch is a view preference in the `localStorage`, and the mode of the lines (face, vertex or both) is a
 * preference of its own (`normalsMode`). The default is off. The `N` toggles it (TODO 277).
 */
export const isNormalsVisible = persistedRef<boolean>({
  key: 'normalsVisible',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Whether the entities of the level are drawn.
 *
 * @remarks
 * The entities are the interactive objects of the DLF, and the editor draws the ones the level holds (today the door of
 * level 0, the models of TODO 235). The switch is a view preference like the others, and its default is **on**: the
 * entities are part of the level, not a debug aid. The `E` toggles it (2026-11-22, the owner: the first slice of
 * TODO 239).
 */
export const isEntitiesVisible = persistedRef<boolean>({
  key: 'entitiesVisible',
  defaultValue: true,
  persistInLocalStorage: true,
})

/**
 * Whether the hidden entities of the level are drawn.
 *
 * @remarks
 * The first load of a level leaves the entities of a hidden group and the ones the scripts hide with `OBJECT_HIDE` off
 * the game's view, and the editor follows that state: the models stay in the scene, so the pick and the outline can
 * still reach an entity the author selected from the list, while the renderer leaves them out. The switch is a view
 * preference like the others, in the `localStorage`, and its default is **off**: showing the hidden models is an aid,
 * not the look of the level (TODO 477).
 */
export const showHiddenEntities = persistedRef<boolean>({
  key: 'showHiddenEntities',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Whether the zones of the level are drawn.
 *
 * @remarks
 * The zones are the named regions of the DLF (`zones`), and the editor draws their polygons as a translucent fill and a
 * line over the mesh. The switch is a view preference like the portals and the room map, in the `localStorage`, and its
 * default is off: a zone is a read of the level, not the look of it. The `Z` shows them (2026-11-30, the owner).
 */
export const isZonesVisible = persistedRef<boolean>({
  key: 'zonesVisible',
  defaultValue: false,
  persistInLocalStorage: true,
})

/**
 * Turns the zones of the level on or off.
 *
 * @remarks
 * The zones are a read of the level of their own: the outline of a region is useful on the plain mesh and with the mesh
 * off, so the switch does not wait for the mesh. It keeps its value, so a view that comes back finds the zones the way
 * it left them.
 */
export function toggleZones(): void {
  isZonesVisible.value = !isZonesVisible.value
}

/**
 * Whether the fogs of the level are drawn.
 *
 * @remarks
 * The fogs are the volumes of the DLF (`fogs`), and the editor draws them as translucent spheres at their place. The
 * switch is a view preference like the zones, in the `localStorage`, and its default is **on**: the fog is a read of the
 * level the author wants to see without turning it on first (2026-11-30, the owner). The `F` toggles it.
 */
export const isFogsVisible = persistedRef<boolean>({
  key: 'fogsVisible',
  defaultValue: true,
  persistInLocalStorage: true,
})

/**
 * Turns the fogs of the level on or off.
 *
 * @remarks
 * The fogs are a read of the level of their own: the volume is useful on the plain mesh and with the mesh off, so the
 * switch does not wait for the mesh. It keeps its value, so a view that comes back finds the fog the way it left it.
 */
export function toggleFogs(): void {
  isFogsVisible.value = !isFogsVisible.value
}

/**
 * The switches of the View section of the key help, with the value each one starts from.
 *
 * @remarks
 * The list is the single place a view switch is added: the key help draws its rows from it, and
 * {@link resetViewSwitches} puts every one of them back, so a switch added here is resettable without
 * touching the widget.
 */
export const viewSwitches = {
  mesh: { ref: isMeshVisible, defaultValue: true },
  textures: { ref: isTexturesVisible, defaultValue: true },
  wireframe: { ref: isWireframeVisible, defaultValue: false },
  exportGrid: { ref: isExportGridVisible, defaultValue: false },
  roomColors: { ref: isRoomColorsVisible, defaultValue: false },
  portals: { ref: isPortalsVisible, defaultValue: false },
  zones: { ref: isZonesVisible, defaultValue: false },
  fogs: { ref: isFogsVisible, defaultValue: true },
  lights: { ref: isLightsVisible, defaultValue: false },
  normals: { ref: isNormalsVisible, defaultValue: false },
  entities: { ref: isEntitiesVisible, defaultValue: true },
  anchors: { ref: isAnchorsVisible, defaultValue: false },
} as const satisfies Record<string, { readonly ref: ShallowRef<boolean>; readonly defaultValue: boolean }>

/**
 * The name of a switch of the View section.
 */
export type ViewSwitch = keyof typeof viewSwitches

/**
 * Whether every view switch is on the value it starts from.
 *
 * @remarks
 * The reset button of the key help is disabled while it is: there is nothing to put back, and a button that
 * does nothing is worse than a button that says it can not.
 */
export const isViewAtDefault: ComputedRef<boolean> = computed(() => {
  return Object.values(viewSwitches).every(({ ref, defaultValue }) => {
    return ref.value === defaultValue
  })
})

/**
 * Puts every view switch back to the value it starts from.
 *
 * @remarks
 * The default of the view is the plain level: the mesh is on, and every overlay is off. This is what the
 * reset button of the key help calls, and what a reader wants after a round of debugging.
 */
export function resetViewSwitches(): void {
  for (const { ref, defaultValue } of Object.values(viewSwitches)) {
    ref.value = defaultValue
  }
}

/**
 * Turns the room map on or off.
 *
 * @remarks
 * The room map sits under the mesh: it is not drawn without it, so this does not turn it on either. The switch keeps
 * its value, so turning the mesh back on brings the map back the way it was left.
 *
 * The key help (`R`) and the title of the room inspector call this one: a switch with two doors, so the two can not
 * disagree about whether the map is on.
 */
export function toggleRoomColors(): void {
  if (!isMeshVisible.value) {
    return
  }

  isRoomColorsVisible.value = !isRoomColorsVisible.value
}

/**
 * Turns the outline of the portals on or off.
 *
 * @remarks
 * The outline sits over the mesh, like the room map: it is not drawn without it, so this does not turn it on either.
 * The switch keeps its value, so turning the mesh back on brings the outline back the way it was left.
 */
export function togglePortals(): void {
  if (!isMeshVisible.value) {
    return
  }

  isPortalsVisible.value = !isPortalsVisible.value
}

/**
 * Turns the textures of the faces on or off.
 *
 * @remarks
 * The textures sit under the mesh like the room map and the portals: a face without its mesh has nothing to draw them
 * on, so the switch does not turn them on without it. The switch keeps its value, so turning the mesh back on brings the
 * textures back the way they were left.
 */
export function toggleTextures(): void {
  if (!isMeshVisible.value) {
    return
  }

  setTexturesVisible(!isTexturesVisible.value)
}

/**
 * Turns the light markers on or off.
 *
 * @remarks
 * The markers do not sit over the mesh like the room map or the portals: a light source is a point of the level, so the
 * switch works while the mesh is off too.
 */
export function toggleLights(): void {
  isLightsVisible.value = !isLightsVisible.value
}

/**
 * Starts the parts of the editor that belong to no widget.
 *
 * @remarks
 * The keyboard is started here and not in the walkable view: the wireframe switch works in the fixed
 * views too, and a layout may not hold a walkable one. Registering a toggle twice would only replace the
 * handler, so a second start is harmless.
 */
export function startLevelDisplay(): void {
  startKeyboard()
  onKeyboardToggle('toggleWireframe', isWireframeVisible)
  onKeyboardToggle('toggleMesh', isMeshVisible)
  onKeyboardAction('toggleRooms', toggleRoomColors)
  onKeyboardAction('togglePortals', togglePortals)
  onKeyboardAction('toggleZones', toggleZones)
  onKeyboardAction('toggleFogs', toggleFogs)
  onKeyboardAction('toggleTextures', toggleTextures)
  onKeyboardToggle('toggleLights', isLightsVisible)
  onKeyboardToggle('toggleNormals', isNormalsVisible)
  onKeyboardToggle('toggleEntities', isEntitiesVisible)
  onKeyboardToggle('toggleAnchors', isAnchorsVisible)
}
