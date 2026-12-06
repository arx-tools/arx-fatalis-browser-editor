/**
 * The indentation of the ASL scripts: the leading whitespace, and the change of a Tab or a Shift+Tab.
 *
 * @remarks
 * The rules are the ones of the editor's texts ({@link ../../editorText/indent.ts}): the two editors indent with the same
 * two spaces, and the tab size of the scripts is the default one of the module.
 */
export {
  INDENT_SIZE,
  indentChangeOf,
  leadingIndentOf,
  nextIndentColumnsOf,
  previousIndentColumnsOf,
  type IndentChange,
  type IndentDirection,
  type IndentEdit,
  type LineIndent,
} from '../editorText/indent.ts'
