import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { useOpenSections } from '../../../../../src/editor/components/widgets/shared/useOpenSections.ts'

void describe('useOpenSections', () => {
  void it('starts with the sections it was given', () => {
    const sections = useOpenSections(['static', 'dynamic'])

    assert.equal(sections.isOpenOf('static'), true)
    assert.equal(sections.isOpenOf('dynamic'), true)
  })

  void it('starts closed without an initial section', () => {
    const sections = useOpenSections<string>()

    assert.equal(sections.isOpenOf('items'), false)
  })

  void it('opens and closes a section with the toggle', () => {
    const sections = useOpenSections<string>()

    sections.toggleOf('items')
    assert.equal(sections.isOpenOf('items'), true)

    sections.toggleOf('items')
    assert.equal(sections.isOpenOf('items'), false)
  })

  void it('opens a section again without closing it on a second open', () => {
    const sections = useOpenSections<string>()

    sections.openOf('items')
    sections.openOf('items')

    assert.equal(sections.isOpenOf('items'), true)
  })
})
