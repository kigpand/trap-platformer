import type { Page } from '@playwright/test';
import type { InputState } from '../../../src/game/world/World';

// Playwright의 16ms RAF와 GameLoop의 1/60초 누적 스텝을 맞춘다. 호출 사이에도 위상을 유지하므로
// 사망 확인·다음 레벨 버튼 클릭 뒤 같은 재생기로 이어갈 수 있다. 호출 밖에서는 시계를 돌리지 않는다.
export function createReplay(page: Page, firstFrame = 1008): (inputs: readonly InputState[]) => Promise<void> {
  let previous: number | undefined;
  let accumulator = 0;
  let now = firstFrame;
  return async (inputs) => {
    let held: -1 | 0 | 1 = 0;
    let elapsed = 0;
    const flush = async () => {
      if (elapsed > 0) await page.clock.runFor(elapsed);
      elapsed = 0;
    };
    let next = 0;
    while (next < inputs.length) {
      if (previous === undefined) previous = now;
      accumulator += (now - previous) / 1000;
      previous = now;
      if (accumulator >= 1 / 60) {
        accumulator -= 1 / 60;
        const input = inputs[next++];
        // 입력이 바뀌기 직전까지 한 번에 시계를 돌린다. runFor는 그 안의 RAF를 모두 실행한다.
        if (input.horizontal !== held || input.jumpPressed || input.restartPressed) {
          await flush();
          if (input.horizontal !== held) {
            if (held !== 0) await page.keyboard.up(held === 1 ? 'ArrowRight' : 'ArrowLeft');
            held = input.horizontal;
            if (held !== 0) await page.keyboard.down(held === 1 ? 'ArrowRight' : 'ArrowLeft');
          }
          if (input.jumpPressed) await page.keyboard.press('Space');
          if (input.restartPressed) await page.keyboard.press('KeyR');
        }
      }
      elapsed += 16;
      now += 16;
    }
    await flush();
    if (held !== 0) await page.keyboard.up(held === 1 ? 'ArrowRight' : 'ArrowLeft');
  };
}
