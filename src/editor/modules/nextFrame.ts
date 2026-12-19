/**
 * Waits for the next animation frame.
 *
 * @returns A promise that resolves on the next frame.
 */
export async function nextFrame(): Promise<void> {
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}
