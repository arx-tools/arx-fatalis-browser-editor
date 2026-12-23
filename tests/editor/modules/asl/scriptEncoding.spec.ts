import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { encodedScriptBytesOf, iso885915ByteOf } from '../../../../src/editor/modules/asl/scriptEncoding.ts'

void describe('scriptEncoding', () => {
  void it('reads the letters of ISO 8859-15 that differ from Latin-1', () => {
    assert.equal(iso885915ByteOf('€'), 0xa4)
    assert.equal(iso885915ByteOf('Š'), 0xa6)
    assert.equal(iso885915ByteOf('š'), 0xa8)
    assert.equal(iso885915ByteOf('Ž'), 0xb4)
    assert.equal(iso885915ByteOf('ž'), 0xb8)
    assert.equal(iso885915ByteOf('Œ'), 0xbc)
    assert.equal(iso885915ByteOf('œ'), 0xbd)
    assert.equal(iso885915ByteOf('Ÿ'), 0xbe)
    assert.equal(iso885915ByteOf('é'), 0xe9)
    assert.equal(iso885915ByteOf('😀'), undefined)
    assert.equal(iso885915ByteOf('¤'), undefined)
  })

  void it('writes the game line ends and leaves the unknown characters out', () => {
    const bytes = encodedScriptBytesOf('ON INIT {\n SET #x "€"\n SET #y "😀"\n SET #z "¤"\n}')
    const text = new TextDecoder('iso-8859-15').decode(bytes)

    assert.equal(text, 'ON INIT {\r\n SET #x "€"\r\n SET #y ""\r\n SET #z ""\r\n}')
  })
})
