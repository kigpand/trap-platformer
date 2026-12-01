import { describe, expect, it } from 'vitest';
import { BRIDGE_DOWN_TIME, BRIDGE_UP_TIME, drawbridgeRect, raisedBridgeRect, World } from '../../../src/game/world/World';
import type { Rect } from '../../../src/game/physics/AABB';
import { dt, idle, right, runUntil, standAt, testLevel } from './fixtures';

// #35 들리는 다리(docs/traps-spec.md): 구덩이(260-500, 240px — 점프로는 못 건넘) 위에 놓인 다리가 앞 트리거에 들어서면 건너편 끝을 축으로
// 세워지고, 그 뒤로 1.2초 서 있고 1.8초 놓여 있기를 반복한다. 그대로 달리면 구덩이에 빠지고, 놓이는 순간 바로 달리면 건넌다.
const bridge: Rect = { x: 260, y: 500, width: 240, height: 20 };
const trigger: Rect = { x: 180, y: 300, width: 20, height: 200 };
const L = testLevel({ solids: [{ x: 0, y: 500, width: 260, height: 120 }, { x: 500, y: 500, width: 1500, height: 120 }], drawbridges: [{ bridge, trigger }] });

describe('#35 drawbridge', () => {
  it('lies across the pit until triggered, then stands up at the far end for 1.2s and lies down for 1.8s, over and over', () => {
    const world = new World(L);
    standAt(world, 300); // 놓인 다리 위에 설 수 있다
    runUntil(world, idle, 30);
    expect(world.player.grounded).toBe(true);
    expect(world.drawbridges[0].phase).toBe('down');
    standAt(world, 160); // 오른쪽 끝(186)이 트리거에 걸친다
    world.update(dt, idle);
    expect(world.drawbridges[0].phase).toBe('up');
    expect(raisedBridgeRect(world.drawbridges[0].config)).toEqual({ x: 480, y: 280, width: 20, height: 240 });
    expect(world.dynamicSolids()).toContainEqual({ x: 480, y: 280, width: 20, height: 240 });
    expect(world.dynamicSolids()).not.toContainEqual(bridge);
    for (let cycle = 0; cycle < 3; cycle++) {
      runUntil(world, idle, Math.round(BRIDGE_UP_TIME * 60));
      expect(world.drawbridges[0].phase, `cycle ${cycle}`).toBe('lowered');
      expect(drawbridgeRect(world.drawbridges[0])).toEqual(bridge);
      runUntil(world, idle, Math.round(BRIDGE_DOWN_TIME * 60));
      expect(world.drawbridges[0].phase, `cycle ${cycle}`).toBe('up');
    }
  });

  it('drops a player who runs straight across into the pit; the bridge and trigger are blamed', () => {
    const world = new World(L);
    standAt(world, 60);
    runUntil(world, right, 200, () => world.deaths > 0);
    expect(world.deaths).toBe(1);
    expect(world.snapshot().deathKind).toBe('drawbridge');
    expect(world.deathCause?.rect).toEqual({ x: 180, y: 280, width: 320, height: 240 });
  });

  it('drops a running player from any start before the trigger, and a jump from the pit edge falls short', () => {
    for (let start = 20; start <= 150; start += 7) {
      const world = new World(L);
      standAt(world, start);
      runUntil(world, right, 200, () => world.deaths > 0 || world.player.x > 520);
      expect(world.deaths, `start ${start}`).toBe(1);
    }
    const jumper = new World(L);
    standAt(jumper, 60);
    runUntil(jumper, right, 200, () => jumper.player.x + jumper.player.width >= 258);
    jumper.update(dt, { ...right, jumpPressed: true });
    runUntil(jumper, right, 200, () => jumper.deaths > 0 || (jumper.player.grounded && jumper.player.x > 480));
    expect(jumper.deaths).toBe(1);
  });

  it('lets a player who stops after the trigger cross by running as soon as the bridge lies down', () => {
    const world = new World(L);
    standAt(world, 60);
    runUntil(world, right, 200, () => world.drawbridges[0].phase === 'up');
    runUntil(world, idle, 200, () => world.drawbridges[0].phase === 'lowered');
    expect(world.deaths).toBe(0);
    runUntil(world, right, 200, () => world.player.x > 600);
    expect(world.player.x).toBeGreaterThan(600);
    expect(world.deaths).toBe(0);
  });

  it('drops a player who waits too long after it lies down, when it stands up again', () => {
    const world = new World(L);
    standAt(world, 60);
    runUntil(world, right, 200, () => world.drawbridges[0].phase === 'up');
    runUntil(world, idle, 200, () => world.drawbridges[0].phase === 'lowered');
    runUntil(world, idle, 50); // 머뭇거린다
    runUntil(world, right, 200, () => world.deaths > 0 || world.player.x > 600);
    expect(world.deaths).toBe(1);
    expect(world.snapshot().deathKind).toBe('drawbridge');
  });

  it('waits to lie down while a falling player is where the bridge would be, so nobody gets pushed out of the pit', () => {
    // Codex 리뷰: 다리가 다시 놓이는 순간 구덩이 안에서 떨어지던 플레이어와 겹치면 충돌 처리가 플레이어를 출발 쪽으로 61px 밀어냈다.
    const world = new World(L);
    standAt(world, 160);
    world.update(dt, idle); // 다리가 선다
    runUntil(world, idle, Math.round(BRIDGE_UP_TIME * 60) - 3);
    world.player.x = 330; world.player.y = 490; world.player.vy = 60; world.player.grounded = false; // 다리 자리를 지나 떨어지는 중
    const xs: number[] = [];
    for (let i = 0; i < 60 && world.deaths === 0; i++) { world.update(dt, right); if (world.deaths === 0) xs.push(world.player.x); } // 부활 위치는 빼고
    for (let i = 1; i < xs.length; i++) expect(xs[i], `step ${i}`).toBeGreaterThanOrEqual(xs[i - 1]); // 뒤로 밀리지 않는다
    expect(world.deaths).toBe(1); // 그대로 구덩이에 떨어진다
  });

  it('lies down on time once the pit under it is clear', () => {
    const world = new World(L);
    standAt(world, 160);
    world.update(dt, idle);
    runUntil(world, idle, Math.round(BRIDGE_UP_TIME * 60));
    expect(world.drawbridges[0].phase).toBe('lowered');
  });

  it('lies down again after a death', () => {
    const world = new World(L);
    standAt(world, 60);
    runUntil(world, right, 200, () => world.deaths > 0);
    expect(world.drawbridges[0].phase).toBe('down');
  });
});
