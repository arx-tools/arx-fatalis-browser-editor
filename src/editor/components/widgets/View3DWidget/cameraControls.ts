import type { ArxVector3 } from 'arx-convert/types'
import { Euler, MathUtils, Vector3, type PerspectiveCamera, type Quaternion } from 'three'
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import type { Player } from '../../../../generator/Player.ts'
import { isKeyboardActionActive, setPointerLocked } from '../../../modules/keyboard/keyboard.ts'
import {
  applyGameAngle,
  gamePositionToWorld,
  isGameAngleInRange,
  readCameraPose,
  setCameraPose,
  type CameraPose,
} from '../camera/cameraPose.ts'
import { cameraAngle, cameraPosition } from '../camera/cameraState.ts'

/**
 * How far the camera moves in one second, in the level's units.
 *
 * @remarks
 * The archived loop moved `10` units per frame with no delta: at the 60 fps it was tuned on, that is
 * this speed. The loop here multiplies it with the elapsed time, so a slow frame does not slow the
 * camera down (and a fast one does not speed it up).
 */
const CAMERA_SPEED = 600

/**
 * What the camera controls need from the widget.
 */
export type CameraControlsOptions = {
  /**
   * The element the pointer lock is requested on (the canvas of the view).
   */
  readonly canvas: HTMLCanvasElement
  readonly camera: PerspectiveCamera
  /**
   * The scene position of the level, for the game ↔ three conversions.
   */
  readonly scene: ArxVector3
  /**
   * The player of the level: the camera starts where it stands, facing where it faces.
   */
  readonly player: Player
  /**
   * Called when the pose of the camera changed, with the new pose in the game's coordinates.
   *
   * @param pose Where the camera stands and looks now.
   */
  readonly onPoseChange?: (pose: CameraPose) => void
  /**
   * Called when the pointer lock is taken or released.
   *
   * @param locked True while the pointer is locked.
   */
  readonly onLockChange?: (locked: boolean) => void
  /**
   * Whether a click of the canvas may lock the pointer.
   *
   * @remarks
   * A click that ends a drag of the move gizmo is not a click of the view: the gizmo tells the widget that it just
   * moved the selection, and the camera stays free (the click would otherwise lock it around the gizmo). A click that
   * moved nothing is a click of the view, and it locks.
   *
   * @returns False while the click belongs to a drag of the gizmo.
   */
  readonly canLock?: () => boolean
}

/**
 * The camera of the 3D view: the pointer lock look, the WASD movement and the url persistence.
 *
 * @remarks
 * - the pointer lock comes from three's `PointerLockControls`: a click on the canvas locks the pointer,
 * a lost focus releases it
 * - the movement reads the `moveForward` / `moveBackward` / `moveLeft` / `moveRight` / `moveSlower`
 * actions of the keyboard module, which are `hold` actions and only fire while the pointer is locked.
 * The side steps stay horizontal; walking forward follows the view, exactly like the archived editor
 * - the pose is written into the `position` and `rotation` refs (in the game's coordinates), so the url
 * carries the camera and a link can be shared
 * - the widget above this class moves the camera the same way the mouse does, with
 * {@link CameraControls.applyPose}: the pose travels as the game's coordinates, both ways
 */
export class CameraControls {
  private readonly options: CameraControlsOptions
  private readonly controls: PointerLockControls
  private readonly eventWindow: Window | null
  private readonly facing = new Vector3()
  private readonly direction = new Vector3()
  private lastMove: { readonly quaternion: Quaternion } | undefined
  private lastMoveAt = 0

  /**
   * Sets up the pointer lock and puts the camera to its starting pose.
   *
   * @param options The canvas, the camera and the level the camera works with.
   */
  constructor(options: CameraControlsOptions) {
    this.options = options
    this.controls = new PointerLockControls(options.camera, options.canvas)
    this.eventWindow = options.canvas.ownerDocument.defaultView

    options.canvas.addEventListener('click', this.handleCanvasClick)
    this.eventWindow?.addEventListener('mousemove', this.handleWindowMouseMove, { capture: true })
    this.eventWindow?.addEventListener('keydown', this.handleWindowKeyDown, { capture: true })
    this.eventWindow?.addEventListener('pointerlockchange', this.handleWindowPointerlockChange, { capture: true })
    this.controls.addEventListener('change', this.handleCameraChange)
    this.controls.addEventListener('lock', this.handleLock)
    this.controls.addEventListener('unlock', this.handleUnlock)

    this.applyStoredPose()
  }

  /**
   * Tells whether the scene holds the pointer.
   *
   * @returns True while the pointer is locked.
   */
  get isLocked(): boolean {
    return this.controls.isLocked
  }

  /**
   * Takes the pointer, so the mouse looks around.
   */
  lock(): void {
    this.controls.enabled = true
    this.controls.lock()
  }

  /**
   * Gives the pointer back.
   */
  unlock(): void {
    this.controls.unlock()
  }

  /**
   * Moves the camera with the held keys.
   *
   * @param deltaSeconds The time elapsed since the last update, in seconds.
   *
   * @returns True when the camera moved, so the caller can redraw.
   */
  update(deltaSeconds: number): boolean {
    if (!this.controls.isLocked) {
      return false
    }

    const { camera } = this.options

    camera.getWorldDirection(this.facing)
    this.direction.set(0, 0, 0)

    if (isKeyboardActionActive('moveLeft')) {
      this.addSideStep(90)
    }

    if (isKeyboardActionActive('moveRight')) {
      this.addSideStep(-90)
    }

    if (isKeyboardActionActive('moveForward')) {
      this.direction.add(this.facing)
    }

    if (isKeyboardActionActive('moveBackward')) {
      this.direction.add(this.facing.clone().negate())
    }

    if (this.direction.lengthSq() === 0) {
      return false
    }

    let speed = CAMERA_SPEED

    if (isKeyboardActionActive('moveSlower')) {
      speed = CAMERA_SPEED / 2
    }

    this.direction.normalize().multiplyScalar(speed * deltaSeconds)
    camera.position.add(this.direction)
    this.storePose()

    return true
  }

  /**
   * Reads the pose of the camera and hands it to the persisted refs.
   *
   * The refs write the url with a throttle, so this can be called on every frame.
   */
  storePose(): void {
    const pose = readCameraPose(this.options.camera, this.options.scene)

    cameraPosition.value = [pose.position.x, pose.position.y, pose.position.z]
    cameraAngle.value = [pose.angle.pitch, pose.angle.yaw, 0]
    this.options.onPoseChange?.(pose)
  }

  /**
   * Puts the camera to a pose and stores it.
   *
   * @remarks
   * This is the way the camera controls widget moves the camera: the pose is in the game's coordinates, so
   * the caller does not have to know about the three.js conversions or the stored refs.
   * The camera keeps the pose as `applyGameAngle` sets it, and {@link CameraControls.storePose} reports
   * what the camera really holds.
   *
   * @param pose The pose to set, in the game's coordinates.
   */
  applyPose(pose: CameraPose): void {
    setCameraPose(this.options.camera, this.options.scene, pose)
    this.storePose()
  }

  /**
   * Puts the camera to the spawn of the level and stores it.
   *
   * @remarks
   * This is the pose the editor starts with when the url carries neither a position nor a rotation: the
   * player of the DLF, with its own orientation. The game moves the player to `pos_edit` (relative to the
   * scene position) and turns it to `angle_edit` on a level load, then zeroes the pitch, so only the yaw
   * of the level survives (`src/core/Core.cpp`: `player.angle.setPitch(0)`); the spawn view does the
   * same, so a link without a pose and the spawn button can not disagree.
   */
  applySpawnPose(): void {
    this.setSpawnPose()
    this.storePose()
  }

  /**
   * Detaches every listener.
   */
  dispose(): void {
    this.options.canvas.removeEventListener('click', this.handleCanvasClick)
    this.eventWindow?.removeEventListener('mousemove', this.handleWindowMouseMove, { capture: true })
    this.eventWindow?.removeEventListener('keydown', this.handleWindowKeyDown, { capture: true })
    this.eventWindow?.removeEventListener('pointerlockchange', this.handleWindowPointerlockChange, { capture: true })
    this.controls.removeEventListener('change', this.handleCameraChange)
    this.controls.removeEventListener('lock', this.handleLock)
    this.controls.removeEventListener('unlock', this.handleUnlock)
    this.controls.disconnect()
    setPointerLocked(false)
  }

  /**
   * Moves the camera to the player of the level, without storing the pose.
   *
   * @remarks
   * The player position of the DLF is already in the mesh's own space (the mesh is shifted by the scene
   * position, the spawn is not), so it only has to be mirrored: subtracting the scene position would put
   * the camera outside the level.
   */
  private setSpawnPose(): void {
    const { camera, player } = this.options

    camera.position.copy(arxVector3toVector3(player.position))
    applyGameAngle(camera, { pitch: 0, yaw: player.orientation.b })
  }

  /**
   * Puts the camera where the url asked for it, or to the player start of the level.
   */
  private applyStoredPose(): void {
    const { camera, scene } = this.options
    const position = cameraPosition.value
    const angle = cameraAngle.value

    if (position === undefined) {
      this.setSpawnPose()
    } else {
      const [x, y, z] = position

      camera.position.copy(gamePositionToWorld({ x, y, z }, scene))
    }

    if (angle !== undefined) {
      const [pitch, yaw] = angle
      const gameAngle = { pitch, yaw }

      if (isGameAngleInRange(gameAngle)) {
        applyGameAngle(camera, gameAngle)
      } else {
        console.warn(`[camera] ignoring the angle from the url: ${angle.join(',')}`)
      }
    }

    this.storePose()
  }

  /**
   * Adds a side step to the movement: the facing turned by the given degrees around the vertical axis.
   *
   * @param degrees The angle to turn the facing with, in degrees.
   */
  private addSideStep(degrees: number): void {
    const rotation = new Euler(0, MathUtils.degToRad(degrees), 0, 'XYZ')
    const side = this.facing.clone().applyEuler(rotation)
    side.y = 0
    this.direction.add(side)
  }

  /**
   * Follows the camera when the mouse turned it.
   *
   * @remarks
   * `PointerLockControls` moves the camera itself and fires `change` on every mouse move, so the readout
   * and the url follow the look, not just the keys.
   */
  private readonly handleCameraChange = (): void => {
    this.storePose()
  }

  /**
   * Locks the pointer when the canvas is clicked.
   */
  private readonly handleCanvasClick = (): void => {
    if (this.options.canLock?.() === false) {
      return
    }

    this.lock()
  }

  /**
   * Turns the pointer look off before the browser releases the lock on Escape.
   *
   * @remarks
   * The browser delivers the Escape keydown before it removes the pointer lock, and the warp of the freed cursor can
   * arrive before the `pointerlockchange` event: the capture listener turns the mouse look off in time, so the camera
   * stays at the pose the lock ended on. The next lock turns the look on again.
   *
   * @param event The key that was pressed.
   */
  private readonly handleWindowKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Escape' && this.controls.isLocked) {
      this.controls.enabled = false
    }
  }

  /**
   * Rolls back the mouse movement that arrives just before the pointer lock ends.
   *
   * @remarks
   * Firefox does not deliver the Escape keydown while the pointer is locked, and its last warp mousemove can arrive
   * before `pointerlockchange`, while `pointerLockElement` still names the canvas and the controls still think they are
   * locked. The move is remembered before three's handler changes the camera; the capture pointerlockchange listener
   * puts the pose back before the unlock event, so the camera keeps the pose the lock ended on. A move older than this
   * window is an ordinary look and stays. The zero movement of the recentering warp does not replace the snapshot of
   * the movement before it.
   *
   * @param event The mouse event of the active lock.
   */
  private readonly handleWindowMouseMove = (event: MouseEvent): void => {
    if (
      this.controls.isLocked &&
      this.options.canvas.ownerDocument.pointerLockElement === this.options.canvas &&
      (event.movementX !== 0 || event.movementY !== 0)
    ) {
      this.lastMove = { quaternion: this.options.camera.quaternion.clone() }
      this.lastMoveAt = performance.now()
    }

    if (this.controls.isLocked && this.options.canvas.ownerDocument.pointerLockElement !== this.options.canvas) {
      this.controls.enabled = false
    }
  }

  /**
   * Restores the pose before the last mouse move when the lock ends right after it.
   *
   * @remarks
   * The listener runs in the capture phase, before three's own pointerlockchange handler unlocks the controls. The
   * pose is stored again, so the readout and the url keep the position the camera really ends on.
   */
  private readonly handleWindowPointerlockChange = (): void => {
    if (
      this.controls.isLocked &&
      this.options.canvas.ownerDocument.pointerLockElement !== this.options.canvas &&
      this.lastMove !== undefined &&
      performance.now() - this.lastMoveAt <= 500
    ) {
      this.options.camera.quaternion.copy(this.lastMove.quaternion)
      this.storePose()
    }

    this.lastMove = undefined
  }

  /**
   * Tells the keyboard module that the movement is allowed now.
   */
  private readonly handleLock = (): void => {
    this.controls.enabled = true
    setPointerLocked(true)
    this.storePose()
    this.options.onLockChange?.(true)
  }

  /**
   * Tells the keyboard module that the pointer is free again.
   */
  private readonly handleUnlock = (): void => {
    this.lastMove = undefined
    setPointerLocked(false)
    this.storePose()
    this.options.onLockChange?.(false)
  }
}
