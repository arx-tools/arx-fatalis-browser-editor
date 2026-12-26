import type { Meta, StoryObj } from '@storybook/vue3-vite'
import TreeBranch from './TreeBranch.vue'
import './TreeBranch.stories.scss'

/**
 * The branch of a tree row: the stem and the arm under the caret of the keyboard help and the lighting controls.
 */
const meta = {
  title: 'Editor/TreeBranch',
  component: TreeBranch,
  args: {
    last: false,
    arm: true,
    armSide: 'left',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof TreeBranch>

export default meta

type Story = StoryObj<typeof meta>

/**
 * The branch of a row that has a later sibling: the stem runs on below the row.
 */
export const Branch: Story = {
  render: (args) => {
    return {
      components: { TreeBranch },
      setup() {
        return { args }
      },
      template: `
        <div class="tree-branch-story">
          <TreeBranch v-bind="args" />
          <span>Child label</span>
        </div>
      `,
    }
  },
}

/**
 * The branch of the last child: the stem closes at the arm.
 */
export const LastChild: Story = {
  args: {
    last: true,
  },
  render: (args) => {
    return {
      components: { TreeBranch },
      setup() {
        return { args }
      },
      template: `
        <div class="tree-branch-story">
          <TreeBranch v-bind="args" />
          <span>Last child</span>
        </div>
      `,
    }
  },
}

/**
 * The branch before the label: the settings trees turn the arm to the right, toward the label.
 */
export const ArmRight: Story = {
  args: {
    armSide: 'right',
  },
  render: (args) => {
    return {
      components: { TreeBranch },
      setup() {
        return { args }
      },
      template: `
        <div class="tree-branch-story">
          <TreeBranch v-bind="args" />
          <span>Child label</span>
        </div>
      `,
    }
  },
}

/**
 * The stem without an arm: the deeper branch of a nested child carries the line through its parent's sibling row.
 */
export const StemOnly: Story = {
  args: {
    arm: false,
  },
  render: (args) => {
    return {
      components: { TreeBranch },
      setup() {
        return { args }
      },
      template: `
        <div class="tree-branch-story">
          <TreeBranch v-bind="args" />
          <span>Stem only</span>
        </div>
      `,
    }
  },
}
