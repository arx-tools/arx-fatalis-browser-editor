import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'
import InlineNameInput from './InlineNameInput.vue'

/**
 * The field of a rename in a row, with the focus and the selection of the whole name.
 */
const meta = {
  title: 'Editor/InlineNameInput',
  component: InlineNameInput,
  args: {
    modelValue: 'Hallway',
    placeholder: 'Unnamed area',
    label: 'The name of room 2',
    inputId: 'story-room-name',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof InlineNameInput>

export default meta

type Story = StoryObj<typeof meta>

/**
 * The field in a row, the way the room inspector shows it.
 */
export const InARow: Story = {
  render: (args) => {
    return {
      components: { InlineNameInput },
      setup() {
        const value = ref(args.modelValue)

        return { args, value }
      },
      template: `
        <div style="display: flex; align-items: center; gap: 6px; width: 260px; color: #e6e0d4; font-size: 12px">
          <span>Hallway</span>
          <InlineNameInput
            v-model="value"
            :placeholder="args.placeholder"
            :label="args.label"
            :input-id="args.inputId"
          />
        </div>
      `,
    }
  },
}
