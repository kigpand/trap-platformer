import { describe, expect, it } from 'vitest';
import { hillColumns, LEVELS, staticSolids } from '../../../src/game/world/level';
import { BOULDER_SIZE, STONE_SIZE, simulateJump, vanishingTile, vanishingTileCount, World } from '../../../src/game/world/World';
import { MAX_SUBSTEP } from '../../../src/game/physics/Collision';
import { createPlayer, JUMP_SPEED, PLAYER_WIDTH, SPEED } from '../../../src/game/entities/Player';
import type { Level } from '../../../src/game/world/level';
import { testLevel } from './fixtures';
import { overlaps, type Rect } from '../../../src/game/physics/AABB';
import { cameraX, VIEW_WIDTH } from '../../../src/game/world/viewport';

// 가짜 구덩이(#37)를 넘는 점프 중 가시에 닿지 않고 곧장 건너편에 내린 출발 위치들. 그 레벨의 실제 World에서 플레이어를 구덩이 앞 바닥에
// 세우고, 오른쪽(왼쪽 바닥에서)·왼쪽(오른쪽 바닥에서)으로 달려 출발 위치를 1px씩 바꿔 뛰어 본다.
function fakePitEscapes(level: Level, pit: Level['fakePits'][number]): string[] {
  const escapes: string[] = [];
  const { floor } = pit;
  for (const dir of [1, -1] as const) {
    for (let d = 2; d <= 200; d += 1) {
      const world = new World(level);
      const startX = dir === 1 ? floor.x - d - PLAYER_WIDTH : floor.x + floor.width + d;
      world.player.x = startX - dir * 60; world.player.y = floor.y - 32; world.player.vy = 0; world.player.grounded = true;
      const move = { horizontal: dir, jumpPressed: false, restartPressed: false };
      for (let k = 0; k < 120 && (dir === 1 ? world.player.x < startX : world.player.x > startX); k++) world.update(1 / 60, move);
      world.update(1 / 60, { ...move, jumpPressed: true });
      // 첫 착지까지 본다 — 구덩이 초입의 보이지 않는 바닥에 내려 걸어가는 것은 바닥을 찾은 것이지 가시를 넘은 것이 아니다.
      for (let k = 0; k < 120 && world.deaths === 0 && !world.player.grounded; k++) world.update(1 / 60, move);
      const p = world.player;
      if (world.deaths === 0 && p.grounded && (dir === 1 ? p.x >= floor.x + floor.width : p.x + p.width <= floor.x)) escapes.push(`${dir === 1 ? '→' : '←'} ${d}px before`);
    }
  }
  return escapes;
}

// 모든 레벨 데이터에 대한 배치 규칙(docs/physics-spec.md "레벨 배치 제약").
describe('level placement rules (every level)', () => {
  it('keeps every solid thicker than the collision substep (ADR-0002 invariant)', () => {
    // 이동은 MAX_SUBSTEP 이하로 나뉘어 매번 겹침을 확인한다. 솔리드의 너비·높이가 그보다 크면 한 서브스텝에 건너뛸 수 없다.
    // 충돌 테스트는 플레이어가 솔리드보다 커서 이 불변식이 깨져도 통과하므로(ADR-0002 재검토 기록), 레벨 데이터로 직접 확인한다.
    for (const level of LEVELS) {
      const solids: Rect[] = [
        ...staticSolids(level), ...level.hazards, ...level.fallingPlatforms, ...level.hiddenBlocks, ...level.invisibleBlocks,
        ...level.vanishingGrounds.flatMap((v) => Array.from({ length: vanishingTileCount(v) }, (_, i) => vanishingTile(v, i))),
        ...level.fallingCeilings.map((c) => c.block), ...level.dodgingPlatforms.map((d) => d.platform),
        ...level.fakeGoals.flatMap((g) => g.floor), ...level.descendingCeilings.map((c) => c.block),
        ...level.rhythmPlatforms.map((r) => r.rect), ...level.countingPlatforms.map((c) => c.rect),
        ...level.sinkingPipes.flatMap((sp) => [sp.pipe, { ...sp.pipe, y: sp.pipe.y + sp.pipe.height, height: level.height - sp.pipe.y - sp.pipe.height }]),
      ];
      expect(solids.length).toBeGreaterThan(10);
      const thin = solids.filter((r) => Math.min(r.width, r.height) <= MAX_SUBSTEP);
      expect(thin, `level ${LEVELS.indexOf(level) + 1}`).toEqual([]);
    }
  });

  it('lists checkpoints in course order with distinct respawn points (checkpoint splits count segments in this order)', () => {
    // 구간 기록(core/splitStore.ts)은 체크포인트 배열 순서를 코스 순서로 보고, 저장된 체크포인트를 부활 위치로 찾는다.
    for (const [i, level] of LEVELS.entries()) {
      const xs = level.checkpoints.map((cp) => cp.zone.x);
      expect(xs, `level ${i + 1}`).toEqual([...xs].sort((a, b) => a - b));
      expect(new Set(level.checkpoints.map((cp) => `${cp.respawnX},${cp.respawnY}`)).size, `level ${i + 1}`).toBe(level.checkpoints.length);
    }
  });

  it('catches every jump over each fake pit on its spikes, from either side (traps-spec #37)', () => {
    // Codex 리뷰: 가시의 경계만 보는 검사는 얇은 가시·낮은 점프로 가시 아래를 빠져나가는 배치를 통과시켰다 — 실제 궤적으로 확인한다.
    for (const [i, level] of LEVELS.entries()) for (const pit of level.fakePits) expect(fakePitEscapes(level, pit), `level ${i + 1} fake pit at ${pit.floor.x}`).toEqual([]);
    const thin = testLevel({ solids: [{ x: 0, y: 500, width: 300, height: 120 }, { x: 340, y: 500, width: 1660, height: 120 }], fakePits: [{ floor: { x: 300, y: 500, width: 40, height: 120 }, spikes: { x: 300, y: 452, width: 40, height: 8 } }] });
    expect(fakePitEscapes(thin, thin.fakePits[0]).length).toBeGreaterThan(0); // 1차 반례: 얇은 가시 위로 넘어감
  });

  it('keeps jump-changing zones away from fake pits (traps-spec #37)', () => {
    for (const [i, level] of LEVELS.entries()) {
      for (const pit of level.fakePits) {
        const near = { x: pit.floor.x - 300, y: 0, width: pit.floor.width + 600, height: level.height };
        const zones = [...level.heavyZones.map((h) => h.zone), ...level.trampolines.map((t) => t.tile), ...level.windZones.map((w) => w.zone)];
        expect(zones.filter((z) => overlaps(near, z)), `level ${i + 1} fake pit at ${pit.floor.x}`).toEqual([]);
      }
    }
  });

  it('places fake pit spikes above a walking head, low enough to catch a jump over the pit (traps-spec #37)', () => {
    // Codex 리뷰: 명세의 높이(바닥 위 80~120px)가 실제 데이터(40~120px)와 달랐다 — 데이터로 확인한다.
    for (const [i, level] of LEVELS.entries()) {
      for (const pit of level.fakePits) {
        const bottom = pit.spikes.y + pit.spikes.height;
        expect(bottom, `level ${i + 1} fake pit at ${pit.floor.x}`).toBeLessThan(pit.floor.y - 32); // 걸어가는 머리보다 위
        expect(pit.floor.y - bottom, `level ${i + 1} fake pit at ${pit.floor.x}`).toBeLessThanOrEqual(40); // 바닥 위 40px 이하부터
        expect(pit.spikes.x).toBeLessThanOrEqual(pit.floor.x);
        expect(pit.spikes.x + pit.spikes.width).toBeGreaterThanOrEqual(pit.floor.x + pit.floor.width); // 구덩이 위 전체
      }
    }
    expect(LEVELS.some((l) => l.fakePits.length > 0)).toBe(true);
  });

  it('shows each fake safe zone on screen right after respawning at the checkpoint before it', () => {
    // 코덱스 리뷰: 레벨 3 체크포인트 3(3200)에서 재시작하면 가짜 안전지대(3920)가 화면 밖이라, 사망 원인 표시를
    // 재시작 화면에서 바로 볼 수 없었다. 이 규칙은 가짜 안전지대 앞에 건너뛸 수 없는 체크포인트를 두는 이유다.
    for (const [i, level] of LEVELS.entries()) {
      for (const hazard of level.hazards) {
        const before = level.checkpoints.filter((cp) => cp.zone.x + cp.zone.width <= hazard.x);
        expect(before.length, `level ${i + 1} hazard at ${hazard.x} has no checkpoint before it`).toBeGreaterThan(0);
        const cp = before.reduce((a, b) => (b.zone.x > a.zone.x ? b : a));
        const left = cameraX(cp.respawnX, VIEW_WIDTH, level.width);
        expect(hazard.x + hazard.width, `level ${i + 1} hazard at ${hazard.x} vs checkpoint at ${cp.respawnX}`).toBeLessThanOrEqual(left + VIEW_WIDTH);
      }
    }
  });

  it('keeps every fake sign to 12 characters or fewer', () => {
    // docs/traps-spec.md #18 배치 제약: 문구는 12자 이하(판자 너비에 맞춤).
    for (const [i, level] of LEVELS.entries()) {
      for (const sign of level.signs) expect([...sign.text].length, `level ${i + 1} sign "${sign.text}"`).toBeLessThanOrEqual(12);
    }
  });

  it('spawns every rolling boulder at least 160px behind its trigger', () => {
    // docs/traps-spec.md #19 배치 제약: 시작 x + 60 ≤ 트리거 x − 160 — 트리거 근처에서 생기면 피할 수 없이 깔린다.
    for (const [i, level] of LEVELS.entries()) {
      for (const b of level.boulders) {
        expect(b.startX + BOULDER_SIZE, `level ${i + 1} boulder triggered at ${b.trigger.x}`).toBeLessThanOrEqual(b.trigger.x - 160);
      }
    }
  });

  it('makes every fake wall taller than the highest jump', () => {
    // docs/traps-spec.md #20 배치 제약: 최대 점프 높이(81.375px, docs/physics-spec.md)보다 높아 넘을 수 없어 보여야 한다.
    for (const [i, level] of LEVELS.entries()) {
      for (const w of level.fakeWalls) expect(w.height, `level ${i + 1} fake wall at ${w.x}`).toBeGreaterThan(81.375);
    }
  });

  it('keeps every pipe and hill standing on ground and climbable with one jump per step', () => {
    for (const [i, level] of LEVELS.entries()) expect(terrainFeatureViolations(level), `level ${i + 1}`).toEqual([]);
  });

  it('lays every trampoline, conveyor belt and mud floor on top of terrain', () => {
    for (const [i, level] of LEVELS.entries()) expect(overlayViolations(level), `level ${i + 1}`).toEqual([]);
  });

  it('keeps one-way platforms clear of solids and within a jump of the surface below', () => {
    for (const [i, level] of LEVELS.entries()) expect(platformViolations(level), `level ${i + 1}`).toEqual([]);
  });

  it('places pipe enemies, sinking pipes and rolling stones by their spec constraints (#31-#33)', () => {
    for (const [i, level] of LEVELS.entries()) expect(pipeHillTrapViolations(level), `level ${i + 1}`).toEqual([]);
  });

  it('keeps changing solids off every predicted landing-spike trajectory', () => {
    for (const [i, level] of LEVELS.entries()) {
      expect(landingPredictionViolations(level), `level ${i + 1}`).toEqual([]);
    }
  });
});

// 지형지물 배치 제약(docs/physics-spec.md "레벨 배치 제약"): 파이프·언덕은 받치는 바닥(level.solids) 위에 서고, 파이프 높이와
// 언덕 한 단의 높이는 최대 점프 높이(81.375px)보다 낮으며, 언덕의 단·꼭대기는 플레이어가 설 수 있을 만큼 넓다.
const MAX_JUMP_HEIGHT = 81.375;
function terrainFeatureViolations(level: Level): string[] {
  const out: string[] = [];
  const standsOnGround = (x: number, width: number, bottom: number): boolean =>
    level.solids.some((s) => s.y === bottom && s.x <= x && s.x + s.width >= x + width);
  for (const p of level.pipes) {
    if (!standsOnGround(p.x, p.width, p.y + p.height)) out.push(`pipe at ${p.x} does not stand on ground`);
    if (p.height >= MAX_JUMP_HEIGHT) out.push(`pipe at ${p.x} is too tall to jump onto`);
  }
  for (const h of level.hills) {
    const width = h.topWidth + 2 * (h.steps - 1) * h.stepWidth;
    if (!standsOnGround(h.x, width, h.y)) out.push(`hill at ${h.x} does not stand on ground`);
    if (h.stepHeight >= MAX_JUMP_HEIGHT) out.push(`hill at ${h.x} has steps too tall to jump`);
    if (Math.min(h.stepWidth, h.topWidth) < PLAYER_WIDTH) out.push(`hill at ${h.x} has steps too narrow to stand on`);
  }
  return out;
}

// 움직임을 바꾸는 지형지물(트램펄린·컨베이어·진흙)은 얼음처럼 지형 윗면에 겹쳐 둔다 — 윗면이 아니면 isStandingOn으로 밟을 수 없어
// 보이기만 하고 동작하지 않는다.
function overlayViolations(level: Level): string[] {
  const terrain = staticSolids(level);
  const onTop = (r: Rect) => terrain.some((s) => s.y === r.y && s.x <= r.x && s.x + s.width >= r.x + r.width);
  return [
    ...level.trampolines.filter((t) => !onTop(t.tile)).map((t) => `trampoline at ${t.tile.x}`),
    ...level.conveyors.filter((c) => !onTop(c.rect)).map((c) => `conveyor at ${c.rect.x}`),
    ...level.mudFloors.filter((m) => !onTop(m)).map((m) => `mud at ${m.x}`),
  ];
}

describe('movement terrain placement rule', () => {
  it('rejects overlays that do not lie on a terrain top', () => {
    const ground = { x: 0, y: 500, width: 1000, height: 120 };
    expect(overlayViolations(testLevel({
      solids: [ground],
      trampolines: [{ tile: { x: 100, y: 500, width: 40, height: 20 }, speed: 720 }, { tile: { x: 200, y: 480, width: 40, height: 20 }, speed: 720 }],
      conveyors: [{ rect: { x: 980, y: 500, width: 100, height: 20 }, speed: 90 }],
      mudFloors: [{ x: 300, y: 500, width: 100, height: 20 }],
    }))).toEqual(['trampoline at 200', 'conveyor at 980']);
  });
});

// 한쪽 통과 발판(docs/physics-spec.md): 솔리드와 겹치지 않고, 바로 아래 지형·다른 발판에서 점프로 닿는 높이에 있어야 한다.
function platformViolations(level: Level): string[] {
  const terrain = staticSolids(level);
  const out: string[] = [];
  for (const p of level.oneWayPlatforms) {
    if (terrain.some((s) => overlaps(s, p))) out.push(`platform at ${p.x} overlaps a solid`);
    const below = [...terrain, ...level.oneWayPlatforms].filter((s) => s !== p && s.x < p.x + p.width && s.x + s.width > p.x && s.y > p.y);
    if (!below.some((s) => s.y - p.y < MAX_JUMP_HEIGHT)) out.push(`platform at ${p.x} is out of jump reach`);
  }
  return out;
}

describe('one-way platform placement rule', () => {
  it('rejects a platform inside a solid or too high to reach', () => {
    const ground = { x: 0, y: 500, width: 1000, height: 120 };
    expect(platformViolations(testLevel({ solids: [ground], oneWayPlatforms: [
      { x: 100, y: 430, width: 100, height: 12 }, { x: 300, y: 495, width: 100, height: 12 }, { x: 500, y: 400, width: 100, height: 12 },
      { x: 700, y: 430, width: 100, height: 12 }, { x: 720, y: 360, width: 100, height: 12 },
    ] }))).toEqual(['platform at 300 overlaps a solid', 'platform at 500 is out of jump reach']);
  });
});

// docs/traps-spec.md 31~33번 배치 제약.
function pipeHillTrapViolations(level: Level): string[] {
  const out: string[] = [];
  const groundAt = (y: number, x0: number, x1: number): boolean => level.solids.some((s) => s.y === y && s.x <= x0 && s.x + s.width >= x1);
  for (const pe of level.pipeEnemies) {
    const { pipe } = pe;
    const base = pipe.y + pipe.height;
    if (!level.pipes.some((p) => p.x === pipe.x && p.y === pipe.y && p.width === pipe.width && p.height === pipe.height)) out.push(`pipe enemy at ${pipe.x} has no matching pipe`);
    if (pe.maxX > pipe.x || pe.minX >= pe.maxX) out.push(`pipe enemy at ${pipe.x} does not patrol left of its pipe`);
    if (!groundAt(base, pe.minX, pipe.x)) out.push(`pipe enemy at ${pipe.x} has no flat ground from its patrol to the pipe`);
    if (overlaps(pe.trigger, { x: pipe.x, y: pipe.y - 32, width: pipe.width, height: 32 })) out.push(`pipe enemy at ${pipe.x} triggers on top of the pipe`);
  }
  for (const sp of level.sinkingPipes) {
    const { pipe } = sp;
    const base = pipe.y + pipe.height;
    if (level.solids.some((s) => overlaps(s, { x: pipe.x, y: base, width: pipe.width, height: level.height - base }))) out.push(`sinking pipe at ${pipe.x} stands on ground`);
    if (!level.solids.some((s) => s.y === base && s.x + s.width === pipe.x) || !level.solids.some((s) => s.y === base && s.x === pipe.x + pipe.width)) out.push(`sinking pipe at ${pipe.x} has no ground right beside it`);
    if (pipe.height >= MAX_JUMP_HEIGHT) out.push(`sinking pipe at ${pipe.x} is too tall to jump onto`);
  }
  for (const st of level.rollingStones) {
    const summits = level.hills.map((h) => hillColumns(h)[h.steps - 1]);
    if (!summits.some((t) => st.y + STONE_SIZE === t.y && st.x >= t.x && st.x + STONE_SIZE <= t.x + t.width)) out.push(`rolling stone at ${st.x} is not on a hill summit`);
    if (st.x < st.trigger.x + st.trigger.width + 60) out.push(`rolling stone at ${st.x} appears within 60px of its trigger`);
    if (st.endX >= st.x) out.push(`rolling stone at ${st.x} does not roll left`);
  }
  return out;
}

describe('pipe and hill trap placement rule', () => {
  const ground = { x: 0, y: 500, width: 2000, height: 120 };
  const pipe = { x: 800, y: 440, width: 60, height: 60 };
  const hill = { x: 400, y: 500, steps: 3, stepWidth: 60, stepHeight: 40, topWidth: 200 };
  it('accepts placements that follow the spec', () => {
    expect(pipeHillTrapViolations(testLevel({
      solids: [{ x: 0, y: 500, width: 1200, height: 120 }, { x: 1260, y: 500, width: 740, height: 120 }], pipes: [pipe], hills: [hill],
      pipeEnemies: [{ pipe, trigger: { x: 600, y: 300, width: 40, height: 200 }, minX: 640, maxX: 800 }],
      sinkingPipes: [{ pipe: { x: 1200, y: 440, width: 60, height: 60 }, delay: 0.3 }],
      rollingStones: [{ trigger: { x: 520, y: 300, width: 20, height: 80 }, x: 690, y: 350, endX: 100 }],
    }))).toEqual([]);
  });
  it('rejects placements that break them', () => {
    expect(pipeHillTrapViolations(testLevel({
      solids: [ground], pipes: [], hills: [hill],
      pipeEnemies: [{ pipe, trigger: { x: 810, y: 400, width: 20, height: 40 }, minX: 700, maxX: 900 }],
      sinkingPipes: [{ pipe: { x: 1200, y: 400, width: 60, height: 100 }, delay: 0.3 }],
      rollingStones: [{ trigger: { x: 520, y: 300, width: 20, height: 80 }, x: 580, y: 360, endX: 700 }],
    }))).toEqual([
      'pipe enemy at 800 has no matching pipe', 'pipe enemy at 800 does not patrol left of its pipe', 'pipe enemy at 800 triggers on top of the pipe',
      'sinking pipe at 1200 stands on ground', 'sinking pipe at 1200 has no ground right beside it', 'sinking pipe at 1200 is too tall to jump onto',
      'rolling stone at 580 is not on a hill summit', 'rolling stone at 580 appears within 60px of its trigger', 'rolling stone at 580 does not roll left',
    ]);
  });
});

describe('terrain feature placement rule', () => {
  const ground = { x: 0, y: 500, width: 1000, height: 120 };
  const hill = { x: 400, y: 500, steps: 3, stepWidth: 40, stepHeight: 40, topWidth: 80 };
  it('accepts pipes and hills on the ground within jump height', () => {
    expect(terrainFeatureViolations(testLevel({ solids: [ground], pipes: [{ x: 200, y: 440, width: 60, height: 60 }], hills: [hill] }))).toEqual([]);
  });
  it('rejects floating, too tall or too narrow features', () => {
    expect(terrainFeatureViolations(testLevel({
      solids: [ground],
      pipes: [{ x: 200, y: 400, width: 60, height: 60 }, { x: 300, y: 410, width: 60, height: 90 }, { x: 980, y: 440, width: 60, height: 60 }],
      hills: [{ ...hill, stepHeight: 82 }, { ...hill, stepWidth: PLAYER_WIDTH - 1 }, { ...hill, y: 480 }],
    }))).toEqual([
      'pipe at 200 does not stand on ground', 'pipe at 300 is too tall to jump onto', 'pipe at 980 does not stand on ground',
      'hill at 400 has steps too tall to jump', 'hill at 400 has steps too narrow to stand on', 'hill at 400 does not stand on ground',
    ]);
  });
});

// docs/traps-spec.md #23 배치 제약: 예측은 점프 순간의 솔리드를 고정된 것으로 보므로, 예측 궤적이 지나가는 수평 범위에는
// 상태나 위치가 바뀌는 솔리드를 두지 않는다. 범위는 구역과 겹치며 솔리드 위에 서 있을 수 있는 모든 정수 x에서, 좌우 입력
// 세 가지(←·없음·→)로 World와 같은 계산(simulateJump)을 돌려 얻는다 — 고정 거리(±200px)로는 낮은 착지면으로 멀리
// 떨어지는 궤적을 덮지 못했다(Codex 리뷰).
function landingPredictionViolations(level: Level): Rect[] {
  const world = new World(level);
  const solids = [...world.terrain, ...world.dynamicSolids()];
  const surfaces = [...solids, ...level.oneWayPlatforms]; // 한쪽 통과 발판 위에서도 뛸 수 있다
  const changing: Rect[] = [
    ...level.hiddenBlocks, ...level.fallingPlatforms, ...level.vanishingGrounds, ...level.invisibleBlocks,
    ...level.dodgingPlatforms.flatMap((d) => [d.platform, { ...d.platform, ...d.to }]),
    ...level.fallingCeilings.map((c) => c.block), ...level.fakeGoals.flatMap((g) => g.floor),
    ...level.descendingCeilings.map((c) => ({ ...c.block, height: c.floorY - c.block.y })), // 내려오며 지나가는 범위 전체
    ...level.shutterDoors.map((s) => ({ ...s.door, height: s.floorY - s.door.y })), // 셔터 문(#34)도 닫히며 지나가는 범위 전체(Codex 리뷰)
    ...level.rhythmPlatforms.map((r) => r.rect), ...level.countingPlatforms.map((c) => c.rect),
    ...level.sinkingPipes.map((sp) => ({ ...sp.pipe, height: level.height - sp.pipe.y })), // 가라앉으며 지나가는 범위 전체
    ...level.windZones.map((w) => w.zone), // 바람은 솔리드가 아니지만 예측(평소 중력)과 실제 궤적을 어긋나게 한다
  ];
  const violations: Rect[] = [];
  for (const zone of level.landingSpikeZones) {
    let lo = Infinity, hi = -Infinity;
    for (const surface of surfaces) {
      const y = surface.y - 32; // 그 솔리드 위에 선 플레이어(높이 32)
      if (y >= zone.y + zone.height || surface.y <= zone.y) continue; // 구역과 세로로 겹치지 않는다
      for (let x = Math.max(zone.x, surface.x) - 25; x < Math.min(zone.x + zone.width, surface.x + surface.width); x++) {
        for (const h of [-1, 0, 1]) {
          const start = { ...createPlayer(x, y), vx: h * SPEED, vy: -JUMP_SPEED };
          const { minX, maxX } = simulateJump(start, solids, level, 1 / 60, level.oneWayPlatforms);
          lo = Math.min(lo, minX); hi = Math.max(hi, maxX);
        }
      }
    }
    violations.push(...changing.filter((r) => r.x < hi && r.x + r.width > lo));
  }
  return violations;
}

describe('landing-spike prediction rule', () => {
  // 높은 단(y 300, 0-600) 끝에 구역, 그 아래 낮은 바닥(y 600). 낮은 착지면으로 떨어지는 궤적은 200px를 넘어 간다.
  const zone = { x: 540, y: 200, width: 60, height: 100 };
  const base = { solids: [{ x: 0, y: 300, width: 600, height: 320 }, { x: 600, y: 600, width: 1400, height: 20 }], landingSpikeZones: [zone] };

  it('catches a changing solid more than 200px out that a falling trajectory still crosses (Codex review)', () => {
    const fp = { x: 820, y: 560, width: 60, height: 20 };
    expect(fp.x - (zone.x + zone.width)).toBeGreaterThan(200); // 예전 ±200px 규칙은 통과시켰다
    expect(landingPredictionViolations(testLevel({ ...base, fallingPlatforms: [fp] }))).toEqual([fp]);
  });

  it('allows changing solids beyond every predicted trajectory', () => {
    expect(landingPredictionViolations(testLevel({ ...base, fallingPlatforms: [{ x: 1500, y: 560, width: 60, height: 20 }] }))).toEqual([]);
  });
});

describe('landing-spike prediction rule covers timed solids', () => {
  const zone = { x: 540, y: 300, width: 60, height: 200 };
  const ground = { x: 0, y: 500, width: 2000, height: 120 };
  it('rejects a descending ceiling, a rhythm platform, a third-landing platform or a shutter door on the predicted path', () => {
    const ceiling = { block: { x: 650, y: 200, width: 60, height: 40 }, trigger: { x: 900, y: 300, width: 40, height: 200 }, speed: 60, floorY: 500 };
    expect(landingPredictionViolations(testLevel({ solids: [ground], landingSpikeZones: [zone], descendingCeilings: [ceiling] }))).toHaveLength(1);
    const rhythm = { rect: { x: 640, y: 440, width: 60, height: 20 }, period: 2, onDuration: 1, offset: 0 };
    expect(landingPredictionViolations(testLevel({ solids: [ground], landingSpikeZones: [zone], rhythmPlatforms: [rhythm] }))).toEqual([rhythm.rect]);
    const counting = { rect: { x: 640, y: 440, width: 60, height: 20 }, landings: 3 };
    expect(landingPredictionViolations(testLevel({ solids: [ground], landingSpikeZones: [zone], countingPlatforms: [counting] }))).toEqual([counting.rect]);    const shutter = { door: { x: 650, y: 0, width: 40, height: 420 }, trigger: { x: 626, y: 300, width: 14, height: 200 }, floorY: 500 };
    expect(landingPredictionViolations(testLevel({ solids: [ground], landingSpikeZones: [zone], shutterDoors: [shutter] }))).toHaveLength(1);
  });
});

describe('falling ceiling placement (every level)', () => {
  it('starts each trigger at most 30px before its block, so a full-speed drop still catches a walker', () => {
    // docs/traps-spec.md #9: 트리거 0.1초 뒤 최대 속도로 떨어져 약 0.19초 만에 닿는다. 그사이 걸어오는 플레이어는 약 40px 나아가므로,
    // 트리거가 블록보다 그보다 멀리 앞에 있으면 블록이 플레이어 앞에 떨어져 그냥 장애물이 된다.
    for (const [i, level] of LEVELS.entries()) {
      for (const c of level.fallingCeilings) expect(c.block.x - c.trigger.x, `level ${i + 1} ceiling at ${c.block.x}`).toBeLessThanOrEqual(30);
    }
  });
});
