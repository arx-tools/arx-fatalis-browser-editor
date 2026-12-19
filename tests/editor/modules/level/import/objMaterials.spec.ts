import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fileNameOfPath, mtllibsOfObj, parseMtl } from '../../../../../src/editor/modules/level/import/objMaterials.ts'

void describe('mtllibsOfObj', () => {
  void it('reads the material libraries of an OBJ file', () => {
    const obj = `mtllib tree.mtl
mtllib materials\\wood.mtl
v 0 0 0
f 1 1 1
`

    assert.deepEqual(mtllibsOfObj(obj), ['tree.mtl', 'materials\\wood.mtl'])
    assert.equal(fileNameOfPath('materials\\wood.mtl'), 'wood.mtl')
  })
})

void describe('parseMtl', () => {
  void it('reads the materials and their diffuse textures', () => {
    const mtl = `# a small material library
newmtl wood
Ka 0.1 0.1 0.1
map_Kd textures/wall.png

newmtl plain
Kd 1 1 1
`
    const materials = parseMtl(mtl)

    assert.deepEqual(materials.get('wood'), { name: 'wood', textureName: 'textures/wall.png' })
    assert.deepEqual(materials.get('plain'), { name: 'plain', textureName: undefined })
    assert.equal(fileNameOfPath(materials.get('wood')?.textureName ?? ''), 'wall.png')
  })
})
