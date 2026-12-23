import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { aslSegmentsOf } from '../../../modules/asl/segments.ts'
import ScriptPanel from './ScriptPanel.vue'

const TEXT = 'ON INIT {\n  SET #count 1\n}\n'

/**
 * One panel of the entity script dialog: the title, the source, the editor and the history of the script.
 */
const meta = {
  title: 'Editor/ScriptPanel',
  component: ScriptPanel,
  args: {
    panelKey: 'main',
    title: 'Main script',
    panel: {
      source: 'arx',
      found: true,
      text: TEXT,
    },
    path: 'data/npcs/human_base.asl',
    summary: '3 lines, 25 characters',
    canRevert: true,
    canUndo: false,
    canRedo: false,
    segments: aslSegmentsOf(TEXT),
    whitespaceVisible: false,
    readOnly: false,
    diagnostics: [],
    extensions: [],
  },
  tags: ['autodocs'],
} satisfies Meta<typeof ScriptPanel>

export default meta

type Story = StoryObj<typeof meta>

/**
 * The main script of an entity with its edited badge and the actions of the panel.
 */
export const Main: Story = {
  render: (args) => {
    return {
      components: { ScriptPanel },
      setup() {
        return { args }
      },
      template: '<div style="width: 640px; height: 360px"><ScriptPanel v-bind="args" style="height: 100%" /></div>',
    }
  },
}
