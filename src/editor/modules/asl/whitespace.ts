/**
 * The whitespace of the ASL scripts: the marks of the spaces and the tabs, and the guides of the indentation.
 *
 * @remarks
 * The rules are the ones of the editor's texts ({@link ../../editorText/marks.ts}): the two editors draw the same marks,
 * and the tab size of the scripts is the default one of the module. The editor of the ASL draws the marks in a layer of
 * its own over the text, so the words of the script stay the text of the `contenteditable`.
 */
export {
  DEFAULT_TAB_SIZE,
  SPACE_MARK,
  TAB_MARK,
  guideRunsOf,
  marksTextOf,
  whitespaceLinesOf,
} from '../editorText/marks.ts'
export type { GuideRun, WhitespaceLine } from '../editorText/marks.ts'

/**
 * The tab size the editor reads the scripts with.
 */
export const ASL_TAB_SIZE = 2
