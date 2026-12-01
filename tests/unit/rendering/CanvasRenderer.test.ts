// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { ARROW_FILL, ARROW_WARNING_FILL, BOULDER_FILL, CanvasRenderer, CRACK_FILL, DEATH_MARK_FILL, DEBRIS_FILL, GHOST_FILL, LOGGED_DEATH_FILL, SHAKE_AMPLITUDE, DEATH_CAUSE_OVERLAY, FAKE_WALL_REVEALED, GEM_SHINE, GOAL_FILL, HEAVY_MARK, ICE_FILL, RHYTHM_GHOST, RHYTHM_WARNING_FILL, SHADOW_FILL, SHADOW_OUTLINE_RGB, HAZARD_REVEAL_FILL, REVERSE_MARK, SKY_WARNING_FILL, SPIKE_FILL, SPRING_FILL, VANISH_WARNING_FILL } from '../../../src/game/rendering/CanvasRenderer';
import { GROUND_FILL } from '../../../src/game/rendering/terrain';
import { World } from '../../../src/game/world/World';
import { LEVEL_1, type Level } from '../../../src/game/world/level';
import { repeatLine, TAUNTS } from '../../../src/game/rendering/taunts';
import { cameraX, VIEW_WIDTH } from '../../../src/game/world/viewport';
import { testLevel } from '../world/fixtures';
import { pixels, recorder, type Fill } from './recorder';

// fillRect·fillText를 월드 좌표 그대로 기록하는 가짜 컨텍스트로 "어느 영역을 어떤 색으로 칠했는지"를 검증한다(recorder.ts).
type FillCall = Fill;
const recordingContext = () => recorder({ translate: false });

function render(world: World): { fills: FillCall[]; texts: string[] } {
  const canvas = document.createElement('canvas');
  const { ctx, fills, texts } = recordingContext();
  vi.spyOn(canvas, 'getContext').mockReturnValue(ctx);
  new CanvasRenderer(canvas).render(world, { fps: 60, steps: 1 });
  return { fills, texts };
}
const renderFills = (world: World): FillCall[] => render(world).fills;

const hazard = LEVEL_1.hazards[0];
const hazardFill = (fills: FillCall[]): FillCall | undefined =>
  fills.find((f) => f.x === hazard.x && f.y === hazard.y && f.width === hazard.width && f.height === hazard.height);

describe('CanvasRenderer fake safe zone', () => {
  // 렌더러는 화면 밖 지형을 그리지 않는다 — 카메라가 가짜 안전지대를 비추도록 플레이어를 그 앞에 둔다.
  const lookAtHazard = (world: World): void => { world.player.x = hazard.x - 100; };

  it('draws the hazard like normal ground when no reveal is active', () => {
    const world = new World(LEVEL_1);
    lookAtHazard(world);
    expect(hazardFill(renderFills(world))?.style).toBe(GROUND_FILL); // 일반 바닥(SOLIDS)과 같은 색
  });

  it('draws the hazard in the warning color while the post-death reveal is active, and back to ground after it ends', () => {
    const world = new World(LEVEL_1);
    world.player.x = hazard.x + 1;
    world.player.y = hazard.y - world.player.height + 1;
    world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    expect(world.deathCause).not.toBeNull();
    lookAtHazard(world);
    expect(hazardFill(renderFills(world))?.style).toBe(HAZARD_REVEAL_FILL);

    world.deathCause = null; // 2초 경과 후와 같은 상태
    expect(hazardFill(renderFills(world))?.style).toBe(GROUND_FILL);
  });
});

describe('CanvasRenderer death cause overlay and background', () => {
  it('overlays the warning color on a non-hazard death cause (e.g. a patrol enemy range)', () => {
    const world = new World(LEVEL_1);
    const e = world.enemies[0];
    world.player.x = e.x; world.player.y = e.y;
    world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    const cause = world.deathCause?.rect;
    if (!cause) throw new Error('enemy death should set a cause');
    const fills = renderFills(world);
    expect(fills.some((f) => f.style === DEATH_CAUSE_OVERLAY && f.x === cause.x && f.width === cause.width)).toBe(true);
  });
});

describe('CanvasRenderer terrain traps (#6, #7, #9)', () => {
  const base: Level = {
    ...LEVEL_1, solids: [{ x: 0, y: 500, width: 1800, height: 120 }], hazards: [], fallingPlatforms: [], hiddenBlocks: [],
    enemies: [], ambushes: [], conditionalTraps: [], checkpoints: [],
  };
  const at = (fills: FillCall[], r: { x: number; y: number }) => fills.filter((f) => f.x === r.x && f.y === r.y);

  it('draws vanishing ground like ground, and the next tile to fall in the warning color once it starts', () => {
    const vg = { x: 300, y: 500, width: 160, height: 120 };
    const world = new World({ ...base, vanishingGrounds: [vg] });
    expect(at(renderFills(world), vg).map((f) => f.style)).toContain(GROUND_FILL);
    world.vanishingGrounds[0].elapsed = 0.3; world.vanishingGrounds[0].tilesGone = 1; // 첫 칸이 사라진 상태
    const fills = renderFills(world);
    expect(at(fills, vg)).toHaveLength(0); // 첫 칸은 그리지 않는다
    expect(at(fills, { x: vg.x + 40, y: vg.y }).map((f) => f.style)).toContain(VANISH_WARNING_FILL);
  });

  it('does not draw an invisible block until it has appeared', () => {
    const ib = { x: 300, y: 430, width: 60, height: 20 };
    const world = new World({ ...base, invisibleBlocks: [ib] });
    expect(at(renderFills(world), ib)).toHaveLength(0);
    world.invisibleBlocks[0].visible = true;
    expect(at(renderFills(world), ib).length).toBeGreaterThan(0);
  });

  it('draws a falling ceiling at its current position', () => {
    const block = { x: 600, y: 380, width: 40, height: 40 };
    const world = new World({ ...base, fallingCeilings: [{ block, trigger: { x: 560, y: 380, width: 80, height: 120 } }] });
    world.player.x = 500;
    world.fallingCeilings[0].y = 430;
    expect(at(renderFills(world), { x: block.x, y: 430 }).length).toBeGreaterThan(0);
    expect(at(renderFills(world), block)).toHaveLength(0);
  });
});

describe('CanvasRenderer trick traps (#8, #10, #11, #12)', () => {
  const base: Level = {
    ...LEVEL_1, solids: [{ x: 0, y: 500, width: 1800, height: 120 }], hazards: [], fallingPlatforms: [], hiddenBlocks: [],
    enemies: [], ambushes: [], conditionalTraps: [], checkpoints: [],
  };

  it('draws pop-up spikes only once raised', () => {
    const spikes = { x: 400, y: 476, width: 40, height: 24 };
    const world = new World({ ...base, popUpSpikes: [{ spikes, trigger: { x: 340, y: 400, width: 60, height: 100 } }] });
    expect(renderFills(world).some((f) => f.style === SPIKE_FILL)).toBe(false);
    world.popUpSpikes[0].raised = true;
    expect(renderFills(world).some((f) => f.style === SPIKE_FILL && f.x === spikes.x)).toBe(true);
  });

  it('draws a fake checkpoint exactly like an unreached real one', () => {
    const real = { zone: { x: 300, y: 360, width: 40, height: 160 }, respawnX: 300, respawnY: 350 };
    const fake = { x: 500, y: 440, width: 40, height: 60 };
    const world = new World({ ...base, checkpoints: [real], fakeCheckpoints: [fake] });
    const fills = renderFills(world);
    const pole = (z: { x: number; width: number }) => fills.find((f) => f.x === z.x + z.width / 2 - 2 && f.width === 4);
    expect(pole(fake)?.style).toBe(pole(real.zone)?.style);
    // 코덱스 리뷰: 깃대를 영역 높이로 그려, 높은 진짜(160px)와 낮은 가짜(60px)가 한눈에 달라 보였다.
    expect(pole(fake)?.height).toBe(pole(real.zone)?.height);
    expect(pole(fake)!.y + pole(fake)!.height).toBe(fake.y + fake.height); // 둘 다 바닥에서 같은 높이로 선다
  });

  it('draws the goal and a dodging platform at their current positions', () => {
    const platform = { x: 330, y: 480, width: 60, height: 20 };
    const world = new World({ ...base, dodgingPlatforms: [{ platform, trigger: { x: 0, y: 0, width: 1, height: 1 }, to: { x: 420, y: 480 } }] });
    world.dodgingPlatforms[0].x = 400;
    world.goal.rect = { x: 700, y: 440, width: 40, height: 60 };
    const fills = renderFills(world);
    expect(fills.some((f) => f.x === 400 && f.y === 480 && f.style === GROUND_FILL)).toBe(true);
    expect(fills.some((f) => f.style === GOAL_FILL && f.x >= 700 && f.x + f.width <= 740 && f.y >= 440 && f.y + f.height <= 500)).toBe(true); // 목표 영역 안의 깃발
  });
});

describe('CanvasRenderer enemies raining from the sky (#13)', () => {
  const group = { trigger: { x: 400, y: 400, width: 40, height: 100 }, drops: [{ x: 560, delay: 0, minX: 520, maxX: 640 }] };
  const level: Level = {
    ...LEVEL_1, solids: [{ x: 0, y: 500, width: 1800, height: 120 }], hazards: [], fallingPlatforms: [], hiddenBlocks: [],
    enemies: [], ambushes: [], conditionalTraps: [], checkpoints: [], skyDrops: [group],
  };

  it('blinks a warning at the top of the screen above the drop spot, and draws the enemy once it falls', () => {
    const world = new World(level);
    world.player.x = 300;
    expect(renderFills(world).some((f) => f.style === SKY_WARNING_FILL)).toBe(false); // 트리거 전
    world.skyDrops[0].elapsed = 0.01; world.skyDrops[0].enemies[0].phase = 'warning';
    expect(renderFills(world).some((f) => f.style === SKY_WARNING_FILL && f.x === 560 && f.y === 0)).toBe(true);
    world.skyDrops[0].enemies[0].phase = 'falling';
    world.skyDrops[0].enemies[0].enemy = { x: 560, y: 200, width: 28, height: 28, vx: 120, minX: 520, maxX: 640 };
    const fills = renderFills(world);
    expect(fills.some((f) => f.x >= 560 && f.x < 588 && f.y >= 200 && f.y < 228)).toBe(true); // 적 스프라이트 픽셀
  });
});

describe('CanvasRenderer taunting death message', () => {
  it('shows the taunt for the cause while it lasts, and nothing otherwise', () => {
    const world = new World(LEVEL_1);
    expect(render(world).texts.some((t) => Object.values(TAUNTS).includes(t))).toBe(false);
    const hazard = LEVEL_1.hazards[0];
    world.player.x = hazard.x + 1; world.player.y = hazard.y - world.player.height + 1;
    world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    expect(render(world).texts).toContain(TAUNTS.hazard);
    world.taunt = null;
    expect(render(world).texts).not.toContain(TAUNTS.hazard);
  });

  it('adds the repeat line under the taunt only from the second death at the same spot', () => {
    const world = new World(LEVEL_1);
    world.taunt = { kind: 'hazard', remaining: 1, repeat: 1 };
    expect(render(world).texts).toEqual(expect.not.arrayContaining(['또?']));
    world.taunt = { kind: 'hazard', remaining: 1, repeat: 2 };
    expect(render(world).texts).toEqual(expect.arrayContaining([TAUNTS.hazard, '또?']));
    world.taunt = { kind: 'hazard', remaining: 1, repeat: 12 };
    expect(render(world).texts).toContain(repeatLine(12));
  });
});

describe('CanvasRenderer forced flight and reverse traps', () => {
  const tile = { x: 600, y: 500, width: 40, height: 20 };
  const springLevel: Level = { ...LEVEL_1, springFloors: [{ tile, vx: -480, vy: -600 }] };

  it('draws the spring tile like plain floor until it bounces, then as a pressed spring, with its taunt', () => {
    const world = new World(springLevel);
    expect(renderFills(world).some((f) => f.style === SPRING_FILL)).toBe(false);
    world.player.x = tile.x; world.player.y = tile.y - world.player.height; world.player.vy = 0; world.player.grounded = true;
    world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    const { fills, texts } = render(world);
    expect(fills.some((f) => f.style === SPRING_FILL && f.x >= tile.x && f.x < tile.x + tile.width && f.y === tile.y)).toBe(true);
    expect(texts).toContain(TAUNTS.springFloor);
  });

  it('shows the reverse mark above the player only while reversed', () => {
    const zone = { x: 600, y: 300, width: 200, height: 200 };
    const world = new World({ ...LEVEL_1, reverseZones: [zone] });
    expect(render(world).texts).not.toContain(REVERSE_MARK);
    world.player.x = 650; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    expect(world.reverse).not.toBeNull();
    expect(render(world).texts).toContain(REVERSE_MARK);
  });
});

describe('CanvasRenderer fake clear and fake signs', () => {
  const flag = { x: 700, y: 440, width: 40, height: 60 };
  const floor = { x: 600, y: 500, width: 240, height: 120 };
  const level = testLevel({ fakeGoals: [{ flag, floor: [floor] }], signs: [{ x: 300, y: 500, text: '여기서 점프!' }] });

  it('draws the fake flag like the goal, and stops drawing its floor once it collapses', () => {
    const world = new World(level);
    const same = (f: { style: string; x: number; y: number; width: number; height: number }, r: typeof flag) =>
      f.x === r.x && f.y === r.y && f.width === r.width && f.height === r.height;
    expect(renderFills(world).some((f) => f.style === GOAL_FILL && f.x >= flag.x && f.x + f.width <= flag.x + flag.width && f.y >= flag.y)).toBe(true); // 진짜 목표와 같은지는 props.test.ts
    expect(renderFills(world).some((f) => same(f, floor))).toBe(true);
    world.player.x = flag.x; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    expect(world.fakeClear).not.toBeNull(); // 클리어 창은 App.tsx가 진짜 클리어와 같은 스냅샷으로 그린다(e2e/fakeClear.spec.ts)
    world.collapseFakeFloor();
    expect(renderFills(world).some((f) => same(f, floor))).toBe(false); // 꺼진 바닥은 그리지 않는다
  });

  it('draws each sign with its text', () => {
    expect(render(new World(level)).texts).toContain('여기서 점프!');
  });
});

describe('CanvasRenderer rolling boulder', () => {
  it('draws the boulder only while it rolls', () => {
    const trigger = { x: 600, y: 300, width: 40, height: 200 };
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], boulders: [{ trigger, startX: 380, endX: 1900, y: 440 }] }));
    expect(renderFills(world).some((f) => f.style === BOULDER_FILL)).toBe(false);
    world.player.x = 600; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    expect(renderFills(world).some((f) => f.style === BOULDER_FILL && f.x >= 380 && f.x < 440 && f.y >= 440 && f.y < 500)).toBe(true);
  });
});

describe('CanvasRenderer decoy traps', () => {
  const wall = { x: 600, y: 400, width: 40, height: 100 };
  const level = testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], fakeWalls: [wall], baitGems: [{ x: 300, y: 470 }] });
  const idle = { horizontal: 0 as const, jumpPressed: false, restartPressed: false };

  it('draws the fake wall like a solid block until overlapped, then translucent', () => {
    const world = new World(level);
    const drawnAs = (style: string) => renderFills(world).some((f) => f.style === style && f.x === wall.x && f.y === wall.y && f.height === wall.height);
    expect(drawnAs(FAKE_WALL_REVEALED)).toBe(false);
    expect(renderFills(world).some((f) => f.x === wall.x && f.y === wall.y && f.width === wall.width && f.height === wall.height)).toBe(true);
    world.player.x = 610; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    world.update(1 / 60, idle);
    expect(drawnAs(FAKE_WALL_REVEALED)).toBe(true);
  });

  it('draws the gem until it is taken', () => {
    const world = new World(level);
    expect(renderFills(world).some((f) => f.style === GEM_SHINE)).toBe(true);
    world.player.x = 300; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    world.update(1 / 60, idle);
    const { fills, texts } = render(world);
    expect(fills.some((f) => f.style === GEM_SHINE)).toBe(false);
    expect(texts).toContain(TAUNTS.baitGemPickup);
  });
});

describe('CanvasRenderer landing spikes', () => {
  it('draws the spikes once raised, at the predicted landing', () => {
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], landingSpikeZones: [{ x: 500, y: 300, width: 60, height: 200 }] }));
    expect(renderFills(world).some((f) => f.style === SPIKE_FILL)).toBe(false);
    world.player.x = 510; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    world.update(1 / 60, { horizontal: 1, jumpPressed: true, restartPressed: false });
    const spikes = world.landingSpikes[0].spikes!;
    expect(renderFills(world).some((f) => f.style === SPIKE_FILL && f.x === spikes.x && f.width === spikes.width)).toBe(true);
  });
});

describe('CanvasRenderer mimic shadow', () => {
  it('draws a fading-in outline before step 42 (0.7s) and the shadow after', () => {
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], shadows: [{ trigger: { x: 400, y: 300, width: 40, height: 200 }, endX: 1500 }] }));
    world.player.x = 380; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    const outline = () => renderFills(world).find((f) => f.style.startsWith(`rgba(${SHADOW_OUTLINE_RGB},`));
    expect(outline()).toBeUndefined();
    for (let i = 0; i < 10; i++) world.update(1 / 60, { horizontal: 1, jumpPressed: false, restartPressed: false });
    const early = outline();
    expect(early).toBeDefined();
    for (let i = 0; i < 20; i++) world.update(1 / 60, { horizontal: 1, jumpPressed: false, restartPressed: false });
    expect(Number(outline()?.style.split(',')[3].replace(')', ''))).toBeGreaterThan(Number(early?.style.split(',')[3].replace(')', ''))); // 진해진다
    expect(renderFills(world).some((f) => f.style === SHADOW_FILL)).toBe(false);
    for (let i = 0; i < 20; i++) world.update(1 / 60, { horizontal: 1, jumpPressed: false, restartPressed: false });
    expect(renderFills(world).some((f) => f.style === SHADOW_FILL)).toBe(true);
    expect(outline()).toBeUndefined();
  });
});

describe('CanvasRenderer movement traps', () => {
  it('draws ice tiles, and the heavy mark only inside the heavy zone', () => {
    const ice = { x: 300, y: 500, width: 200, height: 20 };
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], iceFloors: [ice], heavyZones: [{ zone: { x: 700, y: 300, width: 60, height: 200 }, jumpSpeed: 300 }] }));
    expect(renderFills(world).some((f) => f.style === ICE_FILL && f.x === ice.x && f.width === ice.width)).toBe(true);
    expect(render(world).texts.some((t) => t.includes(HEAVY_MARK))).toBe(false);
    world.player.x = 710; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    expect(render(world).texts.some((t) => t.includes(HEAVY_MARK))).toBe(true);
  });
});

describe('CanvasRenderer timed solids', () => {
  it('draws the descending ceiling where it is now', () => {
    const block = { x: 600, y: 300, width: 300, height: 40 };
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], descendingCeilings: [{ block, trigger: { x: 560, y: 300, width: 40, height: 200 }, speed: 60, floorY: 500 }] }));
    world.player.x = 560; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    for (let i = 0; i < 30; i++) world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    const y = world.descendingCeilings[0].y;
    expect(y).toBeGreaterThan(300);
    expect(renderFills(world).some((f) => f.x === block.x && f.y === y && f.height === block.height)).toBe(true);
  });

  it('draws the shutter door where it is now', () => {
    const door = { x: 600, y: 0, width: 40, height: 420 };
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], shutterDoors: [{ door, trigger: { x: 576, y: 300, width: 14, height: 200 }, floorY: 500 }] }));
    expect(renderFills(world).some((f) => f.x === door.x && f.y === 0 && f.height === door.height)).toBe(true);
    world.shutterDoors[0].y = 50; // 닫히는 중
    expect(renderFills(world).some((f) => f.x === door.x && f.y === 50 && f.height === door.height)).toBe(true);
  });

  it('draws the drawbridge across the pit, and standing at the far end while raised', () => {
    const bridge = { x: 260, y: 500, width: 240, height: 20 };
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 260, height: 120 }], drawbridges: [{ bridge, trigger: { x: 180, y: 300, width: 20, height: 200 } }] }));
    expect(renderFills(world).some((f) => f.x === 260 && f.y === 500 && f.width === 240)).toBe(true);
    world.drawbridges[0].phase = 'up';
    const fills = renderFills(world);
    expect(fills.some((f) => f.x === 480 && f.y === 280 && f.height === 240)).toBe(true);
    expect(fills.some((f) => f.x === 260 && f.y === 500 && f.width === 240)).toBe(false);
  });

  it('draws the hidden conveyor exactly like the floor at rest, and only its pattern drifts over time', () => {
    const ground = { x: 0, y: 500, width: 2000, height: 120 };
    const plain = new World(testLevel({ solids: [ground] }));
    const hidden = new World(testLevel({ solids: [ground], hiddenConveyors: [{ rect: { x: 300, y: 500, width: 200, height: 20 }, speed: -330 }] }));
    const now = vi.spyOn(performance, 'now').mockReturnValue(0); // 흐르기 전
    const area = { x: 300, y: 500, width: 200, height: 20 };
    const grid = (w: World): Map<string, string> => pixels(renderFills(w), area); // 보이는 픽셀만(덧그린 순서와 상관없이)
    expect(grid(hidden)).toEqual(grid(plain));
    now.mockReturnValue(10_000); // 10초 뒤 — 무늬가 흐른 만큼 다르다
    expect(grid(hidden)).not.toEqual(grid(plain));
    now.mockRestore();
  });

  it('slides the hidden conveyor pattern by 1px between nearby frames, even after minutes (no jump when the offset wraps)', () => {
    // Codex 리뷰: 오프셋을 % 4096으로 되감았는데 바닥 무늬는 4096px마다 반복되지 않아, 약 4분 8초마다 무늬가 순간적으로 바뀌었다.
    const ground = { x: 0, y: 500, width: 2000, height: 120 };
    const hidden = new World(testLevel({ solids: [ground], hiddenConveyors: [{ rect: { x: 300, y: 500, width: 200, height: 20 }, speed: -330 }] }));
    const area = { x: 300, y: 500, width: 200, height: 20 };
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValue(248_210); // 오프셋 −4095
    const before = pixels(renderFills(hidden), area);
    now.mockReturnValue(248_220); // 오프셋 −4096(예전에는 0으로 되감김)
    const after = pixels(renderFills(hidden), area);
    now.mockRestore();
    for (let y = 500; y < 520; y++) for (let x = 320; x < 480; x++) expect(after.get(`${x},${y}`), `${x},${y}`).toBe(before.get(`${x + 1},${y}`)); // 왼쪽으로 1px
  });

  it('draws a fake pit exactly like a real pit (hidden floor and spikes are not drawn)', () => {
    const sides = [{ x: 0, y: 500, width: 300, height: 120 }, { x: 420, y: 500, width: 1580, height: 120 }];
    const real = new World(testLevel({ solids: sides }));
    const fake = new World(testLevel({ solids: sides, fakePits: [{ floor: { x: 300, y: 500, width: 120, height: 120 }, spikes: { x: 300, y: 380, width: 120, height: 80 } }] }));
    const area = { x: 280, y: 360, width: 160, height: 260 };
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    expect(pixels(renderFills(fake), area)).toEqual(pixels(renderFills(real), area));
    now.mockRestore();
  });

  it('flashes the rhythm platform before it vanishes and leaves a ghost while it is gone', () => {
    const rect = { x: 300, y: 500, width: 80, height: 20 };
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 200, height: 120 }], rhythmPlatforms: [{ rect, period: 2, onDuration: 1.2, offset: 0 }] }));
    world.lifeTime = 1.05; // 깜박임 구간, 켜진 박자(0.1초 단위 짝수)
    expect(renderFills(world).some((f) => f.style === RHYTHM_WARNING_FILL && f.x === rect.x)).toBe(true);
    world.lifeTime = 1.5;
    expect(renderFills(world).some((f) => f.style === RHYTHM_GHOST && f.x === rect.x)).toBe(true);
    world.lifeTime = 0.5;
    const fills = renderFills(world);
    expect(fills.some((f) => f.style === RHYTHM_GHOST || f.style === RHYTHM_WARNING_FILL)).toBe(false);
  });
});

describe('CanvasRenderer arrow launcher', () => {
  it('blinks a warning at the screen edge the arrow comes from, then draws the arrow', () => {
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], arrowTraps: [{ trigger: { x: 400, y: 300, width: 40, height: 200 }, arrows: [{ y: 484, delay: 0, fromX: 1300, toX: 200 }] }] }));
    world.player.x = 410; world.player.y = 468; world.player.vy = 0; world.player.grounded = true;
    world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    const right = cameraX(world.player.x, VIEW_WIDTH, world.level.width) + VIEW_WIDTH;
    expect(renderFills(world).some((f) => f.style === ARROW_WARNING_FILL && f.x === right - 12 && f.y === 481)).toBe(true);
    for (let i = 0; i < 30; i++) world.update(1 / 60, { horizontal: 0, jumpPressed: false, restartPressed: false });
    const x = world.arrowTraps[0].arrows[0].x;
    expect(renderFills(world).some((f) => f.style === ARROW_FILL && f.x === x)).toBe(true);
  });
});

describe('CanvasRenderer mirror enemy and third-landing platform', () => {
  it('draws one more crack per landing and nothing once it vanishes', () => {
    const rect = { x: 300, y: 500, width: 300, height: 20 };
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 300, height: 120 }], countingPlatforms: [{ rect, landings: 3 }] }));
    const cracks = () => renderFills(world).filter((f) => f.style === CRACK_FILL).length;
    expect(cracks()).toBe(0);
    world.countingPlatforms[0].count = 2;
    expect(cracks()).toBe(2);
    world.countingPlatforms[0].solid = false;
    expect(renderFills(world).some((f) => f.x === rect.x && f.width === rect.width)).toBe(false);
  });

  it('draws the mirror enemy where it is, mid-jump included', () => {
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], mirrorEnemies: [{ minX: 600, maxX: 1100, y: 472, jumpSpeed: 720 }] }));
    world.mirrorEnemies[0].enemy.y = 350;
    const e = world.mirrorEnemies[0].enemy;
    expect(renderFills(world).some((f) => f.x >= e.x && f.x < e.x + e.width && f.y >= 350 && f.y < 378)).toBe(true);
  });
});

describe('CanvasRenderer death marks', () => {
  it('draws an 8px pixel cross with its feet on the mark, a count only for repeats, and nothing off screen', () => {
    const world = new World(testLevel({ width: 4000, solids: [{ x: 0, y: 500, width: 4000, height: 120 }] }));
    world.deathMarks = [{ x: 300, y: 500, count: 1 }, { x: 400, y: 500, count: 3 }, { x: 3000, y: 500, count: 2 }];
    const { fills, texts } = render(world);
    const marks = fills.filter((f) => f.style === DEATH_MARK_FILL);
    const near = marks.filter((f) => f.x >= 296 && f.x + f.width <= 304);
    expect(near).toHaveLength(8);
    expect(Math.min(...near.map((f) => f.y))).toBe(492);
    expect(Math.max(...near.map((f) => f.y + f.height))).toBe(500);
    expect(near.some((f) => f.x === 296 && f.y === 492) && near.some((f) => f.x === 302 && f.y === 492)).toBe(true); // 두 대각선의 위 끝
    expect(marks.some((f) => f.x >= 2996)).toBe(false); // 화면 밖
    expect(texts).toContain('×3');
    expect(texts.some((t) => t === '×1' || t === '×2')).toBe(false);
  });

  it('draws no marks before any death', () => {
    expect(renderFills(new World(LEVEL_1)).some((f) => f.style === DEATH_MARK_FILL)).toBe(false);
  });
  // 누적 사망 기록(B를 켰을 때만): 컨트롤러가 넣어 준 표식을 이번 런 표식과 다른 색으로 그린다.
  it('draws the cumulative death log only with B on, in its own colour, and nothing off screen', () => {
    const world = new World(testLevel({ width: 4000, solids: [{ x: 0, y: 500, width: 4000, height: 120 }] }));
    const draw = (debug: boolean): { fills: FillCall[]; texts: string[] } => {
      const canvas = document.createElement('canvas');
      const { ctx, fills, texts } = recordingContext();
      vi.spyOn(canvas, 'getContext').mockReturnValue(ctx);
      const renderer = new CanvasRenderer(canvas);
      renderer.debug = debug;
      renderer.loggedDeaths = [{ x: 300, y: 500, count: 7 }, { x: 3000, y: 500, count: 2 }];
      renderer.render(world, { fps: 60, steps: 1 });
      return { fills, texts };
    };
    expect(draw(false).fills.some((f) => f.style === LOGGED_DEATH_FILL)).toBe(false);
    const { fills, texts } = draw(true);
    const logged = fills.filter((f) => f.style === LOGGED_DEATH_FILL);
    expect(logged).toHaveLength(8); // 화면 안의 × 하나(8칸)만
    expect(logged.every((f) => f.x >= 296 && f.x + f.width <= 304 && f.y >= 492 && f.y + f.height <= 500)).toBe(true);
    expect(texts).toContain('×7');
    expect(texts).not.toContain('×2');
    expect(LOGGED_DEATH_FILL).not.toBe(DEATH_MARK_FILL);
  });
});

describe('CanvasRenderer off-screen culling', () => {
  it('draws terrain only where the camera looks', () => {
    const near = { x: 100, y: 500, width: 200, height: 120 };
    const far = { x: 3000, y: 500, width: 200, height: 120 };
    const world = new World(testLevel({ width: 4000, solids: [near, far], iceFloors: [{ ...far, height: 20 }] }));
    const drawn = (r: { x: number; width: number }) => renderFills(world).some((f) => f.x === r.x && f.width === r.width);
    expect(drawn(near)).toBe(true);
    expect(drawn(far)).toBe(false);
    world.player.x = 3050; // 카메라를 먼 쪽으로
    expect(drawn(far)).toBe(true);
    expect(drawn(near)).toBe(false);
  });
});

describe('CanvasRenderer effects (shake and debris)', () => {
  const step = 1 / 60;
  const renderWith = (renderer: CanvasRenderer, canvas: HTMLCanvasElement, world: World): FillCall[] => {
    const { ctx, fills } = recordingContext();
    vi.spyOn(canvas, 'getContext').mockReturnValue(ctx);
    renderer.render(world, { fps: 60, steps: 1 });
    return fills;
  };

  it('shakes for 0.3s at most 6px, fading out', () => {
    const renderer = new CanvasRenderer(document.createElement('canvas'), () => false);
    expect(renderer.shakeOffset()).toEqual({ x: 0, y: 0 });
    renderer.shakeScreen();
    const offsets: number[] = [];
    for (let i = 0; i < 18; i++) { const o = renderer.shakeOffset(); offsets.push(Math.max(Math.abs(o.x), Math.abs(o.y))); renderer.stepEffects(step); }
    expect(Math.max(...offsets)).toBeGreaterThan(0);
    expect(Math.max(...offsets)).toBeLessThanOrEqual(SHAKE_AMPLITUDE);
    expect(renderer.shakeOffset()).toEqual({ x: 0, y: 0 }); // 18스텝 = 0.3초 뒤 끝
  });

  it('does not shake when the user prefers reduced motion', () => {
    const renderer = new CanvasRenderer(document.createElement('canvas'), () => true);
    renderer.shakeScreen();
    expect(renderer.shakeOffset()).toEqual({ x: 0, y: 0 });
  });

  it('drops debris from a vanished rect for a moment, capped in count', () => {
    const canvas = document.createElement('canvas');
    const renderer = new CanvasRenderer(canvas, () => false);
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }] }));
    renderer.addDebris({ x: 200, y: 480, width: 120, height: 20 });
    const fills = renderWith(renderer, canvas, world).filter((f) => f.style === DEBRIS_FILL);
    expect(fills.length).toBe(6);
    expect(fills.every((f) => f.x >= 190 && f.x <= 320 && f.y === 480)).toBe(true);
    for (let i = 0; i < 36; i++) renderer.stepEffects(step); // 0.6초
    expect(renderWith(renderer, canvas, world).some((f) => f.style === DEBRIS_FILL)).toBe(false);
    for (let i = 0; i < 20; i++) renderer.addDebris({ x: 200, y: 480, width: 120, height: 20 });
    expect(renderWith(renderer, canvas, world).filter((f) => f.style === DEBRIS_FILL).length).toBe(60);
  });
});

describe('CanvasRenderer ghost', () => {
  // 고스트(최고 기록 런)는 플레이어 모양의 반투명 흰 실루엣에 BEST — 보라색 따라 하는 그림자(SHADOW_FILL)와 다른 색이다.
  const draw = (ghost: CanvasRenderer['ghost']) => {
    const world = new World(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }] }));
    const canvas = document.createElement('canvas');
    const { ctx, fills, texts } = recordingContext();
    vi.spyOn(canvas, 'getContext').mockReturnValue(ctx);
    const renderer = new CanvasRenderer(canvas);
    renderer.ghost = ghost;
    renderer.render(world, { fps: 60, steps: 1 });
    return { fills, texts };
  };
  it('draws a single-colour silhouette of the player shape with a BEST tag, only when given', () => {
    expect(draw(null).fills.some((f) => f.style === GHOST_FILL)).toBe(false);
    expect(draw(null).texts).not.toContain('BEST');
    const { fills, texts } = draw({ x: 400, y: 468, facing: 1, airborne: false, moving: false });
    const ghost = fills.filter((f) => f.style === GHOST_FILL);
    expect(ghost.length).toBeGreaterThan(0);
    expect(ghost.every((f) => f.x >= 400 && f.x + f.width <= 426 && f.y >= 468 && f.y + f.height <= 500)).toBe(true); // 플레이어 크기 안
    expect(fills.filter((f) => f.x >= 400 && f.x < 426 && f.y >= 468 && f.y < 500).every((f) => f.style === GHOST_FILL)).toBe(true); // 플레이어 색이 섞이지 않는다
    expect(texts).toContain('BEST');
    expect(GHOST_FILL).not.toBe(SHADOW_FILL);
  });
});

describe('CanvasRenderer enemies off screen', () => {
  // 2026-11-28 리뷰: 적은 화면 어디에 있든 매 프레임 그려져, 장애물 코스로 적이 늘자 프레임 그리기 양이 예산(1,000)의 94%까지 찼다.
  const ground = [{ x: 0, y: 500, width: 6000, height: 120 }];
  const count = (parts: Parameters<typeof testLevel>[0]) => {
    const world = new World(testLevel({ width: 6000, solids: ground, ...parts }));
    world.player.x = 100; world.player.y = 468; world.player.grounded = true;
    return renderFills(world).length;
  };
  it('draws no part of a patrol or mirror enemy that is off screen, and still draws one on screen', () => {
    const none = count({});
    expect(count({ enemies: [{ minX: 4000, maxX: 4200, y: 472 }] })).toBe(none);
    expect(count({ mirrorEnemies: [{ minX: 4000, maxX: 4200, y: 472, jumpSpeed: 720 }] })).toBe(none);
    expect(count({ enemies: [{ minX: 400, maxX: 600, y: 472 }] })).toBeGreaterThan(none);
  });
});
