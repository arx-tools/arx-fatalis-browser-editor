<script setup lang="ts">
import {
  ArrowDownToLine,
  Check,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  HatGlasses,
  ListFilter,
  Trash2,
} from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, shallowRef, useTemplateRef, watch } from 'vue'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import EmptyMessage from '../../EmptyMessage.vue'
import SearchField from '../../SearchField.vue'
import WidgetHeading from '../../WidgetHeading.vue'
import Notice from '../../Notice.vue'
import AccordionRow from '../../AccordionRow.vue'
import { t } from '../../../modules/i18n/i18n.ts'
import { levelStore } from '../../../modules/level/edit/levelStore.ts'
import { levelZipData } from '../../../modules/level/source/levelZip.ts'
import { zipFilesOf, type ZipFiles } from '../../../modules/level/source/zipFiles.ts'
import { appearanceWorldOfMap } from '../../../modules/level/entities/interactiveModel/appearanceWorld.ts'
import type { ScriptProgram } from '../../../modules/level/entities/interactiveModel/scriptProgram.ts'
import {
  appearanceIssueSummaryOf,
  type EntityAppearanceIssueSummary,
} from '../../../modules/level/entities/entityAppearanceIssues.ts'
import { zipFilesWithAssetsOf } from '../../../modules/level/assets/assetFiles.ts'
import {
  appearanceOfEntity,
  scriptTextOf,
  type EntityAppearanceIssue,
  type EntityScriptSource,
} from '../../../modules/level/entities/interactiveModel/appearance.ts'
import {
  scriptErrorSummaryOf,
  type EntityScriptErrorSummary,
} from '../../../modules/level/entities/entityScriptErrors.ts'
import { floorBelow } from '../../../../generator/meshes.ts'
import { cameraStore } from '../camera/cameraStore.ts'
import { selectionModeOf, SPAWN_ITEM, selectionStore } from '../../../modules/selection/selectionStore.ts'
import { playerSpawnOf, spawnFromCameraOf } from '../../../modules/level/entities/playerSpawn.ts'
import { createSetSpawnRecord } from '../../../modules/history/records/spawn.ts'
import { createSetEntityPositionRecord } from '../../../modules/history/records/entities.ts'
import { createCompositeRecord } from '../../../modules/history/records/composite.ts'
import type { EntityPositionEdit, HistoryRecord } from '../../../modules/history/records/types.ts'
import { commandOf } from '../../../modules/history/commands.ts'
import { deleteSelectedEntities, runStep } from '../../../modules/level/edit/editing.ts'
import { entitiesRevision } from '../../../modules/level/edit/entityEditing.ts'
import { nextFrame } from '../../../modules/nextFrame.ts'
import { createRevealGate, revealRowIn } from '../shared/revealRow.ts'
import { useOpenSections } from '../shared/useOpenSections.ts'
import IconButton from '../../IconButton.vue'
import ToggleButton from '../../ToggleButton.vue'
import { entityRowsOf, type EntityRow } from '../../../modules/level/entities/entityRows.ts'
import {
  countEntityScriptRowsOf,
  entityScriptFoldersOf,
  entityScriptTreeOf,
  filterEntityScriptTree,
  hasEntityScriptFolderContent,
  type EntityScriptFolderNode,
  type EntityScriptInstanceNode,
  type EntityScriptMainNode,
  type EntityScriptTreeRow,
} from '../../../modules/level/entities/entityScriptTree.ts'
import { ENTITY_CATEGORY_IDS, entityNameOf } from '../../../../generator/arxMap/entityNames.ts'
import { addEntityAtOf } from '../../../modules/level/entities/entityAdd.ts'
import { crosshairPlacementOf } from '../../../modules/crosshair/crosshairPlacement.ts'
import { crosshairStore } from '../../../modules/crosshair/crosshairStore.ts'
import {
  openEntityScriptsOf,
  openInstanceScriptsOf,
  openMainScriptOf,
  openPlayerScripts,
  scriptDialogContentChange,
} from '../../../modules/entities/entityScriptDialog.ts'
import { scriptEditStore } from '../../../modules/asl/scriptEdits.ts'
import { isEntitiesVisible, showHiddenEntities } from '../shared/levelDisplay.ts'
import {
  dataDirKind,
  dataDirState,
  listDataDirEntityScripts,
  type DataDirEntityScripts,
} from '../../../modules/level/source/dataDir.ts'
import { jumpToEntityOf, jumpToPlayerOf } from './entityJump.ts'
import EntityScriptTreeRows from './EntityScriptTreeRows.vue'

/**
 * The entities of the level, from the DLF.
 *
 * @remarks
 * The list is the read of the DLF's interactive objects (TODO 239, the first slice): the categories are the first
 * segment of the name of an object (`fix_inter`, `items`, `npc`, `player`, `system`), and the search reads the name and
 * the identifier. The rows are read only: the pick and the transform of an entity come with TODO 240.
 */
const props = defineProps<{
  readonly label: string
}>()

/**
 * The entities of the level, in the order the list shows them.
 */
const rows = shallowRef<readonly EntityRow[]>([])

/**
 * The total of the heading: the entities of the level plus the player, which every level has.
 */
const totalEntities = computed<number>(() => {
  return rows.value.length + 1
})

/**
 * The gate of the reveal: a click in this list does not move it.
 */
const revealGate = createRevealGate()

/**
 * The text of the search field.
 */
const query = shallowRef('')

/**
 * The search text the list is filtered with.
 *
 * @remarks
 * The field is typed into without a filter on every character: the full data directory tree of the entity inspector has
 * a few thousand nodes, and a broad first character matches enough rows that the render takes a few hundred milliseconds.
 * A short pause applies the text, so the typing itself stays responsive; emptying the field applies at once.
 */
const appliedQuery = shallowRef('')

/**
 * How long the search field waits before the text filters the tree.
 */
const SEARCH_DELAY = 250

/**
 * The timer of the search field.
 */
let searchTimer: ReturnType<typeof setTimeout> | undefined

watch(query, (value) => {
  if (searchTimer !== undefined) {
    clearTimeout(searchTimer)
    searchTimer = undefined
  }

  if (value === '') {
    appliedQuery.value = ''

    return
  }

  searchTimer = setTimeout(() => {
    searchTimer = undefined
    appliedQuery.value = value
  }, SEARCH_DELAY)
})

/**
 * Empties the search field and the applied text at once.
 */
function clearSearch(): void {
  if (searchTimer !== undefined) {
    clearTimeout(searchTimer)
    searchTimer = undefined
  }

  query.value = ''
  appliedQuery.value = ''
}

/**
 * Whether the list shows only the entities with an edited script.
 */
const onlyEdited = shallowRef(false)

/**
 * Whether the list hides the data directory folders with no instance of the level.
 */
const onlyLevelEntities = shallowRef(false)

/**
 * Whether the list shows only the entities whose scripts have an error.
 */
const onlyScriptErrors = shallowRef(false)

/**
 * Whether the list shows only the entities whose appearance could not be fully interpreted.
 */
const onlyAppearanceIssues = shallowRef(false)

/**
 * Whether the filter panel of the search row is open.
 */
const isFilterOpen = shallowRef(false)

/**
 * The box of the filter button and its panel.
 */
const filterControl = useTemplateRef<HTMLDivElement>('filterControl')

/**
 * How many entities are picked: the input of the delete of the heading.
 */
const selectedCount = computed(() => {
  return selectionStore.entities.value.size
})

/**
 * What the eye of the title shows as the next action of the switch.
 *
 * @remarks
 * The switch is disabled while the entities of the view are off, the way the room map waits for the mesh: the hidden
 * models sit under the entities switch, so showing them would have nothing to draw.
 */
const hiddenEntitiesTooltip = computed<string>(() => {
  if (!isEntitiesVisible.value) {
    return t('entities.visibilityOff')
  }

  if (showHiddenEntities.value) {
    return t('entities.hideHidden')
  }

  return t('entities.showHidden')
})

/**
 * Writes the switch of the hidden entities (those of a hidden group and those the scripts hide with `OBJECT_HIDE`).
 *
 * @param value Whether the hidden entities are shown.
 */
function setShowHiddenEntities(value: boolean): void {
  showHiddenEntities.value = value
}

/**
 * The name of the header switch, as the next action of the entities.
 */
const entitiesVisibilityLabel = computed<string>(() => {
  if (isEntitiesVisible.value) {
    return t('entities.hide')
  }

  return t('entities.show')
})

/**
 * The tooltip of the header switch: what the next click does, with the key that does the same.
 */
const entitiesVisibilityTooltip = computed<string>(() => {
  if (isEntitiesVisible.value) {
    return t('entities.hideTooltip')
  }

  return t('entities.showTooltip')
})

/**
 * Writes the visibility of the entities from the header switch.
 *
 * @param value Whether the entities should be drawn.
 */
function setEntitiesVisible(value: boolean): void {
  isEntitiesVisible.value = value
}

/**
 * Whether the spawn of the player is in the selection.
 */
const playerSelected = computed<boolean>(() => {
  return selectionStore.spawn.value
})

/**
 * Whether the drop to floor has something to move: the selected entities or the spawn of the player.
 */
const canDropToFloor = computed<boolean>(() => {
  return selectedCount.value > 0 || playerSelected.value
})

/**
 * The name of the drop action: the entities, the spawn, or both.
 */
const dropToFloorLabel = computed<string>(() => {
  if (selectedCount.value > 0 && playerSelected.value) {
    return t('entities.dropBoth')
  }

  if (playerSelected.value) {
    return t('entities.dropPlayer')
  }

  return t('entities.dropSelected')
})

/**
 * What the last drop said, when it found no floor under a selected thing.
 */
const dropMessage = shallowRef('')

// the message belongs to the selection it was made for: another pick starts without one
watch([selectionStore.entities, playerSelected, levelStore.map], () => {
  dropMessage.value = ''
})

/**
 * Whether the search or the edited-script or error filter opens the matching branches.
 */
const searchOrEdited = computed<boolean>(() => {
  return appliedQuery.value.trim() !== '' || onlyEdited.value || onlyScriptErrors.value || onlyAppearanceIssues.value
})

/**
 * Whether the search or any filter is active.
 */
const filterActive = computed<boolean>(() => {
  return searchOrEdited.value || onlyLevelEntities.value
})

/**
 * How many filter options are active.
 */
const activeFilters = computed<number>(() => {
  let count = 0

  if (onlyLevelEntities.value) {
    count = count + 1
  }

  if (onlyEdited.value) {
    count = count + 1
  }

  if (onlyScriptErrors.value) {
    count = count + 1
  }

  if (onlyAppearanceIssues.value) {
    count = count + 1
  }

  return count
})

/**
 * The sections that are open, by the top level folder of the interactive tree.
 */
const sectionToggles = useOpenSections<string>()

/**
 * Tells whether the rows of a top level folder are shown.
 *
 * @param folder The folder to read.
 *
 * @returns True while the section is open.
 */
function isSectionOpen(folder: string): boolean {
  // a search or a filter shows what it found: the author asked for those rows, so the sections open
  if (searchOrEdited.value) {
    return true
  }

  return sectionToggles.isOpenOf(folder)
}

/**
 * Opens or closes the rows of a top level folder.
 *
 * @param folder The folder to flip.
 */
function toggleSection(folder: string): void {
  sectionToggles.toggleOf(folder)
}

/**
 * The paths of the scripts of this level the author has an edit of.
 *
 * @remarks
 * The row of an entity marks the script it has a local change of (TODO 381): the text of an edited script lives in the
 * browser storage, and the list reads the paths of the records of the level it shows. The main script marks the main
 * row of the model; an instance script marks its own instance row.
 */
const editedScriptPaths = computed<ReadonlySet<string>>(() => {
  const fingerprint = levelStore.map.value?.fingerprint

  if (fingerprint === undefined) {
    return new Set()
  }

  return scriptEditStore.editedPathsOf(fingerprint)
})

/**
 * The errors of the scripts of the entities of the level, by the index of the entity and by the script path.
 */
const scriptErrorSummary = shallowRef<EntityScriptErrorSummary>({
  counts: new Map(),
  errorPaths: new Set(),
  errorsByPath: new Map(),
})

/**
 * The generation of the script read, so an answer of an older level does not replace the counts of the new one.
 */
let scriptErrorSummaryToken = 0

/**
 * The appearance issues of the scripts of the entities of the level, by script path.
 */
const appearanceIssueSummary = shallowRef<EntityAppearanceIssueSummary>({
  issuePaths: new Set(),
  issuesByPath: new Map(),
})

/**
 * The generation of the appearance read, so an answer of an older level does not replace the list of the new one.
 */
let appearanceIssueSummaryToken = 0

/**
 * The fingerprint of the level the current appearance issues belong to.
 */
let appearanceIssueSummaryFingerprint: string | undefined

/**
 * The fingerprint of the level the current counts belong to.
 */
let scriptErrorSummaryFingerprint: string | undefined

/**
 * The zip the script read was built from, and its reader.
 */
let scriptZipData: ArrayBuffer | undefined
let scriptZipFiles: ZipFiles | undefined

/**
 * Builds the source of the scripts of a level: the edits, the zip and the data directory.
 *
 * @param map The level to read the scripts of.
 *
 * @returns The source of the script read.
 */
async function scriptSourceOfMap(map: ArxMap): Promise<EntityScriptSource> {
  const data = levelZipData.value

  if (data !== scriptZipData) {
    scriptZipData = data

    if (data === undefined) {
      scriptZipFiles = undefined
    } else {
      try {
        scriptZipFiles = await zipFilesOf(data)
      } catch {
        scriptZipFiles = undefined
      }
    }
  }

  return {
    fetchImpl: fetch,
    zipFiles: zipFilesWithAssetsOf(scriptZipFiles, map.assets),
    levelFingerprint: map.fingerprint,
  }
}

/**
 * Reads the errors of the scripts of every entity of the level.
 */
async function loadScriptErrorSummary(): Promise<void> {
  const token = ++scriptErrorSummaryToken
  const map = levelStore.map.value
  const currentRows = rows.value

  if (map === undefined || currentRows.length === 0) {
    scriptErrorSummaryFingerprint = undefined
    scriptErrorSummary.value = { counts: new Map(), errorPaths: new Set(), errorsByPath: new Map() }

    return
  }

  if (scriptErrorSummaryFingerprint !== map.fingerprint) {
    scriptErrorSummaryFingerprint = map.fingerprint
    scriptErrorSummary.value = { counts: new Map(), errorPaths: new Set(), errorsByPath: new Map() }
  }

  try {
    const source = await scriptSourceOfMap(map)
    const summary = await scriptErrorSummaryOf(currentRows, (path) => {
      return scriptTextOf(path, source)
    })

    if (token !== scriptErrorSummaryToken) {
      return
    }

    scriptErrorSummary.value = summary
  } catch {
    if (token === scriptErrorSummaryToken) {
      scriptErrorSummary.value = { counts: new Map(), errorPaths: new Set(), errorsByPath: new Map() }
    }
  }
}

/**
 * Reads the appearance issues of the scripts of every entity of the level.
 */
async function loadAppearanceIssueSummary(): Promise<void> {
  const token = ++appearanceIssueSummaryToken
  const map = levelStore.map.value
  const currentRows = rows.value

  if (map === undefined || currentRows.length === 0) {
    appearanceIssueSummaryFingerprint = undefined
    appearanceIssueSummary.value = { issuePaths: new Set(), issuesByPath: new Map() }

    return
  }

  if (appearanceIssueSummaryFingerprint !== map.fingerprint) {
    appearanceIssueSummaryFingerprint = map.fingerprint
    appearanceIssueSummary.value = { issuePaths: new Set(), issuesByPath: new Map() }
  }

  try {
    const source = await scriptSourceOfMap(map)
    const world = appearanceWorldOfMap(map)
    const cache = new Map<string, Promise<ScriptProgram | undefined>>()
    const summary = await appearanceIssueSummaryOf(currentRows, async (row) => {
      return await appearanceOfEntity(row, source, cache, world)
    })

    if (token !== appearanceIssueSummaryToken) {
      return
    }

    appearanceIssueSummary.value = summary
  } catch {
    if (token === appearanceIssueSummaryToken) {
      appearanceIssueSummary.value = { issuePaths: new Set(), issuesByPath: new Map() }
    }
  }
}

/**
 * Reads the text of an appearance issue for the tooltip of its script row.
 *
 * @param issue The issue to read.
 *
 * @returns The words of the issue.
 */
function appearanceIssueTextOf(issue: EntityAppearanceIssue): string {
  if (issue.kind === 'missing-script') {
    return t('entities.appearanceIssueMissingScript')
  }

  if (issue.kind === 'unknown-command') {
    return t('entities.appearanceIssueUnknownCommand', {
      command: issue.command,
      event: issue.event.toUpperCase(),
    })
  }

  return t('entities.appearanceIssueInterpreterError', { event: issue.event.toUpperCase() })
}

/**
 * Reads the texts of the appearance issues of a script row.
 *
 * @param path The data-directory path of the script.
 *
 * @returns The texts of the issues of the script.
 */
function appearanceIssueTextsOf(path: string): readonly string[] {
  return (appearanceIssueSummary.value.issuesByPath.get(path) ?? []).map((issue) => {
    return appearanceIssueTextOf(issue)
  })
}

/**
 * Reads the number of errors of a script row.
 *
 * @param path The data-directory path of the script.
 *
 * @returns The number of errors, or zero when the script has none.
 */
function scriptErrorCountOfPath(path: string): number {
  return scriptErrorSummary.value.errorsByPath.get(path) ?? 0
}

// the scripts of the rows change with the level, the data directory and the edits; the modal closes with the content
// change of an edited script
watch(
  [rows, levelZipData, dataDirState, dataDirKind, editedScriptPaths, scriptDialogContentChange],
  () => {
    loadScriptErrorSummary().catch(() => {
      // a script that can not be read has no errors for the list
    })
    loadAppearanceIssueSummary().catch(() => {
      // a script that can not be read has no appearance issues for the list
    })
  },
  { immediate: true },
)

// the counts of a filter are read again when its menu opens: the author sees the value of the moment
watch(isFilterOpen, (open) => {
  if (!open) {
    return
  }

  loadScriptErrorSummary().catch(() => {
    // a script that can not be read has no errors for the list
  })
  loadAppearanceIssueSummary().catch(() => {
    // a script that can not be read has no appearance issues for the list
  })
})

/**
 * The interactive tree of the data directory, once it is read.
 */
const entityScriptEntries = shallowRef<DataDirEntityScripts | undefined>(undefined)

/**
 * The generation of the interactive tree scan, so an answer of an older data directory does not replace the new one.
 */
let entityScriptEntriesToken = 0

/**
 * Reads the interactive tree of the data directory.
 */
async function loadEntityScriptEntries(): Promise<void> {
  const token = ++entityScriptEntriesToken

  try {
    const entries = await listDataDirEntityScripts()

    if (token === entityScriptEntriesToken) {
      entityScriptEntries.value = entries
    }
  } catch {
    if (token === entityScriptEntriesToken) {
      entityScriptEntries.value = { folders: [], scripts: [], models: [] }
    }
  }
}

// the folder of the data directory is read again when the author picks another one, or the level names another
watch(
  [dataDirState, dataDirKind],
  () => {
    loadEntityScriptEntries().catch(() => {
      // the tree falls back to the entities of the level
    })
  },
  { immediate: true },
)

/**
 * The tree of the data directory and the entities of the level.
 */
const fullTree = computed(() => {
  return entityScriptTreeOf(entityScriptEntries.value, rows.value)
})

/**
 * The number of the script rows of the tree that have an edit.
 *
 * @remarks
 * Only the rows the list can draw count; an edit record of a script that is not in the tree does not make the number
 * of the filter disagree with the marked rows.
 */
const editedScriptCount = computed<number>(() => {
  return countEntityScriptRowsOf(fullTree.value, editedScriptPaths.value)
})

/**
 * The number of the script rows of the tree that have an error.
 */
const errorScriptCount = computed<number>(() => {
  return countEntityScriptRowsOf(fullTree.value, scriptErrorSummary.value.errorPaths)
})

/**
 * The number of the script rows of the tree that have an appearance issue.
 */
const appearanceIssueScriptCount = computed<number>(() => {
  return countEntityScriptRowsOf(fullTree.value, appearanceIssueSummary.value.issuePaths)
})

/**
 * The tree the search and the edited-script filter let through.
 */
const filteredTree = computed(() => {
  return filterEntityScriptTree(fullTree.value, {
    query: appliedQuery.value,
    editedPaths: editedScriptPaths.value,
    onlyEdited: onlyEdited.value,
    errorPaths: scriptErrorSummary.value.errorPaths,
    onlyScriptErrors: onlyScriptErrors.value,
    issuePaths: appearanceIssueSummary.value.issuePaths,
    onlyAppearanceIssues: onlyAppearanceIssues.value,
    onlyLevelEntities: onlyLevelEntities.value,
  })
})

/**
 * The tree the list draws: the filtered one while a filter is on, the full one otherwise.
 */
const displayTree = computed(() => {
  if (filterActive.value) {
    return filteredTree.value
  }

  return fullTree.value
})

/**
 * The folder of the player scripts, which the player section carries beside the spawn.
 *
 * @remarks
 * The search and the level filter leave the player section in place; the edited and error filters draw its rows the
 * same way as the rows of the other folders, so a changed player script is in the filtered results beside them.
 */
const playerFolder = computed<EntityScriptFolderNode | undefined>(() => {
  const folder = fullTree.value.folders.find((candidate) => {
    return candidate.id === 'player'
  })

  if (folder === undefined || (!onlyEdited.value && !onlyScriptErrors.value && !onlyAppearanceIssues.value)) {
    return folder
  }

  return filterEntityScriptTree(
    { folders: [folder] },
    {
      query: '',
      editedPaths: editedScriptPaths.value,
      onlyEdited: onlyEdited.value,
      errorPaths: scriptErrorSummary.value.errorPaths,
      onlyScriptErrors: onlyScriptErrors.value,
      issuePaths: appearanceIssueSummary.value.issuePaths,
      onlyAppearanceIssues: onlyAppearanceIssues.value,
      onlyLevelEntities: false,
    },
  ).folders[0]
})

/**
 * Whether the player section is on the screen.
 */
const showPlayerSection = computed<boolean>(() => {
  if (!onlyEdited.value && !onlyScriptErrors.value && !onlyAppearanceIssues.value) {
    return true
  }

  return playerFolder.value !== undefined
})

/**
 * An empty top level folder, for a category the data directory does not list.
 *
 * @param id The name of the folder.
 *
 * @returns The node the accordion shows with nothing under it.
 */
function emptyFolderNodeOf(id: string): EntityScriptFolderNode {
  return {
    kind: 'folder',
    id,
    name: id,
    idPath: id,
    mains: [],
    instances: [],
    folders: [],
    modelName: undefined,
    hasLevelInstances: false,
  }
}

/**
 * The top level folders of the list: the interactive folders, with the four categories of the level always present.
 */
const topLevelFolders = computed<readonly EntityScriptFolderNode[]>(() => {
  const folders = displayTree.value.folders.filter((folder) => {
    return folder.id !== 'player'
  })

  if (filterActive.value) {
    return folders
  }

  if (folders.length === 0 && rows.value.length === 0) {
    return []
  }

  const byId = new Map(
    folders.map((folder) => {
      return [folder.id, folder]
    }),
  )
  const knownIds = new Set<string>(ENTITY_CATEGORY_IDS)
  const known = ENTITY_CATEGORY_IDS.map((id) => {
    return byId.get(id) ?? emptyFolderNodeOf(id)
  })
  const extras = folders.filter((folder) => {
    return !knownIds.has(folder.id)
  })

  return [...known, ...extras]
})

/**
 * Whether the list has a matching row to show.
 */
const hasTreeMatches = computed<boolean>(() => {
  if (topLevelFolders.value.length > 0) {
    return true
  }

  return (onlyEdited.value || onlyScriptErrors.value || onlyAppearanceIssues.value) && playerFolder.value !== undefined
})

/**
 * Whether the tree has anything to search at all.
 */
const hasTreeContent = computed<boolean>(() => {
  return (
    rows.value.length > 0 ||
    fullTree.value.folders.some((folder) => {
      return folder.id !== 'player'
    })
  )
})

/**
 * The choices of the author on the nested folders, by the folder path.
 */
const folderChoices = reactive(new Map<string, boolean>())

/**
 * Tells whether a nested folder is open.
 *
 * @param folder The path of the folder.
 *
 * @returns True while the folder shows its children.
 */
function isFolderOpen(folder: string): boolean {
  if (searchOrEdited.value) {
    return true
  }

  return folderChoices.get(folder) ?? false
}

/**
 * Opens or closes a nested folder.
 *
 * @param folder The path of the folder to flip.
 */
function toggleFolder(folder: string): void {
  folderChoices.set(folder, !isFolderOpen(folder))
}

/**
 * Opens a nested folder.
 *
 * @param folder The path of the folder to open.
 */
function openFolder(folder: string): void {
  folderChoices.set(folder, true)
}

/**
 * Flattens one folder into the rows the list draws.
 *
 * @param folder The folder to read.
 * @param depth The indentation of the folder's children.
 *
 * @returns The folder's mains, its instances and its child folders.
 */
function visibleRowsOfFolder(folder: EntityScriptFolderNode, depth: number): EntityScriptTreeRow[] {
  const visible: EntityScriptTreeRow[] = Array.from(folder.mains, (main) => {
    return {
      kind: 'main',
      key: `main:${main.id}`,
      node: main,
      depth,
    }
  })

  for (const instance of folder.instances) {
    visible.push({ kind: 'instance', key: `instance:${instance.id}`, node: instance, depth })
  }

  for (const child of folder.folders) {
    visible.push({ kind: 'folder', key: `folder:${child.id}`, node: child, depth })

    if (isFolderOpen(child.id)) {
      visible.push(...visibleRowsOfFolder(child, depth + 1))
    }
  }

  return visible
}

/**
 * The rows of the player scripts under the spawn of the player section.
 */
const playerVisibleRows = computed<readonly EntityScriptTreeRow[]>(() => {
  const folder = playerFolder.value

  if (folder === undefined) {
    return []
  }

  return visibleRowsOfFolder(folder, 0)
})

/**
 * Tells whether the filtered tree still has an entity of the level.
 *
 * @param index The index of the entity in the DLF list.
 *
 * @returns True when the search and the edited-script filter let the entity through.
 */
function filteredTreeHasEntity(index: number): boolean {
  function hasInFolder(folder: EntityScriptFolderNode): boolean {
    if (
      folder.instances.some((instance) => {
        return instance.entityIndex === index
      })
    ) {
      return true
    }

    return folder.folders.some(hasInFolder)
  }

  return filteredTree.value.folders.some(hasInFolder)
}

/**
 * Tells whether a main script has an edited record.
 *
 * @param main The main script to read.
 *
 * @returns True when the main script is edited.
 */
function isMainEdited(main: EntityScriptMainNode): boolean {
  return editedScriptPaths.value.has(main.path)
}

/**
 * Tells whether an instance has an edited record of its own script.
 *
 * @param instance The instance to read.
 *
 * @returns True when the instance script is edited.
 */
function isInstanceEdited(instance: EntityScriptInstanceNode): boolean {
  return editedScriptPaths.value.has(instance.instancePath)
}

/**
 * Opens the main script of a main row.
 *
 * @param main The main script to open.
 */
function openMainScript(main: EntityScriptMainNode): void {
  if (main.isPlayer) {
    openPlayerScripts()

    return
  }

  openMainScriptOf(main.path, t('scripts.mainTitleOf', { name: main.name }), main.entityIndex)
}

/**
 * Adds an entity of a main script at the crosshair, and faces it the way the camera looks.
 *
 * @param main The main script of the folder.
 */
function addEntityAtCrosshair(main: EntityScriptMainNode): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  const pose = cameraStore.pose.value
  const position = crosshairPlacementOf(map, crosshairStore.point.value, pose)
  const yaw = pose?.angle.yaw ?? playerSpawnOf(map).yaw

  addEntityAtOf(main, { position, yaw }).catch(() => {
    // no free identifier, or the level changed while the data directory was read
  })
}

/**
 * Deletes one entity of the list through the history.
 *
 * @param instance The instance row of the entity.
 */
function deleteInstance(instance: EntityScriptInstanceNode): void {
  if (instance.entityIndex === undefined) {
    return
  }

  selectionStore.selectEntities([instance.entityIndex], 'replace')
  deleteSelectedEntities()
}

/**
 * Opens the scripts of an instance row.
 *
 * @param instance The instance to open.
 */
function openInstanceScripts(instance: EntityScriptInstanceNode): void {
  if (instance.entityIndex !== undefined) {
    openEntityScriptsOf(instance.entityIndex)

    return
  }

  openInstanceScriptsOf(instance.mainPath, instance.instancePath, t('scripts.entityTitle', { name: instance.name }))
}

/**
 * The entity row of a level entity, by its index.
 *
 * @param index The index of the entity in the DLF list.
 *
 * @returns The row, or `undefined` when the level has no such entity.
 */
function entityRowOfIndex(index: number): EntityRow | undefined {
  return rows.value.find((row) => {
    return row.index === index
  })
}

/**
 * Closes the filter panel when the pointer goes down outside of it.
 *
 * @param event The pointer event of the document.
 */
function handleFilterPointerDown(event: PointerEvent): void {
  if (!isFilterOpen.value) {
    return
  }

  if (event.target instanceof Node && filterControl.value?.contains(event.target) === true) {
    return
  }

  isFilterOpen.value = false
}

/**
 * Closes the filter panel with Escape.
 *
 * @param event The keyboard event of the document.
 */
function handleFilterKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    isFilterOpen.value = false
  }
}

/**
 * Moves the camera to an entity.
 *
 * @remarks
 * The jump keeps the orientation the camera has, so the entity lands in the middle of the view (the way the light
 * inspector jumps, 2026-11-22, the owner). The camera of the view is the only one: the fixed views frame the whole level.
 *
 * @param row The row of the list.
 */
function jumpTo(row: EntityRow): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  jumpToEntityOf(map, row)
}

/**
 * Picks the entity of a row in the view, or lets it go.
 *
 * @remarks
 * The selection is the index of the entity in the DLF list, the same one the markers of the walkable view write: a click
 * on the row and a pick of the crosshair are the two doors of one selection (2026-11-24, the owner). A plain click
 * replaces the selection, `Shift` adds to it and `Ctrl` takes out of it, the way the faces work; the editor shows the
 * **focus** of the set, and a plain click on the only selected row lets the selection go (2026-12-03, the owner).
 *
 * @param row The row of the list.
 * @param event The click, for its modifiers.
 */
function selectRow(row: EntityRow, event: MouseEvent): void {
  const mode = selectionModeOf(event)

  revealGate.suppress()

  if (mode === 'replace' && selectionStore.count.value === 1 && selectionStore.entities.value.has(row.index)) {
    selectionStore.clear()

    return
  }

  selectionStore.selectEntities([row.index], mode)
}

/**
 * Picks the entity of an instance row in the view, or lets it go.
 *
 * @param instance The instance row.
 * @param event The click, for its modifiers.
 */
function selectInstance(instance: EntityScriptInstanceNode, event: MouseEvent): void {
  if (instance.entityIndex === undefined) {
    openInstanceScripts(instance)

    return
  }

  const row = entityRowOfIndex(instance.entityIndex)

  if (row !== undefined) {
    selectRow(row, event)
  }
}

/**
 * Moves the camera to the entity of an instance row.
 *
 * @param instance The instance row.
 */
function jumpToInstance(instance: EntityScriptInstanceNode): void {
  if (instance.entityIndex === undefined) {
    return
  }

  const row = entityRowOfIndex(instance.entityIndex)

  if (row !== undefined) {
    jumpTo(row)
  }
}

/**
 * Moves the camera to the spawn of the player.
 *
 * @remarks
 * The spawn is not an entity of the DLF: it is the `player` of the header, and the row of the list jumps to it the way
 * the rows of the entities do (the camera keeps its own orientation).
 */
function jumpToPlayer(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    return
  }

  jumpToPlayerOf(map)
}

/**
 * Puts the spawn where the camera stands, and turns it the way the camera looks.
 *
 * @remarks
 * The camera of the walkable view stands on the eye of the player, so the pose it reports is the spawn under it: the
 * author walks to the place, and one click makes it the start of the level. The pitch of the camera does not come with
 * it (the game zeroes it), and the write is a step of the history, so the undo puts the spawn back.
 */
function setSpawnToCamera(): void {
  const pose = cameraStore.pose.value
  const map = levelStore.map.value

  if (pose === undefined || map === undefined) {
    return
  }

  // the camera reports the place of the view, which is the world: the spawn of the DLF is in the space of the level,
  // which the scene position shifts (see the spawn of the blank level, and the jump of the row)
  const scene = map.scenePosition
  const eye = { x: pose.position.x - scene.x, y: pose.position.y - scene.y, z: pose.position.z - scene.z }
  const command = commandOf(createSetSpawnRecord(playerSpawnOf(map), spawnFromCameraOf(eye, pose.angle.yaw)), map)

  if (command === undefined) {
    return
  }

  runStep(command)
}

/**
 * The sentence of a drop that had no floor under one or more of its pieces.
 *
 * @param missing The names of the picks without a floor.
 *
 * @returns The notice of the drop, or an empty string when everything found a floor.
 */
function missingFloorMessageOf(missing: readonly string[]): string {
  if (missing.length === 0) {
    return ''
  }

  return t('entities.noFloorBelow', { names: missing.join(', ') })
}

/**
 * The record of a drop: one record for one kind, a composite when the entities and the spawn move together.
 *
 * @param records The records of the pieces the drop moves.
 *
 * @returns The record of the step.
 */
function floorDropRecordOf(records: readonly HistoryRecord[]): HistoryRecord {
  const [first] = records

  if (first !== undefined && records.length === 1) {
    return first
  }

  return createCompositeRecord(records)
}

/**
 * Puts every selected entity, and the spawn when it is selected, on the highest floor under it.
 *
 * @remarks
 * The place of an entity is its feet, and the spawn is read as its feet too, so the y of the ray's hit is the y the
 * pick takes. The step keeps the before and after places, so the undo moves all of them back together. A pick with no
 * floor under it stays where it is and says why; the others still move.
 */
function dropSelectionToFloor(): void {
  const map = levelStore.map.value
  const mesh = map?.solidMeshes[0]

  if (map === undefined || mesh === undefined) {
    return
  }

  const edits: EntityPositionEdit[] = []
  const missing: string[] = []
  const indices = [...selectionStore.entities.value].toSorted((one, other) => {
    return one - other
  })

  for (const index of indices) {
    const entity = map.entities[index]

    if (entity === undefined) {
      continue
    }

    const floor = floorBelow(mesh, entity.position)

    if (floor === undefined) {
      missing.push(entityNameOf(entity))
      continue
    }

    edits.push({ index, before: { ...entity.position }, after: { ...entity.position, y: floor } })
  }

  let records: HistoryRecord[] = []

  if (edits.length > 0) {
    records = [createSetEntityPositionRecord(edits)]
  }

  if (playerSelected.value) {
    const spawn = playerSpawnOf(map)
    const floor = floorBelow(mesh, spawn.position)

    if (floor === undefined) {
      missing.push(t('entities.thePlayer'))
    } else {
      records = [...records, createSetSpawnRecord(spawn, { position: { ...spawn.position, y: floor }, yaw: spawn.yaw })]
    }
  }

  if (records.length === 0) {
    dropMessage.value = missingFloorMessageOf(missing)

    return
  }

  const command = commandOf(floorDropRecordOf(records), map)

  if (command === undefined) {
    return
  }

  runStep(command)
  dropMessage.value = missingFloorMessageOf(missing)
}

/**
 * Picks the player of the level, or lets it go.
 *
 * @remarks
 * A plain click replaces the selection with the spawn, or lets it go when the spawn is the only pick; Shift adds it to
 * the entities, and Ctrl takes it out of them. The spawn is a pick of the same list as the entities, so the two can
 * stand together for the gizmo (2026-12-16, the owner).
 *
 * @param event The click, for its modifiers.
 */
function selectPlayer(event: MouseEvent): void {
  revealGate.suppress()

  const mode = selectionModeOf(event)

  if (mode === 'replace' && selectionStore.count.value === 1 && selectionStore.spawn.value) {
    selectionStore.clear()

    return
  }

  selectionStore.selectMany([SPAWN_ITEM], mode)
}

/**
 * Whether the section of the player is open.
 *
 * @remarks
 * It starts **closed**, the way the folders do (2026-11-25, the owner): the list is opened for the entities of a level,
 * and the spawn is a row of its own that the author opens when the player is what they edit.
 */
const isPlayerOpen = shallowRef(false)

/**
 * Reads the entities of the level into the list.
 */
function rebuild(): void {
  const map = levelStore.map.value

  if (map === undefined) {
    rows.value = []

    return
  }

  rows.value = entityRowsOf(map)
}

// the rows carry the place of the entity (the jump of a row reads it), so a step that moves an entity builds them again
// (the entity editor, and the undo or the redo of its step)
watch([levelStore.map, entitiesRevision], rebuild, { immediate: true })

/**
 * The box of the accordions: the player and the folders scroll together, so the player stays reachable under the rows of
 * a folder (2026-11-25, the owner: the second box of the list hid it).
 */
const scroller = useTemplateRef<HTMLDivElement>('scroller')

/**
 * How many frames a reveal follows the box for.
 *
 * @remarks
 * The dock gives a widget its size after the widget is attached: the first scroll reads the box of the moment, and the
 * passes after it read the box the author has. The layout pass of the dock is a frame or two long.
 */
const REVEAL_PASSES = 3

/**
 * Reads the line of an entity the category box drew.
 *
 * @param index The index of the entity in the DLF list.
 *
 * @returns The line of the entity, or `null` while the box is not on the screen.
 */
function entityRowElementOf(index: number): HTMLElement | null {
  const element = scroller.value

  if (element === null) {
    return null
  }

  for (const row of element.querySelectorAll<HTMLElement>(':scope [data-entity-index]')) {
    if (row.dataset.entityIndex === index.toString()) {
      return row
    }
  }

  return null
}

/**
 * The reveal of the entity that is being worked out, so a selection that moves on takes the last one away.
 */
let entityRevealToken = 0

/**
 * The reveal of the player that is being worked out, so a pick that moves on takes the last one away.
 */
let playerRevealToken = 0

/**
 * The height of the sticky head of an accordion, in css pixels.
 *
 * @param element The box of the accordions.
 *
 * @returns The room the head of a folder takes at the top of the box.
 */
function stickyInsetOf(element: HTMLElement | null): number {
  const head = element?.querySelector<HTMLElement>(':scope .AccordionRow > .head')

  return head?.getBoundingClientRect().height ?? 0
}

/**
 * Scrolls the box of the accordions to the picked entity, reading the geometry of the moment.
 */
function revealPickedEntity(): void {
  const selected = selectionStore.entityFocus.value

  if (selected === undefined) {
    return
  }

  revealRowIn(scroller.value, entityRowElementOf(selected), stickyInsetOf(scroller.value))
}

/**
 * Scrolls the box of the accordions to the row of the player, if the player is picked.
 */
function revealPickedPlayer(): void {
  if (!playerSelected.value) {
    return
  }

  const row = scroller.value?.querySelector<HTMLElement>(':scope [data-player-row]') ?? null

  revealRowIn(scroller.value, row, stickyInsetOf(scroller.value))
}

/**
 * Puts the picked entity on the screen: opens its folder, and scrolls the row into the box.
 *
 * @remarks
 * The owner asked for a selection to find its list (2026-11-24): an entity picked in the walkable view is on the screen of
 * the list, in the folder it belongs to. A search that hides the entity is cleared, because the author picked an entity
 * to see it; the folders the list folds away are opened on the way. The dock lays a widget out after it is attached, so
 * the scroll runs again a couple of frames later: the box the author sees has its own height by then, and the row was on
 * the screen of the box of the moment only.
 */
async function revealSelectedEntity(): Promise<void> {
  const token = entityRevealToken + 1

  entityRevealToken = token

  const selected = selectionStore.entityFocus.value

  if (selected === undefined) {
    return
  }

  const row = rows.value.find((candidate) => {
    return candidate.index === selected
  })

  if (row === undefined) {
    return
  }

  const hidden = filterActive.value && !filteredTreeHasEntity(selected)

  if (hidden) {
    clearSearch()
    onlyEdited.value = false
    onlyScriptErrors.value = false
    onlyAppearanceIssues.value = false
  }

  const folders = entityScriptFoldersOf(row)
  const topLevel = folders[0] ?? row.category

  sectionToggles.openOf(topLevel)

  for (const folder of folders.slice(1)) {
    openFolder(folder)
  }

  // the folder and the search are written on the state, the list is drawn from it on the next tick
  await nextTick()

  for (let pass = 0; pass < REVEAL_PASSES; pass++) {
    if (token !== entityRevealToken) {
      return
    }

    revealPickedEntity()

    await nextFrame()
  }
}

/**
 * Puts the row of the player on the screen, if the player is picked.
 */
async function revealSelectedPlayer(): Promise<void> {
  const token = playerRevealToken + 1

  playerRevealToken = token

  if (!playerSelected.value) {
    return
  }

  onlyEdited.value = false
  onlyScriptErrors.value = false
  onlyAppearanceIssues.value = false
  isPlayerOpen.value = true

  await nextTick()

  for (let pass = 0; pass < REVEAL_PASSES; pass++) {
    if (token !== playerRevealToken) {
      return
    }

    revealPickedPlayer()

    await nextFrame()
  }
}

// a pick of the walkable view, a row of the selection inspector and a click in this list all write the same store
watch(
  () => {
    return selectionStore.entityFocus.value
  },
  () => {
    if (revealGate.take()) {
      return
    }

    revealSelectedEntity().catch(() => {
      // the reveal is a scroll of a widget: a box that went away takes it with it
    })
  },
)

watch(playerSelected, (selected) => {
  if (!selected || revealGate.take()) {
    return
  }

  revealSelectedPlayer().catch(() => {
    // the reveal is a scroll of a widget: a box that went away takes it with it
  })
})

onMounted(() => {
  document.addEventListener('pointerdown', handleFilterPointerDown, { capture: true })
  document.addEventListener('keydown', handleFilterKeydown, { capture: true })

  // a widget that arrives with an entity picked (a preset switch, a drag into the dock) shows it: the dock builds the
  // widget before it lays it out, so the reveal waits a frame for the box
  requestAnimationFrame(() => {
    revealSelectedEntity().catch(() => {
      // the reveal is a scroll of a widget: a box that went away takes it with it
    })
    revealSelectedPlayer().catch(() => {
      // the reveal is a scroll of a widget: a box that went away takes it with it
    })
  })
})

onBeforeUnmount(() => {
  if (searchTimer !== undefined) {
    clearTimeout(searchTimer)
    searchTimer = undefined
  }

  document.removeEventListener('pointerdown', handleFilterPointerDown, { capture: true })
  document.removeEventListener('keydown', handleFilterKeydown, { capture: true })
})
</script>

<template>
  <div class="EntityListWidget">
    <WidgetHeading :label="props.label">
      <template #actions>
        <span class="total">{{ t('entities.total', { count: totalEntities }) }}</span>
        <ToggleButton
          class="entities-visibility"
          :pressed="isEntitiesVisible"
          :label="entitiesVisibilityLabel"
          :tooltip="entitiesVisibilityTooltip"
          @update:pressed="setEntitiesVisible"
        >
          <component :is="isEntitiesVisible ? Eye : EyeOff" :size="14" aria-hidden="true" />
        </ToggleButton>
        <ToggleButton
          class="hidden-entities"
          :pressed="showHiddenEntities"
          :label="t('entities.hiddenToggle')"
          :tooltip="hiddenEntitiesTooltip"
          :disabled="!isEntitiesVisible"
          @update:pressed="setShowHiddenEntities"
        >
          <HatGlasses :size="14" aria-hidden="true" />
        </ToggleButton>
        <IconButton class="drop" :label="dropToFloorLabel" :disabled="!canDropToFloor" @click="dropSelectionToFloor">
          <ArrowDownToLine :size="14" />
        </IconButton>
        <IconButton
          class="delete"
          :label="t('entities.deleteSelected')"
          :disabled="selectedCount === 0"
          @click="deleteSelectedEntities"
        >
          <Trash2 :size="14" />
        </IconButton>
      </template>
    </WidgetHeading>
    <Notice v-if="dropMessage !== ''" class="drop-notice">{{ dropMessage }}</Notice>
    <div v-if="hasTreeContent" class="filters">
      <SearchField v-model="query" :placeholder="t('entities.search')" :label="t('entities.search')" />
      <div ref="filterControl" class="filter-control">
        <ToggleButton
          class="filter-button"
          tone="quiet"
          :pressed="isFilterOpen"
          :label="t('entities.filters')"
          :tooltip="t('entities.showFilters')"
          aria-haspopup="menu"
          :aria-expanded="isFilterOpen"
          @update:pressed="isFilterOpen = $event"
        >
          <span class="filter-trigger">
            <ListFilter :size="14" aria-hidden="true" />
            <span v-if="activeFilters > 0" class="filter-count">{{ activeFilters }}</span>
          </span>
        </ToggleButton>
        <div v-if="isFilterOpen" class="filter-menu" role="menu">
          <button
            class="filter-option"
            :class="{ 'is-active': onlyLevelEntities }"
            type="button"
            role="menuitemcheckbox"
            :aria-checked="onlyLevelEntities"
            @click="onlyLevelEntities = !onlyLevelEntities"
          >
            <Check v-if="onlyLevelEntities" :size="12" aria-hidden="true" />
            <span v-else class="filter-check-space" />
            <span class="filter-label">
              <span>{{ t('entities.filterPresent') }}</span>
              <span class="filter-total">({{ totalEntities }})</span>
            </span>
          </button>
          <button
            class="filter-option"
            :class="{ 'is-active': onlyEdited }"
            type="button"
            role="menuitemcheckbox"
            :aria-checked="onlyEdited"
            @click="onlyEdited = !onlyEdited"
          >
            <Check v-if="onlyEdited" :size="12" aria-hidden="true" />
            <span v-else class="filter-check-space" />
            <span class="filter-label">
              <span>{{ t('entities.filterEdited') }}</span>
              <span class="filter-total">({{ editedScriptCount }})</span>
            </span>
            <span class="filter-meta" aria-hidden="true">
              <span class="filter-indicator is-edited" />
            </span>
          </button>
          <button
            class="filter-option"
            :class="{ 'is-active': onlyScriptErrors }"
            type="button"
            role="menuitemcheckbox"
            :aria-checked="onlyScriptErrors"
            @click="onlyScriptErrors = !onlyScriptErrors"
          >
            <Check v-if="onlyScriptErrors" :size="12" aria-hidden="true" />
            <span v-else class="filter-check-space" />
            <span class="filter-label">
              <span>{{ t('entities.filterErrors') }}</span>
              <span class="filter-total">({{ errorScriptCount }})</span>
            </span>
            <span class="filter-meta" aria-hidden="true">
              <span class="filter-indicator is-error" />
            </span>
          </button>
          <button
            class="filter-option"
            :class="{ 'is-active': onlyAppearanceIssues }"
            type="button"
            role="menuitemcheckbox"
            :aria-checked="onlyAppearanceIssues"
            @click="onlyAppearanceIssues = !onlyAppearanceIssues"
          >
            <Check v-if="onlyAppearanceIssues" :size="12" aria-hidden="true" />
            <span v-else class="filter-check-space" />
            <span class="filter-label">
              <span>{{ t('entities.filterAppearance') }}</span>
              <span class="filter-total">({{ appearanceIssueScriptCount }})</span>
            </span>
            <span class="filter-meta" aria-hidden="true">
              <span class="filter-indicator is-appearance" />
            </span>
          </button>
        </div>
      </div>
    </div>
    <div ref="scroller" class="sections">
      <AccordionRow
        v-if="showPlayerSection"
        :label="t('entities.player')"
        :open="isPlayerOpen || onlyEdited || onlyScriptErrors || onlyAppearanceIssues"
        @toggle="isPlayerOpen = !isPlayerOpen"
      >
        <template #icon>
          <span class="folder-icon">
            <component :is="isPlayerOpen ? FolderOpen : Folder" fill="currentColor" :size="14" aria-hidden="true" />
          </span>
        </template>
        <EntityScriptTreeRows
          v-if="playerVisibleRows.length > 0"
          :rows="playerVisibleRows"
          :is-folder-open="isFolderOpen"
          :is-main-edited="isMainEdited"
          :is-instance-edited="isInstanceEdited"
          :script-errors-of="scriptErrorCountOfPath"
          :appearance-issue-texts-of="appearanceIssueTextsOf"
          @toggle-folder="toggleFolder"
          @open-main="openMainScript"
          @open-instance="openInstanceScripts"
          @select-instance="selectInstance"
          @jump-instance="jumpToInstance"
          @select-player="selectPlayer"
          @jump-player="jumpToPlayer"
          @set-spawn-to-camera="setSpawnToCamera"
          @add-entity="addEntityAtCrosshair"
          @delete-instance="deleteInstance"
        />
      </AccordionRow>
      <template v-if="topLevelFolders.length > 0">
        <AccordionRow
          v-for="folder in topLevelFolders"
          :key="folder.id"
          :label="folder.name"
          :empty="!hasEntityScriptFolderContent(folder)"
          :open="isSectionOpen(folder.id)"
          @toggle="toggleSection(folder.id)"
        >
          <template #icon>
            <span class="folder-icon">
              <component
                :is="isSectionOpen(folder.id) ? FolderOpen : Folder"
                :fill="folder.hasLevelInstances ? 'currentColor' : 'none'"
                :size="14"
                aria-hidden="true"
              />
            </span>
          </template>
          <EntityScriptTreeRows
            v-if="hasEntityScriptFolderContent(folder)"
            :rows="visibleRowsOfFolder(folder, 0)"
            :is-folder-open="isFolderOpen"
            :is-main-edited="isMainEdited"
            :is-instance-edited="isInstanceEdited"
            :script-errors-of="scriptErrorCountOfPath"
            :appearance-issue-texts-of="appearanceIssueTextsOf"
            @toggle-folder="toggleFolder"
            @open-main="openMainScript"
            @open-instance="openInstanceScripts"
            @select-instance="selectInstance"
            @jump-instance="jumpToInstance"
            @select-player="selectPlayer"
            @jump-player="jumpToPlayer"
            @set-spawn-to-camera="setSpawnToCamera"
            @add-entity="addEntityAtCrosshair"
            @delete-instance="deleteInstance"
          />
        </AccordionRow>
      </template>
    </div>
    <template v-if="hasTreeContent">
      <EmptyMessage v-if="!hasTreeMatches && onlyEdited && appliedQuery.trim() !== ''">
        {{ t('entities.emptyEditedSearch') }}
      </EmptyMessage>
      <EmptyMessage v-else-if="!hasTreeMatches && onlyEdited">{{ t('entities.emptyEdited') }}</EmptyMessage>
      <EmptyMessage v-else-if="!hasTreeMatches && onlyScriptErrors && appliedQuery.trim() !== ''">
        {{ t('entities.emptyErrorsSearch') }}
      </EmptyMessage>
      <EmptyMessage v-else-if="!hasTreeMatches && onlyScriptErrors">{{ t('entities.emptyErrors') }}</EmptyMessage>
      <EmptyMessage v-else-if="!hasTreeMatches && onlyAppearanceIssues && appliedQuery.trim() !== ''">
        {{ t('entities.emptyAppearanceSearch') }}
      </EmptyMessage>
      <EmptyMessage v-else-if="!hasTreeMatches && onlyAppearanceIssues">{{
        t('entities.emptyAppearance')
      }}</EmptyMessage>
      <EmptyMessage v-else-if="!hasTreeMatches && onlyLevelEntities && appliedQuery.trim() !== ''">
        {{ t('entities.emptyLevelSearch') }}
      </EmptyMessage>
      <EmptyMessage v-else-if="!hasTreeMatches && onlyLevelEntities">{{ t('entities.emptyLevel') }}</EmptyMessage>
      <EmptyMessage v-else-if="!hasTreeMatches">{{ t('entities.emptySearch') }}</EmptyMessage>
    </template>
  </div>
</template>

<style scoped lang="scss">
@use '../../../palette' as *;

.EntityListWidget {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0 8px 8px;
  overflow: hidden;

  // the count of the level sits in the heading, on the right, where a widget keeps its action: the list has none, and
  // the total is the number the author opens it for (2026-11-22, the owner)
  .total {
    color: $text-muted;
    font-size: 11px;
  }

  .drop-notice {
    flex: none;
    margin: 0 0 6px;
  }

  .folder-icon {
    display: flex;
    flex: none;
    color: $text-subtle;
  }

  .filters {
    display: flex;
    flex: none;
    gap: 6px;

    // the field takes the room the filter button leaves
    .SearchField {
      flex: 1;
      min-width: 0;
    }
  }

  .filter-control {
    position: relative;
    display: flex;
    flex: none;
  }

  .filter-trigger {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  // the number of the active filters sits on the corner of the button, the way a badge marks a setting that is on
  .filter-count {
    position: absolute;
    top: -6px;
    right: -7px;
    min-width: 12px;
    height: 12px;
    padding: 0 3px;
    border-radius: 6px;
    background: $accent;
    color: $ink;
    font-size: 9px;
    font-weight: 600;
    line-height: 12px;
    text-align: center;
    pointer-events: none;
  }

  .filter-menu {
    position: absolute;
    z-index: 50;
    top: calc(100% + 4px);
    right: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 240px;
    padding: 4px;
    background: $surface-float;
    border: 1px solid $border;
    border-radius: 6px;
    box-shadow: 0 10px 28px rgba($ink, 0.55);
  }

  // an option row is the whole toggle: the row is clicked, the check and the tint say it is on
  .filter-option {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: $text;
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;

    &:hover {
      background: $surface-panel;
    }

    &:focus-visible {
      outline: 1px solid $interactive;
    }

    &.is-active {
      color: $text-strong;
      background: rgba($accent, 0.15);

      svg {
        color: $accent;
      }
    }
  }

  .filter-check-space {
    width: 12px;
    height: 12px;
    flex: none;
  }

  .filter-meta {
    display: inline-flex;
    flex: none;
    align-items: center;
    margin-left: auto;
  }

  .filter-label {
    display: flex;
    gap: 4px;
    align-items: baseline;
    min-width: 0;
  }

  .filter-total {
    flex: none;
    color: $text-subtle;
    font-variant-numeric: tabular-nums;
  }

  .filter-indicator {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;

    &.is-edited {
      background: $accent;
    }

    &.is-error {
      background: $diagnostic-error;
    }

    &.is-appearance {
      background: $diagnostic-warning;
    }
  }

  .sections {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    margin-top: 20px;
    // the rows stop before the scrollbar, the way the rows of the group inspector do: the bar takes the right edge
    padding: 0 10px 0 0;
    overflow-y: auto;
    // the color of the sticky heads under them: the rows must not show through a head (2026-11-25, the owner). The head
    // takes it from the custom property of the shared accordion row, so the hover of the row still wins over the color:
    // a background-color here would have the same weight as the hover, and the later rule would win.
    --row-head-color: #{$surface-app};
  }

  // the head of an accordion stays at the top of the box while the rows of its folder scroll under it
  .sections :deep(.AccordionRow > .head) {
    position: sticky;
    top: 0;
    z-index: 1;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 2px 0 0 4px;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 3px 6px;
    border-radius: 3px;

    &:nth-child(even) {
      background-color: rgba($surface-panel, 0.45);
    }

    // a click picks the row: the entity (or the player of the level) takes the soft accent of a selected row, the same
    // the group inspector uses (2026-11-24, the owner: no button, just a row that says its name and jumps with its eye)
    cursor: pointer;

    &.is-selected {
      background-color: rgba($accent, 0.15);
    }

    // the dot of a row whose script has a local change: the record of the text lives in the browser (TODO 381)
    .edited {
      flex: none;
      width: 6px;
      height: 6px;
      background: $accent;
      border-radius: 50%;
    }

    .name {
      flex: 1;
      overflow: hidden;
      color: $text;
      font-size: 12px;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    // the jump is the row action of the shared button, the way the group inspector keeps it
  }
}
</style>
