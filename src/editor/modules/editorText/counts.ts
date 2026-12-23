/**
 * Writes a count with a space between the thousands, from five digits on.
 *
 * @remarks
 * The four digits and shorter counts stay together, the way the footer of the editor showed them: a count of 9999 has
 * no space, and 10000 has one. The separator follows the groups of three digits of the number.
 *
 * @param value The count to write.
 *
 * @returns The count with its groups.
 */
export function groupedNumberTextOf(value: number): string {
  const text = value.toString()

  if (value < 10_000) {
    return text
  }

  const groups: string[] = []
  let rest = text

  while (rest.length > 3) {
    groups.unshift(rest.slice(-3))
    rest = rest.slice(0, -3)
  }

  groups.unshift(rest)

  return groups.join(' ')
}
