import { Quaternion, Vector3 } from 'three'

/**
 * The turn between the frame of the scene and the frame of the game.
 *
 * @remarks
 * The level is built with `M(x, y, z) = (-x, -y, z)` (see `arxVector3toVector3`), a half turn around Z. The compass of
 * the corner is turned by it so its triad shows the game's axes; the gizmos get the same turn, so their arrows point the
 * way the compass and the coordinate readout do: the green Y down the game's Y, the red X the game's X.
 */
export const GAME_TURN = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI)
