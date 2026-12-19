import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { shareLinkOf, shareParametersOf } from '../../../../src/editor/modules/share/shareLink.ts'

void describe('shareParametersOf', () => {
  void it('reads the parameters of the link and keeps the content checked by default', () => {
    const parameters = shareParametersOf(
      'https://example.test/editor/?map=blank-flat&seed=123&position=1%2C2%2C3&dataDir=%2Ftmp&layout=viewer',
    )

    assert.deepEqual(
      parameters.map((parameter) => {
        return parameter.key
      }),
      ['map', 'seed', 'position', 'dataDir', 'layout'],
    )
    assert.equal(
      parameters.find((parameter) => {
        return parameter.key === 'map'
      })?.selected,
      true,
    )
    assert.equal(
      parameters.find((parameter) => {
        return parameter.key === 'dataDir'
      })?.selected,
      false,
    )
    assert.equal(
      parameters.find((parameter) => {
        return parameter.key === 'layout'
      })?.selected,
      false,
    )
  })
})

void describe('shareLinkOf', () => {
  void it('builds the link from the chosen parameters only', () => {
    const link = new URL(
      shareLinkOf(
        'https://example.test/editor/?map=blank-flat&seed=123&position=1%2C2%2C3',
        new Set(['map', 'position']),
      ),
    )

    assert.equal(link.searchParams.get('map'), 'blank-flat')
    assert.equal(link.searchParams.get('position'), '1,2,3')
    assert.equal(link.searchParams.get('seed'), null)
  })
})
