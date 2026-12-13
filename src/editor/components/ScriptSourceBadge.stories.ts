import type { Meta, StoryObj } from '@storybook/vue3-vite'
import ScriptSourceBadge from './ScriptSourceBadge.vue'

/**
 * The badge of the source of a script of the ASL dialog: `arx` for the file of the game's data directory, `custom` for
 * the one the zip of the level carries.
 */
const meta = {
  title: 'Editor/ScriptSourceBadge',
  component: ScriptSourceBadge,
  args: {
    source: 'arx',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof ScriptSourceBadge>

export default meta

type Story = StoryObj<typeof meta>

/**
 * The script of the game, from the data directory.
 */
export const Arx: Story = {}

/**
 * The script of the level, from its zip.
 */
export const Custom: Story = {
  args: {
    source: 'custom',
  },
}
