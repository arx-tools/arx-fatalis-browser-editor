import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'
import RenamePopup from './RenamePopup.vue'

/**
 * The input of a rename: the name the author pressed `F2` on, and the places of it.
 */
const meta = {
  title: 'Editor/RenamePopup',
  component: RenamePopup,
  args: {
    inputId: 'story-rename-input',
    request: {
      name: 'size',
      label: '$size',
      count: 2,
      left: 80,
      top: 80,
      invalidPattern: /[\s"#$'{}]/u,
      apply: () => undefined,
    },
  },
  tags: ['autodocs'],
} satisfies Meta<typeof RenamePopup>

export default meta

type Story = StoryObj<typeof meta>

/**
 * A variable of the `.rooms` source: the label shows the sigil, and the input edits the name without it.
 */
export const Variable: Story = {
  render: (args) => {
    return {
      components: { RenamePopup },
      setup() {
        const open = ref(true)

        return {
          args,
          open,
          close: (): void => {
            open.value = false
          },
        }
      },
      template: `
        <div>
          <button v-if="!open" type="button" @click="open = true">Open the rename</button>
          <RenamePopup v-if="open" v-bind="args" @close="close" />
        </div>
      `,
    }
  },
}

/**
 * A definition of the source, without a sigil in the label.
 */
export const Definition: Story = {
  args: {
    request: {
      name: 'corridor',
      label: 'corridor',
      count: 5,
      left: 80,
      top: 80,
      invalidPattern: /[\s"#$'{}]/u,
      apply: () => undefined,
    },
  },
  render: (args) => {
    return {
      components: { RenamePopup },
      setup() {
        const open = ref(true)

        return {
          args,
          open,
          close: (): void => {
            open.value = false
          },
        }
      },
      template: `
        <div>
          <button v-if="!open" type="button" @click="open = true">Open the rename</button>
          <RenamePopup v-if="open" v-bind="args" @close="close" />
        </div>
      `,
    }
  },
}
