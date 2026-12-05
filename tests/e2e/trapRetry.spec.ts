import { expect, test } from '@playwright/test';
import { World, type InputState } from '../../src/game/world/World';
import { LEVELS } from '../../src/game/world/level';
import { recordInputs, type Step } from '../unit/world/solution';
import { FULL as LEVEL_1_SOLUTION } from '../unit/world/level1Solution';
import * as l2 from '../unit/world/level2Solution';
import * as l3 from '../unit/world/level3Solution';
import * as l4 from '../unit/world/level4Solution';
import { createReplay } from './helpers/replay';

// 실제 레벨 1부터 키보드로 진행한다. Node World는 입력을 만들 뿐, 브라우저 상태·좌표는 주입하지 않는다.
// 실패 뒤에도 같은 World를 이어 써 체크포인트·함정 초기화·누적 시간과 브라우저를 맞춘다.
test('new traps explain a death, respawn at a checkpoint, and allow a corrected retry', async ({ page }, testInfo) => {
  test.setTimeout(300_000); // 네 레벨과 네 번의 체크포인트 재시도를 한 경로로 재생
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const replay = createReplay(page);
  const hud = (label: string) => page.locator('.hud .hud-stat', { hasText: new RegExp(`^${label}\\s`) });
  await expect(hud('LEVEL')).toHaveText('LEVEL 1 / 4');
  await page.keyboard.press('KeyB'); // 부활 위치를 공개 디버그 HUD로 읽는다

  const follow = async (world: World, steps: readonly Step[]) => {
    await replay(recordInputs(world, steps));
    await expect(hud('FALLS')).toHaveText(`FALLS ${world.deaths}`);
    await expect(hud('POSITION')).toHaveText(`POSITION ${Math.round(world.player.x)}, ${Math.round(world.player.y)}`);
  };
  const die = async (world: World, kind: string, message: string, checkpointIndex: number) => {
    const deaths = world.deaths;
    const inputs: InputState[] = [];
    for (let i = 0; i < 600 && world.deaths === deaths; i++) {
      const input: InputState = { horizontal: 1, jumpPressed: false, restartPressed: false };
      inputs.push(input); world.update(1 / 60, input);
    }
    expect(world.deaths).toBe(deaths + 1);
    expect(world.snapshot().deathKind).toBe(kind);
    const cp = world.level.checkpoints[checkpointIndex];
    expect(world.player.x).toBe(cp.respawnX);
    expect(world.player.y).toBe(cp.respawnY);
    await replay(inputs);
    await expect(hud('FALLS')).toHaveText(`FALLS ${deaths + 1}`);
    await expect(hud('POSITION')).toHaveText(`POSITION ${cp.respawnX}, ${cp.respawnY}`);
    await expect(page.getByRole('status')).toContainText(message);
    // 부활 직후 원인 표시를 직접 확인할 수 있게 캔버스 캡처를 테스트 결과에 남긴다(디버그 켜짐).
    const path = testInfo.outputPath(`${kind}-respawn.png`);
    await page.locator('canvas').screenshot({ path });
    await testInfo.attach(`${kind}-respawn`, { path, contentType: 'image/png' });
  };
  const advance = async (world: World, level: number) => {
    expect(world.cleared).toBe(true);
    await expect(page.getByRole('dialog', { name: '레벨 클리어' })).toBeVisible();
    await expect(hud('LEVEL')).toHaveText(`LEVEL ${level} / 4`);
    await page.getByRole('button', { name: '다음 레벨 (N)' }).click();
    // Space가 방금 클릭한 버튼을 활성화하지 않게 실제 플레이 영역으로 포커스를 돌린다.
    await page.locator('canvas').click();
  };

  const first = new World(LEVELS[0]);
  await follow(first, LEVEL_1_SOLUTION);
  await advance(first, 1);

  const second = new World(LEVELS[1]);
  await follow(second, l2.FULL.slice(0, l2.FULL.indexOf(l2.SHUTTER[0])));
  await die(second, 'shutterDoor', '문 닫습니다~', 10);
  await follow(second, l2.FULL.slice(l2.FULL.indexOf(l2.COUNTING[0])));
  await advance(second, 2);

  const third = new World(LEVELS[2]);
  await follow(third, l3.FULL.slice(0, l3.FULL.indexOf(l3.CEILING_FAKE_SPRING[0])));
  await die(third, 'drawbridge', '다리 공사 중~', 13);
  await follow(third, [...l3.CEILING_FAKE_SPRING, ...l3.COURSE, ...l3.FINALE]);
  await advance(third, 3);

  const fourth = new World(LEVELS[3]);
  await follow(fourth, [...l4.FROM_SPAWN, ...l4.FROM_CP1, ...l4.HIDDEN_BELT.slice(0, 2)]);
  await die(fourth, 'hiddenConveyor', '바닥도 움직여~', 1);
  await follow(fourth, [...l4.FROM_CP2, { run: 12596 }]);
  // jump 명령은 착지까지 진행하므로 가짜 구덩이에서 죽으면 recordInputs가 중단한다. 첫 점프 스텝만 따로 보낸다.
  const jump: InputState = { horizontal: 1, jumpPressed: true, restartPressed: false };
  fourth.update(1 / 60, jump);
  await replay([jump]);
  await die(fourth, 'fakePit', '걸어가면 되는데~', 2);
  await follow(fourth, [...l4.FROM_CP3, ...l4.FROM_CP4, ...l4.FROM_CP5]);
  expect(fourth.cleared).toBe(true);
  await expect(page.getByRole('dialog')).toContainText('모든 레벨 클리어!');
  expect(errors).toEqual([]);
});
