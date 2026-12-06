import { expect, test, type Page } from '@playwright/test';

const renderAt = async (page: Page, ms: number) => {
  await page.getByLabel('Animation time (ms)').fill(String(ms));
  await page.getByRole('button', { name: 'Render', exact: true }).click();
  await expect(page.locator('output')).toHaveText(`${ms}ms`);
};

// 두 캔버스의 모든 픽셀을 비교한다. 벨트 밖 차이도 따로 세어 테두리·새 표시의 누출을 잡는다.
const difference = (page: Page, left: string, right: string, camera: number) => page.evaluate(({ left, right, camera }) => {
  const a = document.getElementById(left), b = document.getElementById(right);
  if (!(a instanceof HTMLCanvasElement) || !(b instanceof HTMLCanvasElement)) throw new Error('Missing canvases');
  const ac = a.getContext('2d'), bc = b.getContext('2d');
  if (!ac || !bc || a.width !== b.width || a.height !== b.height) throw new Error('Incompatible canvases');
  const first = ac.getImageData(0, 0, a.width, a.height).data;
  const second = bc.getImageData(0, 0, b.width, b.height).data;
  const scale = a.width / 960;
  let inside = 0, outside = 0;
  for (let i = 0; i < first.length; i += 4) {
    if (first[i] === second[i] && first[i + 1] === second[i + 1] && first[i + 2] === second[i + 2] && first[i + 3] === second[i + 3]) continue;
    const x = (i / 4) % a.width, y = Math.floor(i / 4 / a.width);
    if (x >= (300 - camera) * scale && x < (500 - camera) * scale && y >= 500 * scale && y < 520 * scale) inside++;
    else outside++;
  }
  return { inside, outside };
}, { left, right, camera });

for (const scale of [1, 2]) for (const playerX of [65, 400.25]) {
  test.describe(`camouflage DPR ${scale}, player x=${playerX}`, () => {
    test.use({ deviceScaleFactor: scale });
    // fixture의 두 위치: 카메라 0 또는 16.25를 기기 픽셀로 반올림한다.
    const camera = playerX === 65 ? 0 : Math.round(16.25 * scale) / scale;
    test.beforeEach(async ({ page }) => {
      await page.goto(`/tests/e2e/fixtures/camouflage.html?playerX=${playerX}`);
      await expect(page.locator('output')).toHaveText('0ms');
      for (const id of ['plain', 'hidden', 'visible', 'real', 'fake']) {
        await expect(page.locator(`#${id}`)).toHaveAttribute('width', String(960 * scale));
        await expect(page.locator(`#${id}`)).toHaveAttribute('height', String(540 * scale));
      }
    });

    test('hidden belt matches the floor at rest and only its pattern drifts', async ({ page }, testInfo) => {
      expect(await difference(page, 'plain', 'hidden', camera)).toEqual({ inside: 0, outside: 0 });
      // 보이는 벨트는 실제로 달라야 한다. 빈 캔버스끼리 비교해 통과하는 것을 막는다.
      expect((await difference(page, 'plain', 'visible', camera)).inside).toBeGreaterThan(0);
      await renderAt(page, 10_000);
      const moved = await difference(page, 'plain', 'hidden', camera);
      expect(moved.inside).toBeGreaterThan(0);
      expect(moved.outside).toBe(0);

      // 4분 뒤 오프셋 경계를 넘어도 왼쪽 1px 흐름이 이어져야 한다.
      await renderAt(page, 248_210);
      const before = await page.locator('#hidden').evaluate((canvas, { scale, camera }) => {
        if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Expected canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('No context');
        return Array.from(ctx.getImageData((321 - camera) * scale, 500 * scale, 160 * scale, 20 * scale).data);
      }, { scale, camera });
      await renderAt(page, 248_220);
      const mismatch = await page.locator('#hidden').evaluate((canvas, { scale, camera, before }) => {
        if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Expected canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('No context');
        const after = ctx.getImageData((320 - camera) * scale, 500 * scale, 160 * scale, 20 * scale).data;
        return after.reduce((n, value, i) => n + Number(value !== before[i]), 0);
      }, { scale, camera, before });
      expect(mismatch).toBe(0);
      const path = testInfo.outputPath('hidden-belt.png');
      await page.locator('#hidden').screenshot({ path });
      await testInfo.attach('hidden-belt', { path, contentType: 'image/png' });
    });

    test('fake pit matches a real pit including floor and spike boundaries', async ({ page }, testInfo) => {
      for (const ms of [0, 10_000]) {
        await renderAt(page, ms);
        expect(await difference(page, 'real', 'fake', camera)).toEqual({ inside: 0, outside: 0 });
      }
      // 구덩이 자리를 바닥으로 채운 비교 화면은 달라야 한다.
      const filled = await difference(page, 'plain', 'real', camera);
      expect(filled.inside + filled.outside).toBeGreaterThan(0);
      const path = testInfo.outputPath('fake-pit.png');
      await page.locator('#fake').screenshot({ path });
      await testInfo.attach('fake-pit', { path, contentType: 'image/png' });
    });
  });
}
