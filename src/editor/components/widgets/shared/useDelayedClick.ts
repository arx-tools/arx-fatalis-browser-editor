import { onBeforeUnmount } from 'vue'

/**
 * How long a row click waits before it owns the gesture.
 *
 * @remarks
 * The rows rename on a double click. A click that acts at once would switch the row or pick it before the second click
 * of a rename arrives, so the row's click waits this little for the double click. The second click and the double click
 * cancel the pending click; the timer is the common double-click window of the desktop.
 */
export const ROW_CLICK_DELAY = 300

/**
 * The delayed click of a row that also renames on a double click.
 */
export type DelayedRowClick = {
  /**
   * Schedules the click action, replacing the pending one.
   *
   * @param key The row the click belongs to.
   * @param action What the row click does.
   */
  readonly schedule: (key: string | number, action: () => void) => void
  /**
   * Drops the pending click, so the gesture belongs to a double click or to a drag.
   *
   * @param key The row whose pending click is dropped; every row when omitted.
   */
  readonly cancel: (key?: string | number) => void
}

/**
 * Defers the click of a row, so the opening double click of a rename does not pick or switch it.
 *
 * @returns The schedule and cancel of the pending click.
 */
export function useDelayedRowClick(): DelayedRowClick {
  const timers = new Map<string | number, ReturnType<typeof setTimeout>>()

  function cancel(key?: string | number): void {
    if (key === undefined) {
      for (const timer of timers.values()) {
        clearTimeout(timer)
      }

      timers.clear()

      return
    }

    const timer = timers.get(key)

    if (timer !== undefined) {
      clearTimeout(timer)
      timers.delete(key)
    }
  }

  function schedule(key: string | number, action: () => void): void {
    cancel(key)
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key)
        action()
      }, ROW_CLICK_DELAY),
    )
  }

  onBeforeUnmount(() => {
    cancel()
  })

  return { schedule, cancel }
}
