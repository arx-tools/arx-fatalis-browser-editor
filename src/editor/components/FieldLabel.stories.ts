import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'
import { Eye, Power } from 'lucide-vue-next'
import FieldLabel from './FieldLabel.vue'
import NumberField from './NumberField.vue'
import ToggleButton from './ToggleButton.vue'
import TreeBranch from './TreeBranch.vue'
import './FieldLabel.stories.scss'

/**
 * The caption of a control: above it (the thin camera and jump widgets) or beside it (the settings rows).
 */
const meta = {
  title: 'Editor/FieldLabel',
  component: FieldLabel,
  args: {
    label: 'Pitch',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof FieldLabel>

export default meta

type Story = StoryObj<typeof meta>

/**
 * The caption above a text field: the cell of the camera form and the jump.
 */
export const Above: Story = {
  render: (args) => {
    return {
      components: { FieldLabel, NumberField },
      setup() {
        return { args }
      },
      template:
        '<FieldLabel v-bind="args"><NumberField model-value="42" label="Pitch" style="width: 64px" /></FieldLabel>',
    }
  },
}

/**
 * The caption beside the control: one line per setting, the label and the control split in the golden ratio.
 */
export const Inline: Story = {
  args: {
    label: 'Threshold',
    inline: true,
  },
  render: (args) => {
    return {
      components: { FieldLabel, NumberField },
      setup() {
        return { args }
      },
      template:
        '<FieldLabel v-bind="args" style="width: 350px"><NumberField model-value="20" label="Threshold" style="width: 56px" /></FieldLabel>',
    }
  },
}

/**
 * A column of settings: the label column is the same in every row, the controls start at the same x, and the tree
 * branch of the lighting controls leads the nested rows.
 */
export const SettingsColumn: Story = {
  render: () => {
    return {
      components: { FieldLabel, ToggleButton, Eye, Power, TreeBranch },
      setup() {
        const lights = ref(false)
        const dynamic = ref(true)
        const flat = ref(false)

        return { lights, dynamic, flat }
      },
      template: `
        <div class="field-label-settings-story">
          <FieldLabel label="Light markers (hotkey: L)" inline>
            <ToggleButton :pressed="lights" label="Light markers" @update:pressed="lights = $event">
              <Eye :size="14" aria-hidden="true" />
            </ToggleButton>
          </FieldLabel>
          <FieldLabel label="Lighting Profile" inline>
            <select>
              <option>Arx</option>
              <option>Realistic</option>
              <option>Flat</option>
              <option>Texture Rainbow</option>
            </select>
          </FieldLabel>
          <FieldLabel label="Dynamic lights" inline>
            <template #leading><TreeBranch arm-side="right" /></template>
            <ToggleButton :pressed="dynamic" label="Dynamic lights" @update:pressed="dynamic = $event">
              <Power :size="14" aria-hidden="true" />
            </ToggleButton>
          </FieldLabel>
          <FieldLabel label="Flat shading" inline>
            <template #leading><TreeBranch last arm-side="right" /></template>
            <ToggleButton :pressed="flat" label="Flat shading" @update:pressed="flat = $event">
              <Power :size="14" aria-hidden="true" />
            </ToggleButton>
          </FieldLabel>
        </div>
      `,
    }
  },
}

/**
 * The anchor switch with its temporary hotkey in the label.
 */
export const WithHotkey: Story = {
  args: {
    label: 'Anchors (hotkey: O)',
    inline: true,
  },
  render: (args) => {
    return {
      components: { FieldLabel, ToggleButton, Eye },
      setup() {
        const pressed = ref(false)

        return { args, pressed }
      },
      template: `
        <FieldLabel v-bind="args" class="field-label-story">
          <ToggleButton :pressed="pressed" label="Anchors" @update:pressed="pressed = $event">
            <Eye :size="14" aria-hidden="true" />
          </ToggleButton>
        </FieldLabel>
      `,
    }
  },
}
