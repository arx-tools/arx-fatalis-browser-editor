<script setup lang="ts">
import { computed, nextTick, onMounted, watch } from 'vue'
import HelpPopup from './components/HelpPopup.vue'
import Dock from './components/Dock.vue'
import EditorHeader from './components/EditorHeader.vue'
import LoadingOverlay from './components/LoadingOverlay.vue'
import PersistenceNotice from './components/PersistenceNotice.vue'
import MissingMapPrompt from './components/MissingMapPrompt.vue'
import EntityScriptsModal from './components/widgets/EntityListWidget/EntityScriptsModal.vue'
import { startEditModes } from './components/widgets/shared/editModes.ts'
import { startLevelDisplay } from './components/widgets/shared/levelDisplay.ts'
import { startSnapModifier } from './components/widgets/shared/snapping.ts'
import { startAnchors } from './modules/anchors/anchorGraphStore.ts'
import { startHelpPopup } from './modules/help/helpPopup.ts'
import { startDynamicLights } from './modules/level/edit/dynamicLights.ts'
import { startParticles } from './modules/particles/controller.ts'
import { startLightFlares } from './modules/lightFlares/controller.ts'
import { startLevelEditing } from './modules/level/edit/editing.ts'
import { startPortalGeneration } from './modules/rooms/portalSync.ts'
import { startRoomsDraft } from './modules/roomsDsl/liveDraft.ts'
import { startRoomsSourceHistory } from './modules/roomsDsl/sourceHistory.ts'
import { startSelection } from './modules/selection/selectionStore.ts'
import { startClipboard } from './modules/selection/clipboard.ts'
import { startDeleteSelection } from './modules/selection/deleteSelection.ts'
import { startFaceStepping } from './modules/selection/faceStepping.ts'
import { startLevelTextures } from './modules/level/edit/levelTextures.ts'
import { prepareLoadedMap, startLighting } from './modules/level/edit/lighting.ts'
import { MAP_PARAMETER, mapIdFromUrl, mapSlugOf, storedMapId } from './modules/level/source/maps/mapId.ts'
import { levelStore } from './modules/level/edit/levelStore.ts'
import { entityModelsLoad } from './modules/level/entities/entityModelsLoad.ts'
import { entityRowsOf } from './modules/level/entities/entityRows.ts'
import { t } from './modules/i18n/i18n.ts'
import { entityScriptPathsOf, PLAYER_SCRIPT_PATH } from './modules/level/entities/interactiveModel/paths.ts'
import { closeEntityScripts, scriptDialogTarget } from './modules/entities/entityScriptDialog.ts'
import { startTextureCatalog } from './modules/textures/textureCatalog.ts'
import {
  DATA_DIR_PARAMETER,
  dataDirFromUrl,
  dataDirKind,
  hasDataDir,
  startDataDir,
} from './modules/level/source/dataDir.ts'
import { starterLevelSource, zipUrlFromUrl } from './modules/level/source/levelSource.ts'
import {
  arxLevels,
  adoptEditorFilesOf,
  applyRoomsDraftOfLevel,
  adoptHistoryOf,
  availableMapIdOf,
  currentMapId,
  currentMapManifest,
  currentMapSettings,
  DEFAULT_MAP_ID,
  hasChangesOf,
  loadCustomMaps,
  MAP_GROUP_PREFIXES,
  mapNeedingDataDir,
  missingDataDirMapOf,
  moveCameraToPoseOfOpen,
  rememberStartupMapId,
  rememberStartupPose,
  requestedMapId,
  openMap,
  refreshDataDir,
  rememberCustomMap,
  restorePersistedHistory,
  setStartupSource,
  startMapPersistence,
  zipManifestOf,
  zipSettingsOf,
} from './modules/level/source/maps.ts'
import { migrateLegacyPose } from './modules/level/source/maps/mapPoses.ts'
import { startFaceGroups } from './modules/groups/groupStart.ts'
import { loadRoomNamesOf, startRoomNames } from './modules/rooms/roomNamesStart.ts'
import { startRoomSelection } from './modules/rooms/roomSelection.ts'
import { startCurrentRoom } from './modules/rooms/roomUnderCrosshair.ts'
import { startPoseTracking } from './modules/level/source/maps/poseTracking.ts'
import { startMapHistoryPersistence } from './modules/history/mapHistoryPersistence.ts'
import { getUrlAdapter, writeUrlValue } from './modules/persistedRef/url.ts'
import { isZipLevelSource } from './modules/level/source/zipSource.ts'
import { provideEditorShell } from './modules/shell/editorShellContext.ts'

// the dock builds the shell when it is mounted, the header reads it from here
provideEditorShell()

/**
 * Whether a level is on its way in: the editor is covered while it is, with the words of the wait over the cover.
 *
 * @remarks
 * The cover is the shape the modal uses (black at 45%), and the words are white on it: the status line of the
 * walkable view is far too quiet for a wait that takes a level of the game with thirty textures.
 */
const isLevelLoading = computed(() => {
  return levelStore.status.value === 'loading'
})

/**
 * Whether the entity models of the level are still on their way in.
 *
 * @remarks
 * The models come after the mesh: the cover stays up until the last of them is in the scene, so the author does not
 * look at a level of entities that are about to appear (2026-12-29, the owner).
 */
const isEntityModelsLoading = computed(() => {
  return entityModelsLoad.value !== undefined
})

// The level is loaded by the app and not by the 3D view: the widget comes and goes with the dock, and
// the map has to survive that (a layout reset rebuilds every widget). Starting it here also means the
// level is on its way before the dock asks for it.
onMounted(async () => {
  // the switches and the help start before the data directory of the browser is read: the dock is on the screen by then,
  // and a key pressed in that gap (the E of the entities, the H of the help) has to be heard (2026-11-22, the e2e of the
  // help popup was the one that found the gap)
  startLevelDisplay()
  startEditModes()
  startHelpPopup()
  startRoomsDraft()

  const url = getUrlAdapter(undefined)
  const zipUrl = zipUrlFromUrl(url)
  // the map and the pose the url names are read once, before a level is on the screen: the pose beside the map is the
  // pose of that map, and the editor writes its own map into the address bar while the level opens
  const urlMapId = mapIdFromUrl(url)
  let requestedMap = urlMapId ?? storedMapId()

  rememberStartupMapId(urlMapId)
  rememberStartupPose()

  // a zip of the url is the map of the session: the level in it has no value in the list, and the zip is the one the
  // address bar carries (a reload downloads it again)
  if (zipUrl !== undefined) {
    requestedMap = undefined
  }

  // the data directory of the session: the url names one for this visit, or the browser has the folder of the directory
  // picker from a previous one (the IndexedDB keeps its handle — that one is read before the level, so its files are
  // there when the level arrives). The editor keeps no folder of the disk in the browser: a path is of the url only.
  const startedDataDir = await startDataDir()
  await loadCustomMaps()
  const dataDirFromUrlParameter = dataDirFromUrl(url)

  if (startedDataDir !== undefined) {
    let state = 'of the browser'

    if (dataDirKind.value === 'path') {
      state = 'of the url'
    }

    console.info(`Data dir: ${startedDataDir} (${state})`)
  }

  // the modules that follow the level start before it arrives: their watchers have to be there when it lands (and the
  // map of the url is read before the level is opened)
  startSelection()
  startLevelEditing()
  startAnchors()
  // the steps of the `.rooms` source are restored with the steps of the level: the builder of them has to be there
  // before the first map opens (2026-12-12, the owner: the source steps were lost on a reload)
  startRoomsSourceHistory()
  startDeleteSelection()
  startFaceStepping()
  startClipboard()
  startPortalGeneration()
  startMapHistoryPersistence()
  startLevelTextures()
  startLighting()
  startDynamicLights()
  startParticles()
  startLightFlares()
  startTextureCatalog()
  startRoomSelection()
  startCurrentRoom()
  startRoomNames()
  startFaceGroups()
  startMapPersistence()

  // the pose the old build kept as one value goes under the map of the last visit, before the first map reads its own
  migrateLegacyPose()
  startPoseTracking()
  startSnapModifier()

  /**
   * Whether the map of the url was not in the list of the maps, so the address bar has to keep it.
   *
   * @remarks
   * The value of the url is the one the user picked the last time, and it is only a value of the list when the data
   * directory (the one of the url, or the remembered one) has the level. Without the folder there is nothing to open,
   * and the editor falls back to the default map — but the address bar keeps the value, so a visit where the folder is
   * there again opens the level that was asked for (the same rule the level of a lost folder follows).
   */
  let keepRequestedMap = false

  /**
   * Loads the level of the session: the map of the url, or the starter level (a zip, a level of the game, a blank one).
   */
  async function begin(): Promise<void> {
    // the data directory of the url has levels and textures, and the list of the maps reads the levels it has: the map
    // of the url is a value of that list, so the scan comes first
    if (hasDataDir()) {
      try {
        await refreshDataDir()
      } catch {
        // a folder that can not be read leaves the list without levels, the editor still works
      }
    }

    if (requestedMap === undefined) {
      const source = starterLevelSource(url)

      setStartupSource(source)

      if (isZipLevelSource(source)) {
        // the level of the `fromZip` url: its textures are painted before the views get the map, and a zip that does not
        // load is an error the walkable view shows (a silent blank level would hide the mistake of the url)
        await levelStore
          .openLevel(source, async (map, onProgress): Promise<void> => {
            await prepareLoadedMap(map, source.data(), onProgress)
          })
          .catch(() => {
            // the store keeps the error of the load, the walkable view shows it
          })

        // the bytes of a zip of the url are there after the load (the source downloads it then), so the map joins the
        // list now: the select shows it, and the history of the level has a value of its own
        const data = source.data()

        if (data !== undefined) {
          currentMapId.value = rememberCustomMap(source.label, data)
          currentMapManifest.value = zipManifestOf(source)
          currentMapSettings.value = zipSettingsOf(source)
          adoptHistoryOf(currentMapId.value, source, levelStore.map.value?.fingerprint)
          adoptEditorFilesOf(currentMapId.value, source, levelStore.map.value?.fingerprint)
          await nextTick()
          await applyRoomsDraftOfLevel()
        }
      } else {
        // the blank level of the start is painted like any other: the containers it has draw with the placeholder (the
        // editor has no texture of the game at hand), so the floor is the jorge pattern and not the bare gray of a mesh
        await levelStore
          .openLevel(source, async (map, onProgress): Promise<void> => {
            await prepareLoadedMap(map, undefined, onProgress)
          })
          .catch(() => {
            // the store keeps the error of the load, the walkable view shows it
          })
      }

      // the names of the level are the room ids of its file, and they are read before the stored steps come back, so a
      // rename of the history writes them under the version of the file this level was loaded as
      loadRoomNamesOf(currentMapId.value, levelStore.map.value, currentMapManifest.value?.roomNames)

      // a reload keeps the steps of the level: they were written down, and they come back once the level is on the
      // screen and painted (the map of the url goes through `openMap`, which restores them the same way)
      await restorePersistedHistory()

      // and the camera goes to the pose the map was left at, or to the one the url carries for it on the first open (a
      // level that did not load has no pose to take: the map on the screen keeps the camera it has)
      if (levelStore.status.value === 'ready') {
        moveCameraToPoseOfOpen(currentMapId.value)
      }
    } else {
      // a map the list does not have (a level the folder lost, a zip of a previous session) falls back to the level the
      // editor opens with; the message about it is the toast of a later round
      const resolved = availableMapIdOf(requestedMap, arxLevels.value)

      // the notice of a level that needs the folder is only for a folder that can not come back by itself: a remembered
      // handle asks for one press, and the header already says that
      const missing = missingDataDirMapOf(
        requestedMap,
        resolved !== undefined,
        hasDataDir(),
        dataDirKind.value === 'handle',
      )

      mapNeedingDataDir.value = undefined
      requestedMapId.value = undefined
      keepRequestedMap = resolved === undefined

      if (missing !== undefined && requestedMap !== undefined) {
        // nothing opens: the level of the link owns the pose of the url, and a blank level under it would put the camera
        // of the link on a level it does not belong to (the author would move around at the coordinates of another
        // level). The notice waits for the answer: the folder, or a blank map
        mapNeedingDataDir.value = {
          label: missing,
          name: `${MAP_GROUP_PREFIXES.arx}: ${missing}`,
          hasChanges: hasChangesOf(requestedMap),
        }
        requestedMapId.value = requestedMap
      } else {
        // a map the list does not have (a level the folder lost, a zip of a previous session) falls back to the level the
        // editor opens with. The camera follows the pose of the opened map: the pose of the url is the one of the link,
        // and a blank level under it would put that pose on a level it does not belong to
        // the map of the url is not in the list: the default opens, and the address bar keeps the link (the folder of a
        // later visit may have its level, and the map of the screen is not the answer to the link)
        await openMap(resolved ?? DEFAULT_MAP_ID, { keepUrl: keepRequestedMap })
      }
    }

    if (url !== undefined) {
      // the map of the screen is a value of the list, so the address bar carries that (a reload starts from the same
      // map). The folder of the url stays in the address bar: nothing remembers it, so a link is what gives the folder
      // of the next visit
      // a zip of the url is the map itself: the address bar keeps it instead of a value of a list the next visit does
      // not have. A map the list did not have is kept too: the folder of the next visit may have its level
      if (zipUrl === undefined && !keepRequestedMap) {
        writeUrlValue(url, MAP_PARAMETER, mapSlugOf(currentMapId.value))
      }

      if (dataDirFromUrlParameter === undefined) {
        writeUrlValue(url, DATA_DIR_PARAMETER, undefined)
      }
    }
  }

  begin().catch(() => {
    // the store keeps the error of the load, the walkable view shows it
  })
})
// the script dialog takes the pointer: the walkable view locks it, and a locked pointer keeps the author from the
// panels of the dialog (2026-12-03, the owner)
watch(scriptDialogTarget, (target) => {
  if (target !== undefined && document.pointerLockElement !== null) {
    document.exitPointerLock()
  }
})

/**
 * What the script dialog shows: the title, the script of the player or the two scripts of an entity.
 */
type ScriptDialogRequest = {
  readonly title: string
  readonly mainPath: string
  readonly instancePath: string | undefined
  readonly entityIndex: number | undefined
  readonly mainPanelTitle: string | undefined
}

/**
 * The request of the script dialog, or `undefined` while it is closed.
 *
 * @remarks
 * The dialog of an entity reads the two scripts of the object, and the one of the player its single script: the player
 * has no instance script, so the dialog shows one panel for it (2026-12-06, the owner).
 */
const scriptDialogRequest = computed<ScriptDialogRequest | undefined>(() => {
  const target = scriptDialogTarget.value
  const map = levelStore.map.value

  if (target === undefined) {
    return undefined
  }

  if (target.kind === 'player') {
    return {
      title: t('scripts.playerTitle'),
      mainPath: PLAYER_SCRIPT_PATH,
      instancePath: undefined,
      entityIndex: undefined,
      mainPanelTitle: undefined,
    }
  }

  if (target.kind === 'main') {
    return {
      title: target.title,
      mainPath: target.mainPath,
      instancePath: undefined,
      entityIndex: target.entityIndex,
      mainPanelTitle: t('scripts.mainPanel'),
    }
  }

  if (target.kind === 'instance') {
    return {
      title: target.title,
      mainPath: target.mainPath,
      instancePath: target.instancePath,
      entityIndex: target.entityIndex,
      mainPanelTitle: undefined,
    }
  }

  if (map === undefined) {
    return undefined
  }

  const row = entityRowsOf(map).find((candidate) => {
    return candidate.index === target.index
  })

  if (row === undefined) {
    return undefined
  }

  const paths = entityScriptPathsOf({ identifier: row.identifier, name: row.name })

  return {
    title: t('scripts.entityTitle', { name: row.entityName }),
    mainPath: paths.main,
    instancePath: paths.instance,
    entityIndex: row.index,
    mainPanelTitle: undefined,
  }
})

/**
 * The fingerprint of the scene of the level, which the edits of the scripts are keyed by (TODO 381).
 *
 * @remarks
 * The dialog keeps a record of an edited script under the fingerprint of the level it was made on, so the same path of
 * another level is another script. A level that is not loaded has no fingerprint, and the dialog stores nothing.
 */
const levelFingerprint = computed(() => {
  return levelStore.map.value?.fingerprint
})
</script>

<template>
  <div class="App">
    <LoadingOverlay v-if="isLevelLoading || isEntityModelsLoading" />
    <EditorHeader />
    <Dock />
    <PersistenceNotice />
    <MissingMapPrompt />
    <HelpPopup />
    <EntityScriptsModal
      v-if="scriptDialogRequest !== undefined"
      :title="scriptDialogRequest.title"
      :main-path="scriptDialogRequest.mainPath"
      :instance-path="scriptDialogRequest.instancePath"
      :entity-index="scriptDialogRequest.entityIndex"
      :main-panel-title="scriptDialogRequest.mainPanelTitle"
      :level-fingerprint="levelFingerprint"
      @close="closeEntityScripts"
    />
  </div>
</template>

<style scoped lang="scss">
// The shell is a flex column: the header keeps its height, the dock takes the rest.
.App {
  display: flex;
  flex-direction: column;
  height: 100%;
}
</style>
