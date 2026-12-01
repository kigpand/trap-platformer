import { describe, expect, it } from 'vitest';
import { SHUTTER_CLOSED_TIME, SHUTTER_DROP_SPEED, SHUTTER_RISE_SPEED, shutterRect, World } from '../../../src/game/world/World';
import type { Rect } from '../../../src/game/physics/AABB';
import { dt, idle, right, runUntil, standAt, testLevel } from './fixtures';

// #34 내려오는 셔터 문(docs/traps-spec.md): 통로 위에 걸린 문(아랫면 420 — 바닥까지 80px 틈)이 트리거에 들어서면 빠르게 닫혔다가
// 1초 뒤 다시 올라간다. 달려 들어가면 깔리고, 문 앞에서 기다리면 지나간다.
const flat = { x: 0, y: 500, width: 2000, height: 120 };
const door: Rect = { x: 600, y: 0, width: 40, height: 420 };
// 트리거는 문 바로 앞(576-590): 달리던 플레이어는 닫히는 동안 문 아래로 들어가 깔리고, 트리거에서 멈추면 문에 닿지 않는다.
const trigger: Rect = { x: 576, y: 300, width: 14, height: 200 };
const L = testLevel({ solids: [flat], shutterDoors: [{ door, trigger, floorY: 500 }] });

describe('#34 shutter door', () => {
  it('leaves an 80px gap until triggered, then closes fast, stays shut for 1s and rises back to stay open', () => {
    const world = new World(L);
    standAt(world, 450);
    runUntil(world, idle, 30);
    expect(world.shutterDoors[0]).toMatchObject({ phase: 'open', y: 0 });
    standAt(world, 555); // 오른쪽 끝(581)이 트리거에 걸치고 문(600)에는 닿지 않는다
    world.update(dt, idle);
    expect(world.shutterDoors[0].phase).toBe('closing');
    runUntil(world, idle, Math.ceil(80 / SHUTTER_DROP_SPEED * 60));
    expect(world.shutterDoors[0]).toMatchObject({ phase: 'closed', y: 80 });
    expect(world.dynamicSolids()).toContainEqual({ ...door, y: 80 }); // 바닥까지 막는 벽
    runUntil(world, idle, Math.round(SHUTTER_CLOSED_TIME * 60) + 1);
    expect(world.shutterDoors[0].phase).toBe('opening');
    runUntil(world, idle, Math.ceil(80 / SHUTTER_RISE_SPEED * 60) + 1);
    expect(world.shutterDoors[0]).toMatchObject({ phase: 'done', y: 0 });
    runUntil(world, idle, 120);
    expect(world.shutterDoors[0]).toMatchObject({ phase: 'done', y: 0 }); // 그 목숨 동안은 다시 닫히지 않는다
    expect(world.deaths).toBe(0);
  });

  it('crushes a player who runs straight in; the door column and trigger are blamed', () => {
    const world = new World(L);
    standAt(world, 400);
    runUntil(world, right, 120, () => world.deaths > 0);
    expect(world.deaths).toBe(1);
    expect(world.snapshot().deathKind).toBe('shutterDoor');
    expect(world.deathCause?.rect).toEqual({ x: 576, y: 0, width: 64, height: 500 });
  });

  it('crushes a running player from any start before the trigger (no lucky timing slips through)', () => {
    for (let start = 300; start <= 520; start += 7) {
      const world = new World(L);
      standAt(world, start);
      runUntil(world, right, 150, () => world.deaths > 0 || world.player.x > 700);
      expect(world.deaths, `start ${start}`).toBe(1);
    }
  });

  it('lets a player who waits at the door pass once it rises, and blocks them while it is shut', () => {
    const world = new World(L);
    standAt(world, 555);
    runUntil(world, idle, 30, () => world.shutterDoors[0].phase === 'closed');
    expect(world.shutterDoors[0].phase).toBe('closed');
    runUntil(world, right, 40); // 닫힌 문에 막힌다
    expect(world.player.x + world.player.width).toBeLessThanOrEqual(600);
    expect(world.deaths).toBe(0);
    runUntil(world, idle, 120, () => world.shutterDoors[0].phase === 'done');
    runUntil(world, right, 120, () => world.player.x > 700);
    expect(world.player.x).toBeGreaterThan(700);
    expect(world.deaths).toBe(0);
  });

  it('lets a player who keeps pushing against the shut door slip under as it rises, without dying', () => {
    const world = new World(L);
    standAt(world, 555);
    runUntil(world, idle, 30, () => world.shutterDoors[0].phase === 'closed');
    runUntil(world, right, 200, () => world.player.x > 700 || world.deaths > 0);
    expect(world.deaths).toBe(0);
    expect(world.player.x).toBeGreaterThan(700);
  });

  it('hangs open again after a death', () => {
    const world = new World(L);
    standAt(world, 400);
    runUntil(world, right, 120, () => world.deaths > 0);
    expect(world.shutterDoors[0]).toMatchObject({ phase: 'open', y: 0 });
    expect(shutterRect(world.shutterDoors[0])).toEqual(door);
  });
});
