import { describe, expect, it } from 'vitest';
import { World } from '../../../src/game/world/World';
import { dt, right, runUntil, standAt, testLevel } from './fixtures';

// #37 가짜 구덩이(docs/traps-spec.md): 구덩이처럼 비어 보이는 자리(300-420)에 보이지 않는 바닥이 있고, 그 위 점프 높이(380-460)에 숨은 가시가 있다.
// 본능적으로 뛰어 넘으면 가시에 닿고, 걸어서 지나가면 가시 아래(머리 468)로 지나간다.
const pit = { floor: { x: 300, y: 500, width: 120, height: 120 }, spikes: { x: 300, y: 380, width: 120, height: 80 } };
const L = testLevel({ solids: [{ x: 0, y: 500, width: 300, height: 120 }, { x: 420, y: 500, width: 1580, height: 120 }], fakePits: [pit] });

describe('#37 fake pit', () => {
  it('lets a player walk across the hidden floor under the hidden spikes', () => {
    const world = new World(L);
    standAt(world, 200);
    let grounded = true;
    runUntil(world, right, 200, () => { grounded &&= world.player.grounded; return world.player.x > 500; });
    expect(world.deaths).toBe(0);
    expect(grounded).toBe(true); // 내내 바닥에 서 있었다
    expect(world.player.x).toBeGreaterThan(500);
  });

  it('kills a player who jumps over it on the hidden spikes; the floor and spikes are blamed', () => {
    const world = new World(L);
    standAt(world, 200);
    runUntil(world, right, 200, () => world.player.x + world.player.width >= 296);
    world.update(dt, { ...right, jumpPressed: true });
    runUntil(world, right, 200, () => world.deaths > 0 || world.player.x > 500);
    expect(world.deaths).toBe(1);
    expect(world.snapshot().deathKind).toBe('fakePit');
    expect(world.deathCause?.rect).toEqual({ x: 300, y: 380, width: 120, height: 240 });
  });

  it('catches every running jump that would carry the player over the pit', () => {
    // 오른쪽 끝 154 이하에서 뛰면 구덩이 앞에 내려 걸어서 지나간다(넘는 점프가 아님). 그 뒤로 뛴 점프는 모두 가시에 닿는다.
    for (let edge = 160; edge <= 298; edge += 2) {
      const world = new World(L);
      standAt(world, 60);
      runUntil(world, right, 300, () => world.player.x + world.player.width >= edge);
      world.update(dt, { ...right, jumpPressed: true });
      runUntil(world, right, 200, () => world.deaths > 0 || (world.player.grounded && world.player.x > 420));
      expect(world.deaths, `jump at right edge ${edge}`).toBe(1);
    }
  });
});
