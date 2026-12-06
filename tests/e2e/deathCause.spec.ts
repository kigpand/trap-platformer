import { expect, test, type Page } from '@playwright/test';

// 제품의 색상 상수를 가져오지 않는다. 테두리뿐 아니라 반투명 채움도 실제 캔버스 픽셀로 검사한다.
const outline = [252, 165, 165, 255];
const scenarios = [
  { kind: 'shutterDoor', x: 576, y: 10 },
  { kind: 'drawbridge', x: 180, y: 290 },
  { kind: 'hiddenConveyor', x: 400, y: 510 },
  { kind: 'fakePit', x: 300, y: 390 },
];
const pixels = (page: Page, point: { x: number; y: number }) => page.locator('canvas').evaluate((canvas, { x, y }) => {
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Expected a canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D context');
  const scale = canvas.width / 960;
  const read = (px: number) => Array.from(ctx.getImageData(px * scale, y * scale, 1, 1).data);
  return { border: read(x), fill: read(x + 6) };
}, point);

for (const scale of [1, 2]) {
  test.describe(`death cause pixels at DPR ${scale}`, () => {
    test.use({ deviceScaleFactor: scale });
    for (const scenario of scenarios) {
      test(`${scenario.kind} stays visible for 119 steps and expires on step 120`, async ({ page }, testInfo) => {
        // 무늬 애니메이션 시간은 고정하고 World의 고정 물리 스텝만 명시적으로 진행한다.
        await page.clock.install({ time: 0 });
        await page.clock.pauseAt(1000);
        await page.goto(`/tests/e2e/fixtures/deathCause.html?kind=${scenario.kind}`);
        await expect(page.locator('output')).toHaveText('0:none');
        await expect(page.locator('canvas')).toHaveAttribute('width', String(960 * scale));
        await expect(page.locator('canvas')).toHaveAttribute('height', String(540 * scale));
        const before = await pixels(page, scenario);
        expect(before.border).not.toEqual(outline);
        await page.getByRole('button', { name: 'Trigger death', exact: true }).click();
        await expect(page.locator('output')).toHaveText(`1:${scenario.kind}`);
        const shown = await pixels(page, scenario);
        expect(shown.border).toEqual(outline);
        // Canvas의 알파 합성 반올림 차이만 1 허용한다. 채움 제거·투명화도 실패해야 한다.
        for (let channel = 0; channel < 3; channel++) {
          const expected = Math.round(before.fill[channel] * 0.55 + [185, 28, 28][channel] * 0.45);
          expect(Math.abs(shown.fill[channel] - expected)).toBeLessThanOrEqual(1);
        }
        const path = testInfo.outputPath('revealed.png');
        await page.locator('canvas').screenshot({ path });
        await testInfo.attach('revealed', { path, contentType: 'image/png' });

        await page.getByRole('button', { name: '119 steps', exact: true }).click();
        expect(await pixels(page, scenario)).toEqual(shown);
        await page.getByRole('button', { name: '1 step', exact: true }).click();
        expect(await pixels(page, scenario)).toEqual(before);
        await expect(page.locator('output')).toHaveText(`1:${scenario.kind}`);
      });
    }
  });
}

test('time offscreen does not consume the two-second reveal', async ({ page }) => {
  const scenario = scenarios[0];
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto(`/tests/e2e/fixtures/deathCause.html?kind=${scenario.kind}`);
  await expect(page.locator('output')).toHaveText('0:none');
  const before = await pixels(page, scenario);
  await page.getByRole('button', { name: 'Trigger death', exact: true }).click();
  expect((await pixels(page, scenario)).border).toEqual(outline);
  await page.getByRole('button', { name: '180 steps offscreen', exact: true }).click();
  await page.getByRole('button', { name: 'Return camera', exact: true }).click();
  expect((await pixels(page, scenario)).border).toEqual(outline);
  await page.getByRole('button', { name: '119 steps', exact: true }).click();
  expect((await pixels(page, scenario)).border).toEqual(outline);
  await page.getByRole('button', { name: '1 step', exact: true }).click();
  expect(await pixels(page, scenario)).toEqual(before);
});

test('manual restart clears the reveal before its expiry', async ({ page }) => {
  const scenario = scenarios[0];
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto(`/tests/e2e/fixtures/deathCause.html?kind=${scenario.kind}`);
  await expect(page.locator('output')).toHaveText('0:none');
  const before = await pixels(page, scenario);
  await page.getByRole('button', { name: 'Trigger death', exact: true }).click();
  expect((await pixels(page, scenario)).border).toEqual(outline);
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  expect(await pixels(page, scenario)).toEqual(before);
  await expect(page.locator('output')).toHaveText('1:none');
});
