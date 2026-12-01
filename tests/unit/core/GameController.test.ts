// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameController, mergeBest, type HudSnapshot } from '../../../src/game/core/GameController';
import { World, type DeathCauseKind } from '../../../src/game/world/World';
import { SoundPlayer } from '../../../src/game/audio/SoundPlayer';
import { CanvasRenderer } from '../../../src/game/rendering/CanvasRenderer';
import { deathLogKey } from '../../../src/game/core/deathLogStore';
import { testLevel } from '../world/fixtures';

describe('mergeBest', () => {
  it('takes the first clear as the best record', () => {
    expect(mergeBest(null, { time: 20, deaths: 3 })).toEqual({ best: { time: 20, deaths: 3 }, improved: true });
  });

  it('improves time and fewest deaths independently, since they can come from different runs', () => {
    const best = { time: 20, deaths: 3 };
    expect(mergeBest(best, { time: 15, deaths: 5 })).toEqual({ best: { time: 15, deaths: 3 }, improved: true });
    expect(mergeBest(best, { time: 25, deaths: 1 })).toEqual({ best: { time: 20, deaths: 1 }, improved: true });
  });

  it('reports no improvement when the run ties or is worse on both', () => {
    expect(mergeBest({ time: 20, deaths: 3 }, { time: 20, deaths: 3 })).toEqual({ best: { time: 20, deaths: 3 }, improved: false });
    expect(mergeBest({ time: 20, deaths: 3 }, { time: 30, deaths: 4 })).toEqual({ best: { time: 20, deaths: 3 }, improved: false });
  });
});

describe('GameController best record', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  // RAF를 수동으로 실행해 고정 스텝 하나를 결정적으로 돌린다(GameLoop.test.ts와 같은 방식).
  function startWithManualFrames(): { controller: GameController; snapshots: HudSnapshot[]; fire: (now: number) => void } {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.push(cb); return callbacks.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const snapshots: HudSnapshot[] = [];
    const controller = new GameController(document.createElement('canvas'), (s) => snapshots.push(s), (e) => { throw e; });
    controller.start();
    const fire = (now: number): void => { for (const cb of callbacks.splice(0)) cb(now); };
    return { controller, snapshots, fire };
  }

  it('saves the run as the best record on clear and flags it as new; manual restart clears the flag', () => {
    vi.spyOn(World.prototype, 'drainEvents').mockReturnValueOnce(['clear']);
    const { controller, snapshots, fire } = startWithManualFrames();
    fire(0);
    fire(1000 / 60); // 고정 스텝 1회 → drainEvents가 'clear'를 돌려준다
    const last = snapshots[snapshots.length - 1];
    expect(last.best).toEqual({ time: 0, deaths: 0 });
    expect(last.newRecord).toBe(true);
    expect(JSON.parse(localStorage.getItem('trap-runner:best:v2:1') ?? 'null')).toEqual({ time: 0, deaths: 0 });
    controller.restart();
    expect(snapshots[snapshots.length - 1].newRecord).toBe(false);
    controller.dispose();
  });

  it('starts level 1 records afresh after the map expansion: the old key is no longer read', () => {
    // 맵 3배 확장으로 레벨 1이 길어져 예전(4,000px) 기록은 깰 수 없다 — 새 키(trap-runner:best:v2:1)로 새로 시작한다.
    localStorage.setItem('trap-runner:best', JSON.stringify({ time: 1, deaths: 0 }));
    const { controller, snapshots, fire } = startWithManualFrames();
    fire(0);
    expect(snapshots[snapshots.length - 1].best).toBeNull();
    controller.dispose();
  });

  it('merges a best record saved by another tab as soon as it arrives', () => {
    // 백로그: 예전엔 이 탭에서 클리어할 때만 다른 탭의 기록이 합쳐졌다. storage 이벤트로 바로 BEST 표시에 반영한다.
    localStorage.setItem('trap-runner:best:v2:1', JSON.stringify({ time: 10, deaths: 3 }));
    const { controller, snapshots, fire } = startWithManualFrames();
    fire(0);
    expect(snapshots[snapshots.length - 1].best).toEqual({ time: 10, deaths: 3 });
    localStorage.setItem('trap-runner:best:v2:1', JSON.stringify({ time: 20, deaths: 1 })); // 다른 탭: 더 느리지만 덜 죽음
    window.dispatchEvent(new StorageEvent('storage', { key: 'trap-runner:best:v2:1' }));
    expect(snapshots[snapshots.length - 1].best).toEqual({ time: 10, deaths: 1 }); // 시간·사망 수를 따로 합친다
    expect(snapshots[snapshots.length - 1].bests[0]).toEqual({ time: 10, deaths: 1 });
    expect(snapshots[snapshots.length - 1].newRecord).toBe(false); // 이 탭의 클리어가 아니다
    controller.dispose();
  });

  it('ignores storage events for other keys and broken records, and stops listening after dispose', () => {
    const { controller, snapshots, fire } = startWithManualFrames();
    fire(0);
    const count = snapshots.length;
    localStorage.setItem('trap-runner:muted', '1');
    window.dispatchEvent(new StorageEvent('storage', { key: 'trap-runner:muted' }));
    localStorage.setItem('trap-runner:best:v2:2', '{not json');
    window.dispatchEvent(new StorageEvent('storage', { key: 'trap-runner:best:v2:2' }));
    expect(snapshots.length).toBe(count);
    expect(snapshots[snapshots.length - 1].bests[1]).toBeNull();
    controller.dispose();
    localStorage.setItem('trap-runner:best:v2:1', JSON.stringify({ time: 5, deaths: 0 }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'trap-runner:best:v2:1' }));
    expect(snapshots.length).toBe(count); // 정리된 뒤에는 듣지 않는다
  });

  it('plays trap sounds only within hearing of the camera', () => {
    // 화면 밖 소리 규칙: 스폰(65) 근처의 화살은 들리고, 한참 앞(멀리 떨어진) 천장 착지는 들리지 않는다.
    const play = vi.spyOn(SoundPlayer.prototype, 'play');
    vi.spyOn(World.prototype, 'drainTrapEvents').mockReturnValueOnce([
      { kind: 'arrow', rect: { x: 1200, y: 450, width: 30, height: 6 } },
      { kind: 'slam', rect: { x: 5000, y: 460, width: 40, height: 40 } },
    ]);
    const { controller, fire } = startWithManualFrames();
    fire(0);
    fire(1000 / 60);
    expect(play).toHaveBeenCalledWith('arrow');
    expect(play).not.toHaveBeenCalledWith('slam');
    controller.dispose();
  });

  it('shakes on crush deaths and on-screen slams, and drops debris where something collapsed', () => {
    const shake = vi.spyOn(CanvasRenderer.prototype, 'shakeScreen');
    const debris = vi.spyOn(CanvasRenderer.prototype, 'addDebris');
    const collapsed = { x: 300, y: 500, width: 80, height: 120 };
    vi.spyOn(World.prototype, 'drainTrapEvents').mockReturnValueOnce([
      { kind: 'collapse', rect: collapsed },
      { kind: 'slam', rect: { x: 5000, y: 460, width: 40, height: 40 } }, // 화면 밖 착지는 흔들지 않는다
    ]);
    const { controller, fire } = startWithManualFrames();
    fire(0);
    fire(1000 / 60);
    expect(debris).toHaveBeenCalledWith(collapsed);
    expect(shake).not.toHaveBeenCalled();
    vi.spyOn(World.prototype, 'drainTrapEvents').mockReturnValueOnce([{ kind: 'slam', rect: { x: 200, y: 460, width: 40, height: 40 } }]);
    fire(2000 / 60);
    expect(shake).toHaveBeenCalledTimes(1);
    vi.spyOn(World.prototype, 'drainEvents').mockReturnValueOnce(['death']);
    vi.spyOn(World.prototype, 'snapshot').mockReturnValue({
      x: 0, y: 0, grounded: true, deaths: 1, cleared: false, checkpoint: false, time: 0, runDeaths: 1, deathKind: 'boulder', deathRepeat: 0, runDeathsByKind: { boulder: 1 },
    });
    fire(3100 / 60); // 경계에 딱 맞춘 프레임은 누적 오차로 스텝을 건너뛸 수 있어 조금 더 넘긴다
    expect(shake).toHaveBeenCalledTimes(2);
    controller.dispose();
  });

  it('does not overwrite a better stored record', () => {
    localStorage.setItem('trap-runner:best:v2:1', JSON.stringify({ time: 0, deaths: 0 }));
    vi.spyOn(World.prototype, 'drainEvents').mockReturnValueOnce(['clear']);
    vi.spyOn(World.prototype, 'snapshot').mockReturnValue({
      x: 0, y: 0, grounded: true, deaths: 4, cleared: true, checkpoint: false, time: 30, runDeaths: 4, deathKind: null, deathRepeat: 0, runDeathsByKind: {},
    });
    const { controller, snapshots, fire } = startWithManualFrames();
    fire(0);
    fire(1000 / 60);
    expect(snapshots[snapshots.length - 1].newRecord).toBe(false);
    expect(JSON.parse(localStorage.getItem('trap-runner:best:v2:1') ?? 'null')).toEqual({ time: 0, deaths: 0 });
    controller.dispose();
  });

  it('does not overwrite a better record saved by another tab after this one started', () => {
    // 코덱스 리뷰: 시작 시 한 번 읽은 기록만 비교해서, 먼저 열어 둔 B 탭이 A 탭의 더 좋은 기록
    // (10초·0회)을 모른 채 20초·3회로 덮어쓰고 NEW RECORD!를 띄웠다.
    const frames = new Map<number, FrameRequestCallback>();
    let nextId = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++nextId, cb); return nextId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
    const fire = (now: number): void => { const pending = [...frames.values()]; frames.clear(); for (const cb of pending) cb(now); };
    let run = { time: 10, runDeaths: 0 };
    vi.spyOn(World.prototype, 'snapshot').mockImplementation(() => ({
      x: 0, y: 0, grounded: true, deaths: run.runDeaths, cleared: true, checkpoint: false, deathKind: null, deathRepeat: 0, runDeathsByKind: {}, ...run,
    }));
    const drain = vi.spyOn(World.prototype, 'drainEvents');
    const snapshotsB: HudSnapshot[] = [];
    const tabB = new GameController(document.createElement('canvas'), (s) => snapshotsB.push(s), (e) => { throw e; }); // 기록 없음으로 시작

    const tabA = new GameController(document.createElement('canvas'), () => {}, (e) => { throw e; });
    drain.mockReturnValueOnce(['clear']);
    tabA.start(); fire(0); fire(1000 / 60);
    tabA.dispose();
    expect(JSON.parse(localStorage.getItem('trap-runner:best:v2:1') ?? 'null')).toEqual({ time: 10, deaths: 0 });

    run = { time: 20, runDeaths: 3 };
    drain.mockReturnValueOnce(['clear']);
    tabB.start(); fire(2000); fire(2000 + 1000 / 60);
    expect(JSON.parse(localStorage.getItem('trap-runner:best:v2:1') ?? 'null')).toEqual({ time: 10, deaths: 0 });
    const last = snapshotsB[snapshotsB.length - 1];
    expect(last.newRecord).toBe(false);
    expect(last.best).toEqual({ time: 10, deaths: 0 }); // 다른 탭의 기록이 이 탭 HUD에도 반영된다
    tabB.dispose();
  });
});

describe('GameController tab visibility', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('stops the background music immediately when the tab is hidden, without waiting for another frame', () => {
    // 코덱스 리뷰: 음악 중단이 다음 고정 스텝의 updateMusic 호출에만 의존해서, 숨겨진 탭에서 RAF가
    // 멈추면 이미 예약된 음악이 페이드아웃되지 않고 끝까지 재생됐다.
    vi.stubGlobal('requestAnimationFrame', () => 1); // 프레임을 한 번도 실행하지 않는다
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const updateMusic = vi.spyOn(SoundPlayer.prototype, 'updateMusic');
    const snapshots: HudSnapshot[] = [];
    const controller = new GameController(document.createElement('canvas'), (s) => snapshots.push(s), (e) => { throw e; });
    controller.start();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
      expect(updateMusic).toHaveBeenCalledWith(false);
      expect(snapshots[snapshots.length - 1].paused).toBe(true);
    } finally {
      controller.dispose();
      Reflect.deleteProperty(document, 'hidden'); // 인스턴스에 정의한 값을 지워 프로토타입의 기본값으로 되돌린다
    }
  });
});


describe('GameController debug HUD', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  it('leaves the player position out of the HUD snapshot unless B is on, so running alone does not republish it', () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.push(cb); return callbacks.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    // 시간은 그대로 두고 좌표만 매 스텝 바뀌는 "달리는 중"을 흉내 낸다.
    let x = 0;
    vi.spyOn(World.prototype, 'snapshot').mockImplementation(() => ({
      x: x++, y: 468, grounded: true, deaths: 0, cleared: false, checkpoint: false, time: 0, runDeaths: 0, deathKind: null, deathRepeat: 0, runDeathsByKind: {},
    }));
    const snapshots: HudSnapshot[] = [];
    const controller = new GameController(document.createElement('canvas'), (s) => snapshots.push(s), (e) => { throw e; });
    controller.start();
    let frame = 0;
    const step = (): void => { frame++; for (const cb of callbacks.splice(0)) cb(frame * 20); };
    for (let i = 0; i < 5; i++) step();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].debugPlayer).toBeNull();
    expect(snapshots[0]).not.toHaveProperty('x');

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB' }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyB' }));
    step();
    const shown = snapshots.length;
    expect(snapshots[shown - 1].debugPlayer).toMatchObject({ y: 468, grounded: true });
    step();
    expect(snapshots).toHaveLength(shown + 1); // 켜 두면 좌표가 바뀔 때마다 다시 알린다
    controller.dispose();
  });
});

describe('GameController level progression', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  // RAF를 수동으로 돌리고, "클리어"는 World.update를 대신해 cleared를 세우고 'clear' 이벤트를 한 번 내보내 흉내 낸다
  // (실제 레벨 완주는 World 테스트의 자동 플레이가 검증한다).
  function setup() {
    let frame = 0;
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.push(cb); return callbacks.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const snapshots: HudSnapshot[] = [];
    const controller = new GameController(document.createElement('canvas'), (s) => snapshots.push(s), (e) => { throw e; });
    controller.start();
    // 1000/60ms씩 넘기면 부동소수 오차로 고정 스텝 하나에 못 미칠 수 있어, 20ms씩 넘겨 매 프레임 최소 한 스텝이 돌게 한다.
    const step = (): void => { frame++; for (const cb of callbacks.splice(0)) cb(frame * 20); };
    step(); // 첫 프레임은 기준 시각만 세운다
    const clearCurrentLevel = (): void => {
      const update = vi.spyOn(World.prototype, 'update').mockImplementationOnce(function (this: World) { this.cleared = true; });
      vi.spyOn(World.prototype, 'drainEvents').mockReturnValueOnce(['clear']);
      step();
      update.mockRestore();
    };
    const last = (): HudSnapshot => snapshots[snapshots.length - 1];
    return { controller, step, clearCurrentLevel, last };
  }

  it('starts at level 1 of all levels and ignores "next level" before the level is cleared', () => {
    const { controller, last } = setup();
    expect(last().level).toBe(1);
    expect(last().levelCount).toBeGreaterThanOrEqual(2);
    controller.nextLevel();
    expect(last().level).toBe(1);
    controller.dispose();
  });

  it('moves to the next level after a clear with a fresh run, and saves each level\'s record under its own key', () => {
    const { controller, clearCurrentLevel, last } = setup();
    clearCurrentLevel();
    expect(last().cleared).toBe(true);
    expect(localStorage.getItem('trap-runner:best:v2:1')).not.toBeNull(); // 레벨 1은 맵 확장 뒤의 새 키
    controller.nextLevel();
    expect(last().level).toBe(2);
    expect(last().cleared).toBe(false);
    expect(last().time).toBe(0);
    expect(last().newRecord).toBe(false);
    expect(last().best).toBeNull(); // 레벨 2는 아직 기록 없음
    clearCurrentLevel();
    expect(localStorage.getItem('trap-runner:best:v2:2')).not.toBeNull(); // 레벨 2도 맵 확장 뒤의 새 키
    expect(last().bests.slice(0, 2).every((b) => b !== null)).toBe(true); // 클리어한 레벨 1·2의 기록이 완료 화면용 목록에 있다
    controller.dispose();
  });

  it('saves the last level\'s record under its own key and marks the final clear before wrapping', () => {
    // 코덱스 리뷰: 레벨이 3개가 된 뒤에도 마지막 레벨의 기록 키와 완료 상태를 검증하는 테스트가 없었다.
    const { controller, clearCurrentLevel, last } = setup();
    const count = last().levelCount;
    for (let i = 1; i < count; i++) { clearCurrentLevel(); controller.nextLevel(); }
    expect(last().level).toBe(count);
    clearCurrentLevel();
    expect(last().cleared).toBe(true);
    expect(last().level).toBe(last().levelCount); // 완료 화면 조건(App: cleared && level === levelCount)
    expect(localStorage.getItem(`trap-runner:best:v2:${count}`)).not.toBeNull();
    expect(last().bests).toHaveLength(count);
    expect(last().bests.every((b) => b !== null)).toBe(true); // 완료 화면에 모든 레벨 기록이 있다
    controller.dispose();
  });

  it('plays level 4 after level 3, and only level 4 ends the run with the completion screen', () => {
    // 레벨 4 추가(docs/history.md "레벨 4"): 레벨 3 클리어는 더 이상 완료 화면이 아니고, 레벨 4 기록은 v2:4 키에 저장한다.
    const { controller, clearCurrentLevel, last } = setup();
    expect(last().levelCount).toBe(4);
    for (let i = 1; i < 3; i++) { clearCurrentLevel(); controller.nextLevel(); }
    clearCurrentLevel();
    expect(last().level).toBe(3);
    expect(last().level === last().levelCount).toBe(false); // 레벨 3 클리어는 완료 화면 조건이 아니다
    controller.nextLevel();
    expect(last().level).toBe(4);
    clearCurrentLevel();
    expect(last().level === last().levelCount && last().cleared).toBe(true);
    expect(localStorage.getItem('trap-runner:best:v2:4')).not.toBeNull();
    controller.dispose();
  });

  it('keeps each cleared level\'s deaths by cause for the completion screen, and starts a new play-through from level 1', () => {
    const { controller, step, last } = setup();
    // 클리어 직전 그 레벨에서 kinds대로 죽은 것처럼 만든다('fall'은 원인 없는 낙사).
    const clearAfter = (kinds: readonly (DeathCauseKind | 'fall')[]): void => {
      const update = vi.spyOn(World.prototype, 'update').mockImplementationOnce(function (this: World) {
        for (const kind of kinds) this.reset(true, kind === 'fall' ? null : { rect: { x: 0, y: 0, width: 1, height: 1 }, kind });
        this.cleared = true;
      });
      vi.spyOn(World.prototype, 'drainEvents').mockReturnValueOnce(['clear']);
      step();
      update.mockRestore();
    };
    expect(last().levelDeaths).toEqual([null, null, null, null]); // 클리어 전에는 지금 레벨도 비어 있다
    clearAfter(['hazard', 'hazard']);
    expect(last().levelDeaths[0]).toEqual({ hazard: 2 }); // 클리어 화면에서는 지금 레벨이 바로 보인다
    controller.nextLevel();
    clearAfter([]);
    controller.nextLevel();
    clearAfter(['shadow']);
    controller.nextLevel();
    expect(last().levelDeaths).toEqual([{ hazard: 2 }, {}, { shadow: 1 }, null]);
    clearAfter(['fall']);
    expect(last().levelDeaths).toEqual([{ hazard: 2 }, {}, { shadow: 1 }, { fall: 1 }]);
    controller.nextLevel(); // 완료 화면에서 레벨 1로 — 새 판
    expect(last().level).toBe(1);
    expect(last().levelDeaths).toEqual([null, null, null, null]);
    controller.dispose();
  });

  it('shows the current level\'s deaths during a fake clear too (#14), like a real clear', () => {
    const { step, last, controller } = setup();
    // 가짜 클리어: World.cleared는 거짓이지만 스냅샷은 클리어로 보인다.
    const original = World.prototype.snapshot;
    vi.spyOn(World.prototype, 'snapshot').mockImplementation(function (this: World) {
      return { ...original.call(this), cleared: true, runDeathsByKind: { shadow: 3 } };
    });
    step();
    expect(last().levelDeaths[0]).toEqual({ shadow: 3 });
    controller.dispose();
  });

  it('goes back to level 1 after the last level is cleared', () => {
    const { controller, clearCurrentLevel, last } = setup();
    for (let i = 0; i < last().levelCount; i++) { clearCurrentLevel(); controller.nextLevel(); }
    expect(last().level).toBe(1);
    controller.dispose();
  });

  it('carries over the record saved before levels existed as the level 1 record', () => {
    localStorage.setItem('trap-runner:best:v2:1', JSON.stringify({ time: 12.3, deaths: 2 }));
    const { controller, last } = setup();
    expect(last().bests[0]).toEqual({ time: 12.3, deaths: 2 });
    expect(last().best).toEqual({ time: 12.3, deaths: 2 });
    controller.dispose();
  });

  it('does not carry a pause over into the next level', () => {
    // 코덱스 리뷰: 클리어 후 일시정지한 상태에서 다음 레벨로 넘어가면 새 레벨이 정지된 채 시작했다.
    const { controller, clearCurrentLevel, last } = setup();
    clearCurrentLevel();
    controller.togglePause();
    expect(last().paused).toBe(true);
    controller.nextLevel();
    expect(last().level).toBe(2);
    expect(last().paused).toBe(false);
    controller.dispose();
  });

  it('keeps the pause when "next level" is ignored because the level is not cleared yet', () => {
    const { controller, last } = setup();
    controller.togglePause();
    controller.nextLevel();
    expect(last().level).toBe(1);
    expect(last().paused).toBe(true);
    controller.dispose();
  });

  it('advances with the N key once the level is cleared', () => {
    const { controller, step, clearCurrentLevel, last } = setup();
    clearCurrentLevel();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN' }));
    step();
    expect(last().level).toBe(2);
    controller.dispose();
  });
});

describe('GameController volume setting', () => {
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
  // 컨트롤러를 만들고, 음소거를 두 번 바꿔(제자리) 지금 음량이 담긴 스냅샷을 받는다.
  function create(): { controller: GameController; volume: () => number } {
    let last: HudSnapshot | null = null;
    const controller = new GameController(document.createElement('canvas'), (s) => { last = s; }, (e) => { throw e; });
    const volume = (): number => { controller.toggleMute(); controller.toggleMute(); return (last as HudSnapshot | null)?.volume ?? NaN; };
    return { controller, volume };
  }

  it('saves the volume and restores it in the next session', () => {
    const first = create();
    first.controller.setVolume(0.35);
    expect(localStorage.getItem('trap-runner:volume')).toBe('0.35');
    first.controller.dispose();
    const next = create();
    expect(next.volume()).toBe(0.35);
    next.controller.dispose();
  });

  it('falls back to the default volume when the stored value is missing, broken or out of range', () => {
    for (const raw of [null, 'loud', '-0.1', '1.5']) {
      localStorage.clear();
      if (raw !== null) localStorage.setItem('trap-runner:volume', raw);
      const { controller, volume } = create();
      expect(volume(), String(raw)).toBe(0.8);
      controller.dispose();
    }
  });

  it('still changes the volume when localStorage is blocked', () => {
    const blocked = (): never => { throw new DOMException('blocked', 'SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked, clear: () => {} });
    const { controller, volume } = create();
    expect(volume()).toBe(0.8);
    expect(() => controller.setVolume(0.2)).not.toThrow();
    expect(volume()).toBe(0.2);
    controller.dispose();
  });
});

// 누적 사망 기록(docs/game-design.md "기록", core/deathLogStore.ts): 사망마다 브라우저에 쌓고, B를 켰을 때만 HUD·화면에 보인다.
describe('GameController cumulative death log', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  // 바닥이 없는 시험용 레벨 — 스폰에서 떨어져 저절로 죽고, 다시 스폰에서 떨어진다(원인 없는 낙사).
  const pit = testLevel({ solids: [] });
  const ground = testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }] });
  function setup(levels = [pit, ground]) {
    let frame = 0;
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.push(cb); return callbacks.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const snapshots: HudSnapshot[] = [];
    const controller = new GameController(document.createElement('canvas'), (s) => snapshots.push(s), (e) => { throw e; }, levels);
    controller.start();
    const step = (n = 1): void => { for (let i = 0; i < n; i++) { frame++; for (const cb of callbacks.splice(0)) cb(frame * 20); } };
    step();
    const last = (): HudSnapshot => snapshots[snapshots.length - 1];
    const toggleDebug = (): void => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyB' }));
      step();
    };
    return { controller, step, last, toggleDebug };
  }
  const stored = (): unknown => JSON.parse(localStorage.getItem(deathLogKey(pit, 0)) ?? 'null');

  it('saves every counted death by cause and spot, and keeps it for the next session', () => {
    const a = setup();
    a.step(200);
    const deaths = a.last().deaths;
    expect(deaths).toBeGreaterThan(1);
    expect(stored()).toEqual({ kinds: { fall: deaths }, marks: [{ x: pit.spawn.x + 13, y: pit.spawn.y + 32, count: deaths }] });
    a.controller.dispose();
    const c = setup();
    c.toggleDebug();
    expect(c.last().debugDeaths?.total).toBeGreaterThanOrEqual(deaths); // 새 세션에서도 이어서 센다
    c.controller.dispose();
  });

  it('keeps the log out of the HUD snapshot unless B is on, and shows only the current level', () => {
    const { controller, step, last, toggleDebug } = setup();
    step(100);
    expect(last().debugDeaths).toBeNull();
    toggleDebug();
    expect(last().debugDeaths).toEqual({ total: last().deaths, kinds: { fall: last().deaths } });
    controller.dispose();
  });

  it('hands the current level\'s spots to the renderer', () => {
    let seen: readonly { x: number; y: number; count: number }[] = [];
    vi.spyOn(CanvasRenderer.prototype, 'render').mockImplementation(function (this: CanvasRenderer) { seen = this.loggedDeaths; });
    const { controller, step } = setup();
    step(100);
    expect(seen).toHaveLength(1);
    expect(seen[0].count).toBeGreaterThan(0);
    controller.dispose();
  });

  it('clears every level\'s log with the debug button, leaving best records alone', () => {
    localStorage.setItem('trap-runner:best:v2:1', JSON.stringify({ time: 10, deaths: 0 }));
    const { controller, step, last, toggleDebug } = setup();
    step(100);
    toggleDebug();
    controller.clearDeathLog();
    expect(last().debugDeaths).toEqual({ total: 0, kinds: {} });
    expect(stored()).toBeNull();
    expect(localStorage.getItem('trap-runner:best:v2:1')).not.toBeNull();
    controller.dispose();
  });

  it('picks up a death saved by another tab', () => {
    const { controller, last, toggleDebug } = setup([ground, ground]);
    toggleDebug();
    expect(last().debugDeaths?.total).toBe(0);
    const value = JSON.stringify({ kinds: { arrow: 4 }, marks: [] });
    localStorage.setItem(deathLogKey(ground, 0), value);
    window.dispatchEvent(new StorageEvent('storage', { key: deathLogKey(ground, 0), newValue: value }));
    expect(last().debugDeaths).toEqual({ total: 4, kinds: { arrow: 4 } });
    controller.dispose();
  });
});
