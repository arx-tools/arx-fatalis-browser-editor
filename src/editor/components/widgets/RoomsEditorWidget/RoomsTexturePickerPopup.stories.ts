import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'
import RoomsTexturePickerPopup from './RoomsTexturePickerPopup.vue'

/**
 * The popup of the picker of a texture of the `.rooms` source.
 */
const meta = {
  title: 'Editor/RoomsTexturePickerPopup',
  component: RoomsTexturePickerPopup,
  args: {
    currentName: 'jorge-[stone].jpg',
    currentSource: 'custom',
    left: 80,
    top: 80,
  },
  tags: ['autodocs'],
} satisfies Meta<typeof RoomsTexturePickerPopup>

export default meta

type Story = StoryObj<typeof meta>

/**
 * The popup open at the corner of the screen.
 */
export const Open: Story = {
  render: (args) => {
    return {
      components: { RoomsTexturePickerPopup },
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
          <button v-if="!open" type="button" @click="open = true">Open the picker</button>
          <RoomsTexturePickerPopup v-if="open" v-bind="args" @close="close" />
        </div>
      `,
    }
  },
}
