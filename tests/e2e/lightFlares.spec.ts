import { expect, test } from '@playwright/test'
import { choosePreset, editorUrlForLevel } from './support/editor.ts'

/**
 * The flares of the lights: the halo of a burning light, on the switch of the particles.
 *
 * @remarks
 * The flare is a sprite of the game (`graph/particles/flare.bmp`) at the light, drawn additively. The test reads the
 * count of the sprites of the view, not a pixel: a headless browser does not draw the sprite of every driver, and the
 * count is the fact that the layer built the flare of the light. The level is the game's level 1, which has fireplaces
 * with the flare (the blank level has none). The camera stands 300 units behind the first flare light of the level,
 * looking at it, so the light is in the view without a list.
 */
test('the flares of the burning lights are drawn with the particles', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1631, height: 850 })
  await page.addInitScript(() => {
    localStorage.setItem('particlesVisible', 'true')
    localStorage.setItem('dynamicLightsVisible', 'true')
  })

  // light 5 of level 1: a burning fire with the flare. The LLF keeps its lights relative to the scene position of the
  // FTS (16250, 3105.079, 5550), so the absolute place is (10424.21, 2915.08, 9607.10); the camera stands 300 units
  // behind it on the z axis, looking at it with the game's yaw of 180
  await page.goto(`${editorUrlForLevel(1)}&position=10424.21,2915.08,9907.10&rotation=0,180,0`)
  // the Lighter preset carries the Lighting Controls, whose Particles switch draws the flares too
  await choosePreset(page, 'Lighter')

  const view = page.locator('[data-widget-kind="3d-view"] [data-flares]')

  await expect(view).toBeVisible()

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-flares'))
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0)

  // the switch of the particles draws the flare too: a light without its halo is as false as the other way around
  await page.locator('#particles').click()

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-flares'))
      },
      { timeout: 10_000 },
    )
    .toBe(0)

  await page.locator('#particles').click()

  await expect
    .poll(
      async () => {
        return Number(await view.getAttribute('data-flares'))
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0)
})
