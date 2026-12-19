import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'
import ResetSourceDialog from './ResetSourceDialog.vue'

/**
 * The dialog of the reset of the source: what the reset goes back to, and the actions of it.
 */
const meta = {
  title: 'Editor/ResetSourceDialog',
  component: ResetSourceDialog,
  args: {
    explanation:
      'The source goes back to the source the level was built from (the source of the blank level), the draft of the level goes, and the undo history of the level goes with it.',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof ResetSourceDialog>

export default meta

type Story = StoryObj<typeof meta>

/**
 * The dialog, with the reset action in the footer.
 */
export const Reset: Story = {
  render: (args) => {
    return {
      components: { ResetSourceDialog },
      setup() {
        const open = ref(true)

        return {
          args,
          open,
          close: (): void => {
            open.value = false
          },
          reset: (): void => {
            open.value = false
          },
        }
      },
      template: `
        <div>
          <button v-if="!open" type="button" @click="open = true">Open the reset</button>
          <ResetSourceDialog v-if="open" v-bind="args" @close="close" @reset="reset" />
        </div>
      `,
    }
  },
}
