import { expect, test } from '@playwright/test';

// 시험 배치와 traps-spec의 원인 영역 규칙에서 독립적으로 적은 기대 사각형.
// World.deathCause나 렌더러의 색상 상수를 기대값으로 가져오지 않는다.
const scenarios = [
  { kind: 'shutterDoor', rect: { x: 576, y: 20, width: 64, height: 480 } },
  { kind: 'drawbridge', rect: { x: 180, y: 280, width: 320, height: 240 } },
  { kind: 'hiddenConveyor', rect: { x: 400, y: 500, width: 200, height: 20 } },
  { kind: 'fakePit', rect: { x: 300, y: 380, width: 120, height: 140 } },
];

for (const scale of [1, 2]) {
  test.describe(`death cause bounds DPR ${scale}`, () => {
    test.use({ deviceScaleFactor: scale });
    for (const { kind, rect } of scenarios) {
      test(`${kind} fills exactly its cause and draws all four edges`, async ({ page }, testInfo) => {
        await page.clock.install({ time: 0 });
        await page.clock.pauseAt(1000);
        await page.goto(`/tests/e2e/fixtures/deathCause.html?kind=${kind}&geometry`);
        await expect(page.locator('output')).toHaveText('0:none');
        const canvas = page.locator('canvas');
        await expect(canvas).toHaveAttribute('width', String(960 * scale));
        await expect(canvas).toHaveAttribute('height', String(540 * scale));
        const baseline = await canvas.evaluate((element) => {
          if (!(element instanceof HTMLCanvasElement)) throw new Error('Expected canvas');
          return element.toDataURL();
        });
        await page.getByRole('button', { name: 'Trigger death', exact: true }).click();
        await expect(page.locator('output')).toHaveText(`1:${kind}`);
        const differences = await canvas.evaluate(async (element, { baseline, rect, scale }) => {
          if (!(element instanceof HTMLCanvasElement)) throw new Error('Expected canvas');
          const actualContext = element.getContext('2d');
          if (!actualContext) throw new Error('No actual context');
          const actual = actualContext.getImageData(0, 0, element.width, element.height).data;
          const image = new Image();
          image.src = baseline;
          await image.decode();
          const expectedCanvas = document.createElement('canvas');
          expectedCanvas.width = element.width;
          expectedCanvas.height = element.height;
          const ctx = expectedCanvas.getContext('2d');
          if (!ctx) throw new Error('No reference context');

          const compare = (shape: typeof rect, missingEdge = false) => {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, element.width, element.height);
            ctx.drawImage(image, 0, 0);
            ctx.scale(scale, scale);
            ctx.fillStyle = 'rgba(185,28,28,0.45)';
            ctx.fillRect(shape.x, shape.y, shape.width, shape.height);
            ctx.strokeStyle = '#fca5a5';
            ctx.lineWidth = 3;
            ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);
            if (missingEdge) {
              // 대조군: 아래 테두리 가운데 8px를 사망 전 화면으로 덮어 일부 누락을 만든다.
              const x = (shape.x + shape.width / 2 - 4) * scale;
              const y = (shape.y + shape.height - 2) * scale;
              ctx.setTransform(1, 0, 0, 1, 0, 0);
              ctx.drawImage(image, x, y, 8 * scale, 4 * scale, x, y, 8 * scale, 4 * scale);
            }
            const expected = ctx.getImageData(0, 0, element.width, element.height).data;
            let differentPixels = 0;
            for (let i = 0; i < actual.length; i += 4) {
              if (actual[i] !== expected[i] || actual[i + 1] !== expected[i + 1] || actual[i + 2] !== expected[i + 2] || actual[i + 3] !== expected[i + 3]) differentPixels++;
            }
            return differentPixels;
          };
          return {
            exact: compare(rect),
            shifted: compare({ ...rect, x: rect.x + 1 }),
            narrower: compare({ ...rect, width: rect.width - 1 }),
            shorter: compare({ ...rect, height: rect.height - 1 }),
            missingEdge: compare(rect, true),
          };
        }, { baseline, rect, scale });
        expect(differences.exact).toBe(0);
        // 잘못된 기대 화면도 일치하는 무의미한 비교가 아닌지 확인한다. 제품 코드 변이와는 구분한다.
        for (const name of ['shifted', 'narrower', 'shorter', 'missingEdge'] as const) {
          expect(differences[name], name).toBeGreaterThan(0);
        }
        const path = testInfo.outputPath('cause-bounds.png');
        await canvas.screenshot({ path });
        await testInfo.attach('cause-bounds', { path, contentType: 'image/png' });
      });
    }
  });
}
