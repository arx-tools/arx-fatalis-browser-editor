import type { ArxMap, MapStatistics } from '../../../../generator/ArxMap.ts'
import { logicalFaceStatisticsOf } from '../../../modules/level/edit/modelFaceView.ts'
import { formatCount } from '../../../modules/format.ts'
import { t as tr } from '../../../modules/i18n/i18n.ts'

/**
 * One row of the statistics widget.
 */
export type StatisticsRow = {
  /**
   * The name shown on the left.
   */
  readonly label: string
  /**
   * The number shown on the right, already formatted.
   */
  readonly value: string
}

/**
 * What the widget shows while the level is on its way.
 */
const PENDING_VALUE = '…'

/**
 * Builds the rows of the statistics widget from the loaded level.
 *
 * @remarks
 * The rows are the same before and after the level arrives, so the widget does not jump: while the map is
 * not there the value is a single `…`, and the labels are fixed here (not in the component), so the order
 * and the names are testable.
 *
 * The count of the **selected** faces is not here: it is about the selection and not about the level, so it lives in
 * the Selection Inspector, under the textures the selected faces draw with (2026-11-04, the owner).
 *
 * The **rooms** are the ones the level uses (the rooms a face belongs to): the file can carry more records, with the
 * reserved 0 and the gaps an edit leaves, and the author counts the rooms they see.
 *
 * @param map The map of the loaded level, or `undefined` while it is loading.
 *
 * @returns The rows, in the order the widget shows them.
 */
export function mapStatisticsRows(
  map: { readonly statistics: MapStatistics; readonly roomCount: number } | undefined,
): StatisticsRow[] {
  if (map === undefined) {
    return [
      {
        get label(): string {
          return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.triangles')
        },
        value: PENDING_VALUE,
      },
      {
        get label(): string {
          return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.quads')
        },
        value: PENDING_VALUE,
      },
      {
        get label(): string {
          return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.totalFaces')
        },
        value: PENDING_VALUE,
      },
      {
        get label(): string {
          return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.lights')
        },
        value: PENDING_VALUE,
      },
      {
        get label(): string {
          return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.anchors')
        },
        value: PENDING_VALUE,
      },
      {
        get label(): string {
          return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.rooms')
        },
        value: PENDING_VALUE,
      },
      {
        get label(): string {
          return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.portals')
        },
        value: PENDING_VALUE,
      },
    ]
  }

  const { statistics } = map

  return [
    {
      get label(): string {
        return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.triangles_2')
      },
      value: formatCount(statistics.triangleCount),
    },
    {
      get label(): string {
        return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.quads_2')
      },
      value: formatCount(statistics.quadCount),
    },
    {
      get label(): string {
        return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.totalFaces_2')
      },
      value: formatCount(statistics.faceCount),
    },
    {
      get label(): string {
        return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.lights_2')
      },
      value: formatCount(statistics.lightCount),
    },
    {
      get label(): string {
        return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.anchors_2')
      },
      value: formatCount(statistics.anchorCount),
    },
    {
      get label(): string {
        return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.rooms_2')
      },
      value: formatCount(map.roomCount),
    },
    {
      get label(): string {
        return tr('ui.components.widgets.MapStatisticsWidget.mapStatistics.portals_2')
      },
      value: formatCount(statistics.portalCount),
    },
  ]
}

/**
 * Builds the rows of the statistics widget from the level and the current large-face view.
 *
 * @remarks
 * With the large face subdivision off, the baked tiles of a model face count as one face here, the same way they do in
 * the selection inspector, the room inspector and the group inspector. The other numbers of the level stay the ones of
 * the mesh.
 *
 * @param map The level of the loaded map, or `undefined` while it is loading.
 * @param showModelFaces Whether the large model faces are the counted faces.
 *
 * @returns The rows, in the order the widget shows them.
 */
export function mapStatisticsRowsOfViewOf(map: ArxMap | undefined, showModelFaces: boolean): StatisticsRow[] {
  if (map === undefined) {
    return mapStatisticsRows(undefined)
  }

  const faces = logicalFaceStatisticsOf(map, showModelFaces)

  return mapStatisticsRows({
    statistics: {
      ...map.statistics,
      ...faces,
    },
    roomCount: map.roomCount,
  })
}
