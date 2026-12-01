import { describe, expect, it } from 'vitest';
import { World } from '../../../src/game/world/World';
import { SPEED } from '../../../src/game/entities/Player';
import { dt, idle, right, runUntil, standAt, testLevel } from './fixtures';

// #36 숨은 컨베이어 바닥(docs/traps-spec.md): 구덩이(300-400) 너머 바닥처럼 보이는 벨트(400-600)가 왼쪽으로 330px/s로 민다 — 달리기(210)보다
// 빨라 →를 눌러도 뒤로 밀려 구덩이에 빠진다. 착지하자마자 연달아 뛰면(공중에서는 밀지 않음) 건넌다.
const belt = { rect: { x: 400, y: 500, width: 200, height: 20 }, speed: -330 };
const L = testLevel({ solids: [{ x: 0, y: 500, width: 300, height: 120 }, { x: 400, y: 500, width: 1600, height: 120 }], hiddenConveyors: [belt] });
const jumpRight = { ...right, jumpPressed: true };

describe('#36 hidden conveyor floor', () => {
  it('pushes a player standing on it like a visible belt, faster than running', () => {
    const world = new World(L);
    standAt(world, 500);
    world.update(dt, idle);
    expect(world.player.vx).toBe(-330);
    world.update(dt, right);
    expect(world.player.vx).toBe(SPEED - 330); // →를 눌러도 뒤로
    standAt(world, 700); // 벨트 밖 바닥은 평범하다
    world.update(dt, right);
    expect(world.player.vx).toBe(SPEED);
  });

  it('pushes a player who jumps the pit and keeps running back into it; the belt is blamed', () => {
    const world = new World(L);
    standAt(world, 100);
    runUntil(world, right, 200, () => world.player.x + world.player.width >= 296);
    world.update(dt, jumpRight);
    runUntil(world, right, 300, () => world.deaths > 0 || world.player.x > 650);
    expect(world.deaths).toBe(1);
    expect(world.snapshot().deathKind).toBe('hiddenConveyor');
    expect(world.deathCause?.rect).toEqual(belt.rect);
  });

  it('is crossed by jumping again as soon as the player lands on it', () => {
    const world = new World(L);
    standAt(world, 100);
    runUntil(world, right, 200, () => world.player.x + world.player.width >= 296);
    world.update(dt, jumpRight);
    for (let i = 0; i < 300 && world.deaths === 0 && world.player.x <= 650; i++) world.update(dt, jumpRight); // 점프를 계속 눌러 착지할 때마다 뛴다
    expect(world.deaths).toBe(0);
    expect(world.player.x).toBeGreaterThan(650);
  });

  it('applies only the belt under the player centre where a visible and a hidden belt meet', () => {
    // Codex 리뷰: 두 벨트의 경계에 걸치면 두 속도가 더해졌다(210 + 90 − 330).
    const meet = testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], conveyors: [{ rect: { x: 300, y: 500, width: 200, height: 20 }, speed: 90 }], hiddenConveyors: [{ rect: { x: 500, y: 500, width: 200, height: 20 }, speed: -330 }] });
    const world = new World(meet);
    standAt(world, 480); // 가운데 493 — 보이는 벨트
    world.update(dt, right);
    expect(world.player.vx).toBe(SPEED + 90);
    standAt(world, 490); // 가운데 503 — 숨은 벨트
    world.update(dt, right);
    expect(world.player.vx).toBe(SPEED - 330);
  });
});
