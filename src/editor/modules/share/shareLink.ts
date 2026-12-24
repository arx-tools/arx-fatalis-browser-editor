/**
 * A parameter of a link of the editor, with the words the share dialog gives it.
 */
export type ShareParameter = {
  /**
   * The key of the url parameter.
   */
  readonly key: string
  /**
   * The value of the parameter, as the url carries it.
   */
  readonly value: string
  /**
   * The name the dialog shows for the parameter.
   */
  readonly label: string
  /**
   * What the parameter does, in one sentence.
   */
  readonly description: string
  /**
   * Whether the parameter is in the link when the dialog opens.
   */
  readonly selected: boolean
}

type ParameterInfo = {
  readonly label: string
  readonly description: string
  readonly content: boolean
}

/**
 * The parameters of the editor, with the words of the dialog.
 *
 * @remarks
 * The content is what makes the level of the link: the map, the seed and the camera. The environment and the view are
 * facts of the browser or of the session, so they start unchecked: the author can still add them by hand.
 */
const PARAMETERS: Readonly<Record<string, ParameterInfo>> = {
  map: { label: 'Map', description: 'The level that opens.', content: true },
  seed: { label: 'Seed', description: 'The seed the level is generated from.', content: true },
  position: { label: 'Camera position', description: 'Where the camera of the walkable view stands.', content: true },
  rotation: { label: 'Camera rotation', description: 'Where the camera of the walkable view looks.', content: true },
  fromZip: { label: 'Archive', description: 'The archive the level comes from.', content: true },
  dataDir: {
    label: 'Data directory',
    description: 'The local folder of the game. It works only on this machine.',
    content: false,
  },
  layout: { label: 'Layout', description: 'The arrangement of the widgets on the screen.', content: false },
}

/**
 * The parameters of the current link, for the share dialog.
 *
 * @param href The whole url of the editor.
 *
 * @returns The parameters of the query string, in the order of the url.
 */
export function shareParametersOf(href: string): ShareParameter[] {
  const params = new URL(href).searchParams
  const result: ShareParameter[] = []

  for (const [key, value] of params) {
    const info = PARAMETERS[key]

    result.push({
      key,
      value,
      label: info?.label ?? key,
      description: info?.description ?? 'Another parameter of the editor link.',
      selected: info?.content ?? true,
    })
  }

  return result
}

/**
 * Builds the link from the parameters the author checked.
 *
 * @param href The whole url of the editor.
 * @param selected The keys of the parameters the link carries.
 *
 * @returns The link with only the selected query parameters.
 */
export function shareLinkOf(href: string, selected: ReadonlySet<string>): string {
  const url = new URL(href)
  const next = new URLSearchParams()

  for (const [key, value] of url.searchParams) {
    if (selected.has(key)) {
      next.append(key, value)
    }
  }

  url.search = next.toString()

  return url.href
}
