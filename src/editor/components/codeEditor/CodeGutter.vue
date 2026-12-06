<script setup lang="ts">
import { computed } from 'vue'

/**
 * The numbers of the lines of a source, in a column beside its text.
 *
 * @remarks
 * The `.rooms` editor and the editor of the ASL scripts number their lines the same way: a row for every line, in a
 * column as wide as the longest number. The two hosts place the column differently (the `.rooms` editor measures it from
 * the digits of the draft, the ASL panel lets it grow with its numbers), so the component draws the numbers and the host
 * gives the width and the room the numbers need.
 */
const props = withDefaults(
  defineProps<{
    /**
     * The number of the lines of the source.
     */
    readonly lineCount: number
    /**
     * How far the field is scrolled down, in pixels.
     *
     * @remarks
     * The column is outside the scroll of the field, so the numbers follow the text through this: the host that leaves
     * the scroll out keeps the column where it is.
     */
    readonly scrollTop?: number
    /**
     * The width of the column, as a CSS length.
     */
    readonly width?: string
    /**
     * The least number of digits the column keeps room for.
     *
     * @remarks
     * The ASL panel numbers a script of thousands of lines in a column of its own, and the column keeps the room of four
     * digits from the first line: the numbers do not jump when the count grows past a power of ten.
     */
    readonly minDigits?: number
  }>(),
  {
    scrollTop: undefined,
    width: undefined,
    minDigits: 0,
  },
)

/**
 * The numbers of the lines, from one.
 *
 * @remarks
 * An empty source has no line, and its column stays empty.
 */
const numbers = computed(() => {
  const count = Math.max(0, props.lineCount)

  return Array.from({ length: count }, (_value, index) => {
    return index + 1
  })
})

/**
 * The text of the numbers: one row for every line.
 */
const numbersText = computed(() => {
  return numbers.value.join('\n')
})

/**
 * The style of the column: the host that measures it sets its width.
 */
const gutterStyle = computed(() => {
  if (props.width === undefined) {
    return {}
  }

  return { width: props.width }
})

/**
 * The transform of the numbers, when the field they follow scrolls.
 *
 * @param scrollTop How far the field is scrolled down, in pixels.
 *
 * @returns The transform of the column, or `undefined` when the column stays where it is.
 */
function transformOf(scrollTop: number | undefined): string | undefined {
  if (scrollTop === undefined) {
    return undefined
  }

  return `translateY(-${scrollTop}px)`
}

/**
 * The least width of the numbers, in the digits of the column.
 *
 * @param minDigits The least number of digits the column keeps room for.
 *
 * @returns The width of the column, or `undefined` when the numbers take the width they need.
 */
function minWidthOf(minDigits: number): string | undefined {
  if (minDigits <= 0) {
    return undefined
  }

  return `${minDigits}ch`
}

/**
 * The style of the numbers: the scroll of the field moves them with its rows, and the column keeps the room of its
 * digits.
 */
const numbersStyle = computed(() => {
  return { transform: transformOf(props.scrollTop), minWidth: minWidthOf(props.minDigits) }
})
</script>

<template>
  <div class="gutter" aria-hidden="true" :style="gutterStyle">
    <div class="numbers" :style="numbersStyle">{{ numbersText }}</div>
  </div>
</template>

<style scoped lang="scss">
// the column of the numbers: the host places it and sets its font, so a number stands on the row of its line
.gutter {
  flex: none;
  box-sizing: border-box;
  overflow: hidden;
  text-align: right;
  user-select: none;
}

.numbers {
  white-space: pre;
}
</style>
