import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  collectKinds,
  collectInstances,
  emptyLayout,
  flexSizes,
  instanceOfNode,
  layoutEquals,
  layoutShapeEquals,
  lockAxesOfInstance,
  parseLayoutNode,
  type LayoutNode,
  type LayoutNodeWidget,
} from '../../../../src/editor/modules/layout/layoutNode.ts'
import {
  editorLayout,
  lighterLayout,
  painterLayout,
  viewerLayout,
} from '../../../../src/editor/modules/layout/layoutPresets.ts'

/**
 * A widget leaf of the test trees.
 *
 * @param kind The identifier of the widget kind.
 * @param instance The identifier of the widget instance, when it is not the singleton of the kind.
 *
 * @returns The leaf.
 */
function widget(kind: string, instance?: string): LayoutNodeWidget {
  if (instance === undefined) {
    return { type: 'widget', kind }
  }

  return { type: 'widget', kind, instance }
}

/**
 * A split of the test trees.
 *
 * @param orientation Which way the nodes follow each other.
 * @param children The nodes to place next to (or above) each other.
 *
 * @returns The tree node, with equal shares.
 */
function split(orientation: 'horizontal' | 'vertical', children: LayoutNode[]): LayoutNode {
  return {
    type: 'split',
    orientation,
    sizes: flexSizes(
      ...children.map(() => {
        return 1 / children.length
      }),
    ),
    children,
  }
}

/**
 * Reads the box a preset locks a widget to.
 *
 * @remarks
 * The two sides of a lock live on two levels of the tree (the width on a horizontal split, the height on a vertical
 * one), so the walk carries both down to the leaf, the way the shell puts the lock back on the node of the widget.
 *
 * @param tree The preset to read.
 * @param kind The kind of the widget to look for.
 *
 * @returns The box the widget is locked to, or `undefined` when it is free.
 */
function lockOfKind(tree: LayoutNode, kind: string): { width: number; height: number } | undefined {
  /**
   * Walks one node of the tree with the sides its ancestors have fixed.
   *
   * @param node The node to walk.
   * @param width The width the ancestors fixed, or `undefined`.
   * @param height The height the ancestors fixed, or `undefined`.
   *
   * @returns The lock of the widget, or `undefined` when nothing under the node is locked.
   */
  function walk(
    node: LayoutNode,
    width: number | undefined,
    height: number | undefined,
  ): { width: number; height: number } | undefined {
    if (node.type === 'empty') {
      return undefined
    }

    if (node.type === 'widget') {
      if (width === undefined || height === undefined || node.kind !== kind) {
        return undefined
      }

      return { width, height }
    }

    for (const [index, child] of node.children.entries()) {
      const size = node.sizes[index]
      let nextWidth = width
      let nextHeight = height

      if (size?.kind === 'fixed' && node.orientation === 'horizontal') {
        nextWidth = size.px
      } else if (size?.kind === 'fixed') {
        nextHeight = size.px
      }

      const found = walk(child, nextWidth, nextHeight)

      if (found !== undefined) {
        return found
      }
    }

    return undefined
  }

  return walk(tree, undefined, undefined)
}

void describe('the editor preset', () => {
  void it('puts the three fixed views on the left, the walkable view in the middle and the settings on the right', () => {
    const root = editorLayout as Extract<LayoutNode, { type: 'split' }>

    assert.equal(root.orientation, 'horizontal')
    assert.deepEqual(collectKinds(root), [
      'fixed-view',
      '3d-view',
      'undo-redo',
      'edit-settings',
      'csg-operations',
      'group-inspector',
      'anchor-controls',
    ])
    assert.deepEqual(collectInstances(root), [
      'fixed-view',
      'fixed-view#left',
      'fixed-view#front',
      '3d-view',
      'undo-redo',
      'edit-settings',
      'csg-operations',
      'group-inspector',
      'anchor-controls',
    ])
  })

  void it('locks the widgets to the sizes the owner measured off the plate', () => {
    assert.deepEqual(lockOfKind(editorLayout, 'fixed-view'), { width: 350, height: 300 })
    assert.deepEqual(lockOfKind(editorLayout, 'undo-redo'), { width: 350, height: 50 })
    assert.deepEqual(lockOfKind(editorLayout, 'edit-settings'), { width: 350, height: 160 })
    assert.deepEqual(lockOfKind(editorLayout, 'anchor-controls'), { width: 350, height: 200 })
  })

  void it('leaves the widgets the owner did not size free', () => {
    const locks = ['3d-view', 'group-inspector'].map((kind) => {
      return lockOfKind(editorLayout, kind)
    })

    assert.deepEqual(locks, [undefined, undefined])
  })
})

void describe('the presets', () => {
  void it('puts the render performance readout on the viewer, and not on the editor', () => {
    // 2026-11-08, the owner: the viewer is the layout for looking at a level, so the numbers of the renderer are there;
    // the editor keeps its two numbers (the statistics and the inspector) instead
    assert.deepEqual(
      [editorLayout, viewerLayout].map((tree) => {
        return collectKinds(tree).includes('render-performance')
      }),
      [false, true],
    )
  })
})

void describe('the viewer preset', () => {
  void it('puts the keys on the left, the walkable view in the middle and the plan in the right column', () => {
    const root = viewerLayout as Extract<LayoutNode, { type: 'split' }>

    assert.equal(root.orientation, 'horizontal')
    assert.deepEqual(collectKinds(root), [
      'keyboard-shortcuts',
      'clipboard',
      '3d-view',
      'fixed-view',
      'jump-to-location',
      'render-performance',
      'minimap',
    ])
    assert.deepEqual(root.sizes, [
      { kind: 'fixed', px: 350 },
      { kind: 'auto', ratio: 1 },
      { kind: 'fixed', px: 350 },
    ])
  })

  void it('locks the fixed view and the jump to the sizes the owner measured off the plate', () => {
    assert.deepEqual(lockOfKind(viewerLayout, 'fixed-view'), { width: 350, height: 403 })
    assert.deepEqual(lockOfKind(viewerLayout, 'jump-to-location'), { width: 350, height: 70 })
  })

  void it('puts the minimap at the bottom of the right column, locked to 340 high', () => {
    // 2026-12-23, the owner: the map is the last block of the viewer, under the numbers of the renderer
    assert.deepEqual(lockOfKind(viewerLayout, 'minimap'), { width: 350, height: 340 })
  })

  void it('puts the clipboard inspector under the keys, locked to the box of the plate', () => {
    // 2026-12-01, the owner: the copy and the paste are a step away from the keys, and the keys keep the rest of the
    // column, free along the height
    assert.deepEqual(lockOfKind(viewerLayout, 'clipboard'), { width: 350, height: 400 })
  })

  void it('leaves the keys and the numbers free along the height', () => {
    // the keys take the whole left column, and the numbers the rest of the right one: a lock would stop them following
    assert.equal(lockOfKind(viewerLayout, 'keyboard-shortcuts'), undefined)
    assert.equal(lockOfKind(viewerLayout, '3d-view'), undefined)
    assert.equal(lockOfKind(viewerLayout, 'render-performance'), undefined)
  })
})

void describe('the painter preset', () => {
  void it('gives the place of the keys to the selection inspector', () => {
    // 2026-11-16, the owner: the keys left the preset, and the selection inspector takes the room under the polygon
    // inspector; the Face Flag Mapper joined under it, locked to 350 high
    assert.equal(collectKinds(painterLayout).includes('keyboard-shortcuts'), false)
    assert.deepEqual(lockOfKind(painterLayout, 'polygon-inspector'), { width: 350, height: 185 })
    assert.equal(lockOfKind(painterLayout, 'selection-inspector'), undefined)
    assert.equal(collectKinds(painterLayout).includes('face-flag-mapper'), true)
    assert.deepEqual(lockOfKind(painterLayout, 'face-flag-mapper'), { width: 350, height: 350 })
  })
})

void describe('the lighter preset', () => {
  void it('puts the normals under the global lighting controls, locked', () => {
    assert.equal(collectKinds(lighterLayout).includes('normals-controls'), true)
    assert.deepEqual(lockOfKind(lighterLayout, 'lighting-controls'), { width: 350, height: 180 })
    assert.deepEqual(lockOfKind(lighterLayout, 'normals-controls'), { width: 350, height: 120 })
  })
})

void describe('collectKinds', () => {
  void it('gives the kinds of the editor layout', () => {
    assert.deepEqual(collectKinds(editorLayout).toSorted(), [
      '3d-view',
      'anchor-controls',
      'csg-operations',
      'edit-settings',
      'fixed-view',
      'group-inspector',
      'undo-redo',
    ])
  })

  void it('keeps the order of the layout', () => {
    const tree = split('vertical', [widget('help'), widget('view3d')])

    assert.deepEqual(collectKinds(tree), ['help', 'view3d'])
  })

  void it('gives a single kind for a leaf', () => {
    assert.deepEqual(collectKinds(widget('camera')), ['camera'])
  })

  void it('lists a kind once', () => {
    const inner = split('vertical', [widget('help'), widget('camera')])
    const tree = split('horizontal', [widget('help'), inner])

    assert.deepEqual(collectKinds(tree), ['help', 'camera'])
  })

  void it('gives nothing for the empty layout', () => {
    assert.deepEqual(collectKinds(emptyLayout), [])
  })
})

void describe('widget instances', () => {
  void it('reads the kind as the instance of a leaf without one', () => {
    assert.equal(instanceOfNode(widget('help')), 'help')
    assert.equal(instanceOfNode(widget('help', 'help#2')), 'help#2')
  })

  void it('lists the instances in order, without duplicates', () => {
    const tree = split('vertical', [widget('help'), split('horizontal', [widget('help', 'help#2'), widget('camera')])])

    assert.deepEqual(collectInstances(tree), ['help', 'help#2', 'camera'])
  })

  void it('finds the lock axes of a leaf by its instance', () => {
    const tree = split('horizontal', [widget('help'), widget('camera', 'camera#2')])

    assert.deepEqual(lockAxesOfInstance(tree, 'camera#2'), { width: true, height: false })
  })
})

void describe('layoutEquals', () => {
  void it('accepts the same tree', () => {
    assert.equal(layoutEquals(editorLayout, editorLayout), true)
  })

  void it('sees a different kind', () => {
    assert.equal(layoutEquals(widget('help'), widget('camera')), false)
  })

  void it('sees a different instance of the same kind', () => {
    assert.equal(layoutEquals(widget('help'), widget('help', 'help#2')), false)
  })

  void it('sees a different shape', () => {
    const tree = split('horizontal', [widget('help')])

    assert.equal(layoutEquals(widget('help'), tree), false)
  })

  void it('sees a different orientation', () => {
    const horizontal = split('horizontal', [widget('help'), widget('camera')])
    const vertical = split('vertical', [widget('help'), widget('camera')])

    assert.equal(layoutEquals(horizontal, vertical), false)
  })

  void it('allows a rounding difference in the sizes', () => {
    const first = split('horizontal', [widget('help'), widget('camera')])
    const second = { ...first, sizes: flexSizes(0.5001, 0.4999) }

    assert.equal(layoutEquals(first, second), true)
  })

  void it('sees a real size change', () => {
    const first = split('horizontal', [widget('help'), widget('camera')])
    const second = { ...first, sizes: flexSizes(0.7, 0.3) }

    assert.equal(layoutEquals(first, second), false)
  })

  void it('takes two empty layouts for the same, and never an empty one for a tree', () => {
    const tree = split('horizontal', [widget('a'), widget('b')])

    assert.equal(layoutEquals(emptyLayout, { type: 'empty' }), true)
    assert.equal(layoutEquals(emptyLayout, widget('help')), false)
    assert.equal(layoutEquals(widget('help'), emptyLayout), false)
    assert.equal(layoutEquals(emptyLayout, tree), false)
  })
})

void describe('layoutShapeEquals', () => {
  void it('accepts the same tree, whatever the sizes are', () => {
    const first = split('horizontal', [widget('help'), split('vertical', [widget('camera'), widget('plan')])])
    const second = { ...first, sizes: flexSizes(0.2, 0.8) }

    assert.equal(layoutShapeEquals(first, second), true)
  })

  void it('sees a different kind', () => {
    assert.equal(layoutShapeEquals(widget('help'), widget('camera')), false)
  })

  void it('sees a different instance of the same kind', () => {
    assert.equal(layoutShapeEquals(widget('help'), widget('help', 'help#2')), false)
  })

  void it('sees a different shape', () => {
    const tree = split('horizontal', [widget('help')])

    assert.equal(layoutShapeEquals(widget('help'), tree), false)
  })

  void it('sees a different orientation and a different nesting', () => {
    const flat = split('horizontal', [widget('help'), widget('camera')])
    const vertical = split('vertical', [widget('help'), widget('camera')])
    const nested = split('horizontal', [widget('help'), split('vertical', [widget('camera'), widget('plan')])])

    assert.equal(layoutShapeEquals(flat, vertical), false)
    assert.equal(layoutShapeEquals(flat, nested), false)
  })

  void it('takes two empty layouts for the same, and never an empty one for a tree', () => {
    assert.equal(layoutShapeEquals(emptyLayout, { type: 'empty' }), true)
    assert.equal(layoutShapeEquals(emptyLayout, widget('help')), false)
    assert.equal(layoutShapeEquals(widget('help'), emptyLayout), false)
  })
})

void describe('parseLayoutNode', () => {
  void it('reads the default layout back', () => {
    const parsed = parseLayoutNode(structuredClone(editorLayout))

    assert.ok(parsed)
    assert.equal(layoutEquals(parsed, editorLayout), true)
  })

  void it('reads the instance of a widget back', () => {
    assert.deepEqual(parseLayoutNode({ type: 'widget', kind: 'help', instance: 'help#2' }), widget('help', 'help#2'))
  })

  void it('drops an instance that is not a string or is empty', () => {
    assert.equal(parseLayoutNode({ type: 'widget', kind: 'help', instance: 2 }), null)
    assert.equal(parseLayoutNode({ type: 'widget', kind: 'help', instance: '' }), null)
  })

  void it('leaves the instance of the singleton out', () => {
    assert.deepEqual(parseLayoutNode({ type: 'widget', kind: 'help', instance: 'help' }), widget('help'))
  })

  void it('rejects everything that is not a layout', () => {
    assert.equal(parseLayoutNode(null), null)
    assert.equal(parseLayoutNode(42), null)
    assert.equal(parseLayoutNode('layout'), null)
    assert.equal(parseLayoutNode({}), null)
    assert.equal(parseLayoutNode({ type: 'widget' }), null)
    assert.equal(parseLayoutNode({ type: 'widget', kind: '' }), null)
    assert.equal(parseLayoutNode({ type: 'split', orientation: 'diagonal' }), null)
    assert.equal(parseLayoutNode({ type: 'split', orientation: 'horizontal', children: [] }), null)
  })

  void it('drops a child that is not a layout', () => {
    const parsed = parseLayoutNode({
      type: 'split',
      orientation: 'horizontal',
      sizes: flexSizes(0.5, 0.5),
      children: [widget('help'), { type: 'nonsense' }],
    })

    assert.deepEqual(parsed, widget('help'))
  })

  void it('reads the empty layout back', () => {
    assert.deepEqual(parseLayoutNode({ type: 'empty' }), emptyLayout)
  })

  void it('drops the empty layout from the children of a split', () => {
    const parsed = parseLayoutNode({
      type: 'split',
      orientation: 'horizontal',
      sizes: flexSizes(0.5, 0.5),
      children: [widget('help'), { type: 'empty' }],
    })

    // the empty layout is the root of a layout, never a child of a split: a stored one is dropped like an unknown kind
    assert.deepEqual(parsed, widget('help'))
  })

  void it('renormalizes the sizes of the kept children', () => {
    const parsed = parseLayoutNode({
      type: 'split',
      orientation: 'horizontal',
      sizes: flexSizes(0.1, 0.1, 0.8),
      children: [widget('help'), widget('camera'), { type: 'nonsense' }],
    })

    assert.ok(parsed)
    assert.equal(parsed.type, 'split')
    assert.deepEqual(parsed.sizes, flexSizes(0.5, 0.5))
  })
})
