/**
 * The models of the interactive objects of the game: the paths their files live at, the geometry and the materials of an
 * FTL, and the views the editor draws.
 *
 * @remarks
 * The parts live in files of their own under `interactiveModel/`: `paths.ts` (where the model and the script of an entity
 * are), `geometry.ts` (the faces grouped by texture and blend mode), `materials.ts` (the textures and the blend of every
 * group) and `views.ts` (the mesh of a model, the first person variant and the group the caller places). This module is
 * the public face of the folder: the editor imports the models from here, so a part can move inside the folder without a
 * change outside it.
 */
export * from './interactiveModel/geometry.ts'

export * from './interactiveModel/materials.ts'
export * from './interactiveModel/paths.ts'
export * from './interactiveModel/views.ts'
