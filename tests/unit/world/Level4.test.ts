import { describe, expect, it } from 'vitest';
import { World } from '../../../src/game/world/World';
import { LEVEL_4, LEVELS } from '../../../src/game/world/level';
import { autoplayUntil } from './autopilot';
import { playSolution, type Step } from './solution';
import { jumpSlack } from './tolerance';
import { CEILING_MIRROR, CONDITIONAL_FLING_HAZARD, DODGE_INVISIBLE_SPRING, FINALE, FROM_CP1, FROM_CP2, FROM_CP3, FROM_CP4, FROM_CP5, FROM_SPAWN, COURSE, BOULDER_RUNUP, FULL, HEAVY_SPIKES, HIDDEN_BELT, HIDDEN_FALLING_AMBUSH, ICE_REVERSE_SPIKES, mirror, RHYTHM_ARROWS, SHADOW_DROPS } from './level4Solution';
import { dt } from './fixtures';
import { respawnFrom } from './respawn';

// 레벨 4(지옥, 18,600px): 함정 30종을 셋씩 겹친 구간 아홉 개와 마지막 가짜 연속 구간(docs/game-design.md "난이도 곡선").
// 한 함정을 피하는 방법이 다른 함정을 부르도록 묶고, 체크포인트는 두 구간마다 하나 둔다. 해법의 점프마다 6프레임 이상 여유를 둔다.

const respawnAt = (index: number): World => respawnFrom(LEVEL_4, LEVEL_4.checkpoints[index]);
const step = (w: World, horizontal: -1 | 0 | 1, jumpPressed = false) => w.update(dt, { horizontal, jumpPressed, restartPressed: false });
// 해법 일부를 따라간 뒤 horizontal을 누른 채(jump면 그 자리에서 한 번 뛰고) 죽을 때까지 두고, 사망 원인을 돌려준다.
function naive(start: World, steps: Step[], horizontal: -1 | 0 | 1, jump = false): string | null {
  const deaths = start.deaths;
  playSolution(start, steps);
  if (start.deaths === deaths) {
    if (jump) step(start, horizontal, true);
    for (let i = 0; i < 1500 && start.deaths === deaths; i++) step(start, horizontal);
  }
  expect(start.deaths).toBe(deaths + 1);
  return start.snapshot().deathKind;
}

describe('LEVEL_4 (hell)', () => {
  it('is the last level, the longest, and uses every trap kind (1-30)', () => {
    expect(LEVELS[LEVELS.length - 1]).toBe(LEVEL_4);
    expect(LEVEL_4.width).toBe(21600); // 2026-11-27 장애물 코스 3,000px를 끼워 넣음
    expect(LEVEL_4.width).toBeGreaterThan(Math.max(...LEVELS.slice(0, -1).map((l) => l.width)));
    const kinds = [LEVEL_4.hiddenBlocks, LEVEL_4.fallingPlatforms, LEVEL_4.ambushes, LEVEL_4.hazards, LEVEL_4.conditionalTraps,
      LEVEL_4.vanishingGrounds, LEVEL_4.invisibleBlocks, LEVEL_4.dodgingPlatforms, LEVEL_4.fallingCeilings, LEVEL_4.popUpSpikes,
      LEVEL_4.fakeCheckpoints, LEVEL_4.goalHops, LEVEL_4.skyDrops, LEVEL_4.fakeGoals, LEVEL_4.flingZones, LEVEL_4.reverseZones,
      LEVEL_4.springFloors, LEVEL_4.signs, LEVEL_4.boulders, LEVEL_4.fakeWalls, LEVEL_4.baitGems, LEVEL_4.shadows,
      LEVEL_4.landingSpikeZones, LEVEL_4.heavyZones, LEVEL_4.descendingCeilings, LEVEL_4.arrowTraps, LEVEL_4.rhythmPlatforms,
      LEVEL_4.iceFloors, LEVEL_4.mirrorEnemies, LEVEL_4.countingPlatforms];
    expect(kinds).toHaveLength(30);
    expect(kinds.every((list) => list.length > 0)).toBe(true);
    expect(LEVEL_4.goalHops).toHaveLength(3); // 진짜 목표는 세 번 도망간다
  });

  it('keeps one checkpoint per two trap sections, plus one after the obstacle course', () => {
    // 스폰 → 1·2구간, 체크포인트 1 → 3·4, 2 → 5·6, 3 → 7·8, 4 → 9구간·장애물 코스, 5(2026-11-27) → 끝 구간.
    expect(LEVEL_4.checkpoints.map((cp) => cp.respawnX)).toEqual([4600, 8450, 12450, 16200, 19800]);
  });

  it('can be finished from spawn with the solution inputs and no deaths', () => {
    const world = new World(LEVEL_4);
    expect(playSolution(world, FULL)).toBe(FULL.length);
    expect(world.cleared).toBe(true);
    expect(world.deaths).toBe(0);
    expect(world.goal.rect).toEqual(LEVEL_4.goalHops[LEVEL_4.goalHops.length - 1].to);
  });

  it.each([
    ['checkpoint 1 (rhythm platforms and arrows)', 0, [...FROM_CP1, ...FROM_CP2, ...FROM_CP3, ...FROM_CP4, ...FROM_CP5]],
    ['checkpoint 2 (heavy shoes and landing spikes)', 1, [...FROM_CP2, ...FROM_CP3, ...FROM_CP4, ...FROM_CP5]],
    ['checkpoint 3 (hidden block, falling platform, ambush)', 2, [...FROM_CP3, ...FROM_CP4, ...FROM_CP5]],
    ['checkpoint 4 (conditional trap, fling jump, fake safe zone, obstacle course)', 3, [...FROM_CP4, ...FROM_CP5]],
    ['checkpoint 5 (after the obstacle course)', 4, FROM_CP5],
  ] as const)('can be finished from %s with no further deaths', (_, index, steps) => {
    const world = respawnAt(index);
    expect(playSolution(world, steps)).toBe(steps.length);
    expect(world.cleared).toBe(true);
    expect(world.deaths).toBe(1);
  });

  it('leaves at least 6 frames of human slack on every solution jump', () => {
    // docs/game-design.md "사람 손 여유 하한": 점프마다 몇 프레임 일찍·늦게 눌러도 레벨 끝까지 사망 없이 가는지 잰다.
    // 체크포인트마다 그 구간의 점프만 재고(재시작 직후 사망 수 1을 0으로 돌려 놓고 잰다), 바꾼 뒤에는 뒤 구간까지 끝까지 확인한다.
    // 하한 확인에 필요한 만큼만 잰다: 한쪽 5프레임까지, 늦게 쪽만으로 합계 6이 되면 일찍 쪽은 재지 않는다(tolerance.ts의 need —
    // 합계 6 이상인지는 끝까지 잰 것과 같다). 바꾼 점프 뒤로는 그대로 해법 끝까지 확인한다. 예전엔 한쪽 12프레임까지 재 약 7~11초 걸렸다.
    const fresh = (index: number) => () => { const w = respawnAt(index); w.deaths = 0; return w; };
    const segments: [string, () => World, Step[], Step[]][] = [
      ['spawn', () => new World(LEVEL_4), FROM_SPAWN, FULL.slice(FROM_SPAWN.length)],
      ['checkpoint 1', fresh(0), FROM_CP1, [...FROM_CP2, ...FROM_CP3, ...FROM_CP4, ...FROM_CP5]],
      ['checkpoint 2', fresh(1), FROM_CP2, [...FROM_CP3, ...FROM_CP4, ...FROM_CP5]],
      ['checkpoint 3', fresh(2), FROM_CP3, [...FROM_CP4, ...FROM_CP5]],
      ['checkpoint 4', fresh(3), FROM_CP4, FROM_CP5],
      ['checkpoint 5', fresh(4), FROM_CP5, []],
    ];
    for (const [name, make, steps, rest] of segments) {
      const slack = jumpSlack(make, [...steps, ...rest], steps.length, 5, 6);
      expect(slack.length, name).toBe(steps.filter((s) => 'jump' in s || 'hop' in s).length);
      for (const s of slack) expect(s.total, `${name} step ${s.index}: ${s.early} early + ${s.late} late`).toBeGreaterThanOrEqual(6);
    }
  }, 60_000); // 변형마다 레벨 끝까지 다시 돌린다 — 기본 5초 제한은 느린 기기에서 넘었다(Codex 리뷰)

  it('catches the naive play in each stacked section', () => {
    // 1. 그대로 달리면 쏟아지는 적, 멈추면 그림자
    expect(naive(new World(LEVEL_4), [], 1)).toBe('skyDrop');
    expect(naive(new World(LEVEL_4), [{ run: 1500 }], 0)).toBe('shadow');
    // 2. 반전된 채 →를 계속 누르면 얼음 위에서 멈췄다가 거꾸로 미끄러져 구역 밖으로 밀려나고, 풀리면 다시 미끄러져 들어오기를
    //    반복할 뿐 반전을 지나가지 못한다(구역 안에서만 반전 — 2026-11-08 결정)
    const reversed = new World(LEVEL_4);
    playSolution(reversed, [...SHADOW_DROPS, { run: 2815 }, { jump: true }]);
    for (let i = 0; i < 900; i++) step(reversed, 1);
    expect(reversed.deaths).toBe(0);
    expect(reversed.player.x).toBeLessThan(LEVEL_4.reverseZones[0].x + LEVEL_4.reverseZones[0].width);
    // 2-3 사이: 언덕을 내려와 파이프 위에 올라서 머뭇거리면 가라앉는다(#32)
    const sink = new World(LEVEL_4);
    const sp = LEVEL_4.sinkingPipes[0].pipe;
    playSolution(sink, [...SHADOW_DROPS, ...ICE_REVERSE_SPIKES.slice(0, -2), { run: sp.x }]);
    step(sink, 1, true); for (let i = 0; i < 18; i++) step(sink, 1);
    for (let i = 0; i < 120 && !sink.player.grounded; i++) step(sink, 0);
    expect(sink.player.y + sink.player.height).toBe(sp.y);
    expect(naive(sink, [], 0)).toBe('sinkingPipe');
    // 3. 박자보다 늦게 올라타 머뭇거리면 발판이 사라지고, 내려서 그대로 달리면 둘째 화살
    expect(naive(respawnAt(0), [{ run: 4998 }, { waitUntil: (w) => w.lifeTime % 1.8 > 0.15 && w.lifeTime % 1.8 < 0.2 }, { jump: true }], 0)).toBe('rhythmPlatform');
    expect(naive(respawnAt(0), RHYTHM_ARROWS.slice(0, 6), 1)).toBe('arrow');
    // 4. 따라 뛰는 적을 가까이서 넘으려 하면 같이 뛰고, 통로에서 기다리면 천장, 통로를 나와 그대로 달리면 떨어지는 천장
    const toCorridor = [...RHYTHM_ARROWS, ...CEILING_MIRROR.slice(0, 6)]; // 빈 평지의 통나무·언덕 넘기(4) + 통로 앞까지 달리고 적을 기다림(2)
    expect(naive(respawnAt(0), [...toCorridor, { runUntil: (w) => mirror(w).enemy.x - (w.player.x + w.player.width) <= 20 }], 1, true)).toBe('mirrorEnemy');
    expect(naive(respawnAt(0), [...toCorridor, { run: 6700 }], 0)).toBe('descendingCeiling');
    expect(naive(respawnAt(0), [...RHYTHM_ARROWS, ...CEILING_MIRROR.slice(0, 9)], 1)).toBe('fallingCeiling');
    // 4-5 사이: 3단 언덕의 두 번째 단에 올라 그대로 →를 누르고 있으면 꼭대기에서 굴러 내려오는 돌(#33)
    expect(naive(respawnAt(0), [...RHYTHM_ARROWS, ...CEILING_MIRROR.slice(0, 17)], 1)).toBe('rollingStone');
    // 5. 표지판 말대로 구덩이 가장자리(구역 안)에서 뛰면 착지 지점에 가시
    // 4-5 사이: 구덩이를 뛰어 건너 숨은 컨베이어 바닥(#36)에 내린 뒤 그대로 →를 누르면 벨트에 밀려 구덩이로
    expect(naive(respawnAt(1), HIDDEN_BELT.slice(0, 2), 1)).toBe('hiddenConveyor');
    expect(naive(respawnAt(1), [...HIDDEN_BELT, { run: 9195 }], 1, true)).toBe('landingSpikes');
    // 6. 가짜 벽 앞에서 멈추면 돌덩이, 장애물마다 바로 앞에서 뛰면 세 번째 착지에 발판이 무너진다
    expect(naive(respawnAt(1), [...HIDDEN_BELT, ...HEAVY_SPIKES, ...BOULDER_RUNUP, { run: 11000 }], 0)).toBe('boulder');
    expect(naive(respawnAt(1), [...HIDDEN_BELT, ...HEAVY_SPIKES, ...BOULDER_RUNUP, { run: 11620 }, { jump: true }, { run: 11790 }, { jump: true }, { run: 11850 }], 1, true)).toBe('countingPlatform');
    // 7. 틈을 걸어서 지나면 숨겨진 블록, 낙하 발판에서 머뭇거리면 발판째, 착지해 그대로 달리면 기습 적
    // 6-7 사이: 체크포인트 3 뒤 구덩이를 보이는 대로 뛰어 넘으면 가짜 구덩이(#37) 위 숨은 가시
    expect(naive(respawnAt(2), [{ run: 12596 }, { jump: true }], 1)).toBe('fakePit');
    expect(naive(respawnAt(2), [], 1)).toBe('hiddenBlock');
    expect(naive(respawnAt(2), HIDDEN_FALLING_AMBUSH.slice(0, 4), 0)).toBe('fallingPlatform');
    expect(naive(respawnAt(2), HIDDEN_FALLING_AMBUSH.slice(0, 5), 1)).toBe('ambush');
    // 7-8 사이: 기습 적을 넘어 그대로 파이프로 달려가면 파이프에서 나온 적(#31)
    expect(naive(respawnAt(2), HIDDEN_FALLING_AMBUSH.slice(0, 9), 1)).toBe('pipeEnemy');
    // 8. 가장자리에서 뛰면 투명 블록에 머리를 찧고, 더 일찍 뛰면 발판이 비켜선다
    const toDodge = HIDDEN_FALLING_AMBUSH;
    expect(naive(respawnAt(2), [...toDodge, { run: 14700 }], 1, true)).toBe('invisibleBlock');
    expect(naive(respawnAt(2), [...toDodge, { run: 14600 }], 1, true)).toBe('dodgingPlatform');
    // 9. 가장자리 앞에서 머뭇거리면 조건부 함정, 가장자리에서 뛰면 뒤쪽 구덩이로 날아가고, 건너서 그대로 달리면 가짜 안전지대
    expect(naive(respawnAt(3), [{ run: 16400 }], 0)).toBe('conditional');
    expect(naive(respawnAt(3), [{ run: 16445 }], 1, true)).toBe('flingJump');
    expect(naive(respawnAt(3), CONDITIONAL_FLING_HAZARD.slice(0, 2), 1)).toBe('hazard');
    // 끝: 가짜 체크포인트에 닿으면 터지고, 가짜 클리어에서 다음 레벨을 누르면 떨어지고, 달아난 목표를 쫓다 구덩이에 빠진다
    // (2026-11-27부터 9구간과 끝 사이에 장애물 코스가 있어, 끝 구간은 코스 뒤 체크포인트 5에서 확인한다)
    expect(naive(respawnAt(4), [], 1)).toBe('fakeCheckpoint');
    const fake = respawnAt(4);
    playSolution(fake, [...FINALE.slice(0, 2), { run: LEVEL_4.fakeGoals[0].flag.x + 10 }]);
    expect(fake.snapshot().cleared).toBe(true);
    expect(fake.collapseFakeFloor()).toBe(true);
    expect(naive(fake, [], 0)).toBe('fakeClear');
    expect(naive(respawnAt(4), FINALE.slice(0, 2), 1)).toBe('fleeingGoal');
  });

  // 장애물 코스(2026-11-27): 9구간의 트롤 함정은 해법으로 지나고, 그 뒤 코스는 보이는 것을 피하는 자동 플레이로 통과할 수 있어야 공정하다.
  it('lets a player who dodges what they see get through the obstacle course after section 9', () => {
    const world = respawnAt(3);
    playSolution(world, CONDITIONAL_FLING_HAZARD);
    autoplayUntil(world, () => world.activeCheckpoint?.x === LEVEL_4.checkpoints[4].respawnX, 2400);
    expect(world.deaths).toBe(1);
    expect(world.activeCheckpoint?.x).toBe(19800);
  });

  it('needs both stepping stones over the 400px pit of the obstacle course', () => {
    const stones = LEVEL_4.solids.filter((s) => s.y === 450 && s.x > 17500 && s.x < 17900);
    expect(stones).toHaveLength(2);
    const from = COURSE.findIndex((st) => 'run' in st && st.run === 17495);
    for (const missing of stones) {
      const world = new World({ ...LEVEL_4, solids: LEVEL_4.solids.filter((s) => s !== missing) });
      world.player.x = 17495 - world.player.width; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
      playSolution(world, COURSE.slice(from));
      expect(world.deaths, `without the stone at ${missing.x}`).toBe(1);
    }
  });

  it('bounces back off the spring when jumping late from the dodged platform', () => {
    const world = respawnAt(2);
    playSolution(world, [...HIDDEN_FALLING_AMBUSH, ...DODGE_INVISIBLE_SPRING.slice(0, 2), { run: 14860 }, { jump: true }]);
    expect(world.springFloors[0].bounced).toBe(true);
    expect(world.snapshot().deaths).toBe(1);
  });
});
