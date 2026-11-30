// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameController, SPLIT_SHOW_SECONDS, type HudSnapshot } from '../../../src/game/core/GameController';
import { loadSplits, splitKey } from '../../../src/game/core/splitStore';
import { CanvasRenderer } from '../../../src/game/rendering/CanvasRenderer';
import { testLevel } from '../world/fixtures';

// 체크포인트 구간 기록(docs/game-design.md "기록"): 스폰에서 오른쪽으로 달리면 체크포인트 둘을 지나 목표에 닿는 시험용 레벨 — 실제로 달린다.
const cp = (x: number) => ({ zone: { x, y: 400, width: 20, height: 100 }, respawnX: x, respawnY: 468 });
const level = testLevel({ spawn: { x: 65, y: 468 }, solids: [{ x: 0, y: 500, width: 2000, height: 120 }], checkpoints: [cp(200), cp(400)], goal: { x: 600, y: 440, width: 40, height: 60 } });
const splitKeyOf = (): string => splitKey(level, 0);
const levels = [level, testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }] })];

describe('GameController checkpoint splits', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  function start() {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.push(cb); return callbacks.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(CanvasRenderer.prototype, 'render').mockImplementation(() => {});
    const snapshots: HudSnapshot[] = [];
    const controller = new GameController(document.createElement('canvas'), (s) => snapshots.push(s), (e) => { throw e; }, levels);
    controller.start();
    let now = 0;
    for (const cb of callbacks.splice(0)) cb(now);
    const last = () => snapshots[snapshots.length - 1];
    const step = (n = 1): void => { for (let i = 0; i < n; i++) { now += 1000 / 60; for (const cb of callbacks.splice(0)) cb(now); } };
    const key = (code: string, down: boolean): void => { window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code })); };
    // 오른쪽으로 달려 목표까지. 지나는 동안 HUD 구간 알림을 모아 둔다.
    const runToGoal = (delaySteps = 0): HudSnapshot['split'][] => {
      step(delaySteps);
      key('ArrowRight', true);
      const seen: HudSnapshot['split'][] = [];
      for (let i = 0; i < 400 && !last().cleared; i++) { step(); const s = last().split; if (s && !seen.some((x) => x?.segment === s.segment)) seen.push(s); }
      key('ArrowRight', false);
      expect(last().cleared).toBe(true);
      return seen;
    };
    return { controller, step, key, runToGoal, last };
  }

  it('shows each segment on reaching its checkpoint, then saves every segment on the first real clear', () => {
    const { controller, runToGoal, last } = start();
    const seen = runToGoal();
    expect(seen.map((s) => [s?.segment, s?.delta])).toEqual([[1, null], [2, null]]); // 첫 기록
    expect(seen[1]?.time).toBeGreaterThan(0.5); // 200px를 달린 시간(약 0.95초)
    expect(last().split).toBeNull(); // 클리어 창이 대신한다
    const stored = loadSplits(level, 0);
    expect(stored.every((t) => t !== null && t > 0)).toBe(true);
    const sum = stored.reduce<number>((a, t) => a + (t ?? 0), 0);
    expect(last().splitSummary).toEqual({ improved: 3, sumOfBest: sum });
    expect(sum).toBeCloseTo(last().time, 0);
    controller.dispose();
  });

  it('compares with the stored best: a slower start is slower only in the first segment, and nothing is saved', () => {
    const a = start();
    a.runToGoal();
    const before = loadSplits(level, 0);
    a.controller.restart();
    const seen = a.runToGoal(30); // 0.5초 늦게 출발
    expect(seen[0]?.delta).toBeCloseTo(0.5, 1);
    expect(seen[1]?.delta).toBeCloseTo(0, 5);
    expect(a.last().splitSummary?.improved).toBe(0);
    expect(loadSplits(level, 0)).toEqual(before);
    a.controller.dispose();
  });

  it('takes a faster segment saved by another tab before comparing, and keeps it when saving', () => {
    const a = start();
    a.runToGoal();
    const mine = loadSplits(level, 0);
    a.controller.dispose();
    localStorage.clear();
    const b = start(); // 아직 구간 기록이 없는 탭
    localStorage.setItem(splitKeyOf(), JSON.stringify([0.1, null, null])); // 그사이 다른 탭이 저장
    b.runToGoal();
    expect(b.last().splitSummary?.improved).toBe(2);
    expect(loadSplits(level, 0)).toEqual([0.1, mine[1], mine[2]]);
    b.controller.dispose();
  });

  it('does not count a checkpoint again when the player goes back to it', () => {
    const { controller, step, key, last } = start();
    key('ArrowRight', true);
    for (let i = 0; i < 200 && last().split?.segment !== 2; i++) step();
    step(5);
    key('ArrowRight', false);
    key('ArrowLeft', true);
    const seen: number[] = [];
    for (let i = 0; i < 80; i++) { step(); const s = last().split; if (s) seen.push(s.segment); }
    key('ArrowLeft', false);
    expect(seen).not.toContain(1); // 체크포인트 1을 다시 저장해도(되돌아감) 구간 1을 다시 재지 않는다
    controller.dispose();
  });

  it('hides the notice after a few seconds of run time and forgets the run on restart', () => {
    const { controller, step, key, last } = start();
    key('ArrowRight', true);
    for (let i = 0; i < 200 && !last().split; i++) step();
    key('ArrowRight', false);
    expect(last().split?.segment).toBe(1);
    step(Math.round(SPLIT_SHOW_SECONDS * 60) - 2);
    expect(last().split).not.toBeNull();
    step(10);
    expect(last().split).toBeNull();
    controller.restart();
    const seen = (() => { key('ArrowRight', true); for (let i = 0; i < 200 && !last().split; i++) step(); key('ArrowRight', false); return last().split; })();
    expect(seen?.segment).toBe(1); // 새 런에서 다시 첫 체크포인트부터 잰다
    controller.dispose();
  });

  it('makes a fake clear (#14) mid-level look like a full clear: the last checkpoint to the flag counts as the final segment, and nothing is saved', () => {
    const fake = testLevel({
      spawn: { x: 65, y: 468 }, solids: [{ x: 0, y: 500, width: 280, height: 120 }, { x: 360, y: 500, width: 1640, height: 120 }],
      checkpoints: [cp(150), cp(500)], goal: { x: 900, y: 440, width: 40, height: 60 },
      fakeGoals: [{ flag: { x: 300, y: 440, width: 40, height: 60 }, floor: [{ x: 280, y: 500, width: 80, height: 120 }] }],
    });
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.push(cb); return callbacks.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(CanvasRenderer.prototype, 'render').mockImplementation(() => {});
    const snapshots: HudSnapshot[] = [];
    const controller = new GameController(document.createElement('canvas'), (s) => snapshots.push(s), (e) => { throw e; }, [fake]);
    controller.start();
    let now = 0;
    for (const cb of callbacks.splice(0)) cb(now);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
    for (let i = 0; i < 200 && !snapshots[snapshots.length - 1].cleared; i++) { now += 1000 / 60; for (const cb of callbacks.splice(0)) cb(now); }
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));
    const last = snapshots[snapshots.length - 1];
    expect(last.cleared).toBe(true);
    expect(last.splitSummary?.improved).toBe(2); // 구간 1 + 체크포인트 1 → 가짜 깃발
    expect(last.splitSummary?.sumOfBest).toBeCloseTo(last.time, 0); // 진짜 클리어처럼 합이 이번 런 시간과 맞는다
    expect(Object.keys(localStorage).some((k) => k.startsWith('trap-runner:splits:'))).toBe(false);
    controller.dispose();
  });

  it('lists in the pause window only segments with a time this run or a saved best, with the sum once every segment has a best', () => {
    const { controller, step, key, last, runToGoal } = start();
    expect(last().splitTable).toBeNull(); // 정지 중에만
    controller.togglePause();
    expect(last().splitTable).toEqual({ rows: [], sumOfBest: null }); // 아직 아무 구간도 — 기록 없는 구간은 늘어놓지 않는다
    controller.togglePause();
    key('ArrowRight', true);
    for (let i = 0; i < 200 && !last().split; i++) step();
    key('ArrowRight', false);
    const first = last().split?.time ?? 0;
    controller.togglePause();
    expect(last().splitTable).toEqual({ rows: [{ segment: 1, run: first, best: null }], sumOfBest: null }); // 이번 런에서 지난 구간만(전체 수가 드러나지 않음)
    controller.togglePause();
    controller.restart();
    runToGoal();
    const best = loadSplits(level, 0);
    controller.restart();
    controller.togglePause();
    expect(last().splitTable?.rows).toEqual(best.map((b, k) => ({ segment: k + 1, run: null, best: b })));
    expect(last().splitTable?.sumOfBest).toBeCloseTo(best.reduce<number>((a, t) => a + (t ?? 0), 0), 6);
    controller.dispose();
  });

  it('merges segments another tab saved into the pause table', () => {
    const { controller, last } = start();
    localStorage.setItem(splitKeyOf(), JSON.stringify([0.5, null, 2]));
    window.dispatchEvent(new StorageEvent('storage', { key: splitKeyOf() }));
    controller.togglePause();
    expect(last().splitTable?.rows).toEqual([{ segment: 1, run: null, best: 0.5 }, { segment: 3, run: null, best: 2 }]);
    controller.dispose();
  });
});
