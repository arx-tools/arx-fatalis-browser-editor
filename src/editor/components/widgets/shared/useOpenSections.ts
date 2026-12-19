import { reactive } from 'vue'

/**
 * The open sections of a list, and the toggle of them.
 */
export type OpenSections<T> = {
  /**
   * Tells whether the rows of a section are shown.
   *
   * @param section The section to read.
   *
   * @returns True while the section is open.
   */
  readonly isOpenOf: (section: T) => boolean
  /**
   * Opens the rows of a section.
   *
   * @param section The section to open.
   */
  readonly openOf: (section: T) => void
  /**
   * Opens or closes the rows of a section.
   *
   * @param section The section to flip.
   */
  readonly toggleOf: (section: T) => void
}

/**
 * The sections a list folds, and the toggle of them.
 *
 * @remarks
 * The entity list and the light inspector both draw their rows under section headers. The list owns the sections, the
 * rows and the filters; this holds the open set, so a header toggles the same way in both.
 *
 * @param initiallyOpen The sections that start open.
 *
 * @returns The read, open and toggle of a section.
 */
export function useOpenSections<T>(initiallyOpen: readonly T[] = []): OpenSections<T> {
  const openSections = reactive(new Set<T>(initiallyOpen)) as Set<T>

  return {
    isOpenOf: (section: T): boolean => {
      return openSections.has(section)
    },
    openOf: (section: T): void => {
      openSections.add(section)
    },
    toggleOf: (section: T): void => {
      if (openSections.has(section)) {
        openSections.delete(section)

        return
      }

      openSections.add(section)
    },
  }
}
