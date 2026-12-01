// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearDeathLogs, deathLogKey, EMPTY_DEATH_LOG, levelHash, textHash, loadDeathLog, MAX_LOGGED_MARKS, parseDeathLog, recordDeath } from '../../../src/game/core/deathLogStore';
import { LEVELS } from '../../../src/game/world/level';
import { defineLevel } from '../../../src/game/world/levelData';
import { testLevel } from '../world/fixtures';

// 누적 사망 기록(docs/game-design.md "기록"): 레벨마다 원인별 사망 수와 자리를 localStorage에 쌓는다.
const level = testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }] });

describe('death log store', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  it('adds a death by cause and by spot, merging nearby spots with the run-mark rule, and keeps it across loads', () => {
    let log = recordDeath(level, 0, EMPTY_DEATH_LOG, { x: 300, y: 500, kind: 'hiddenBlock' });
    log = recordDeath(level, 0, log, { x: 310, y: 500, kind: 'hiddenBlock' }); // 16px 안 — 같은 자리
    log = recordDeath(level, 0, log, { x: 900, y: 500, kind: 'fall' });
    expect(log).toEqual({ kinds: { hiddenBlock: 2, fall: 1 }, marks: [{ x: 300, y: 500, count: 2 }, { x: 900, y: 500, count: 1 }] });
    expect(loadDeathLog(level, 0)).toEqual(log);
    expect(loadDeathLog(level, 1)).toEqual(EMPTY_DEATH_LOG); // 레벨마다 따로
  });

  it('adds to what another tab saved instead of overwriting it', () => {
    recordDeath(level, 0, EMPTY_DEATH_LOG, { x: 300, y: 500, kind: 'arrow' }); // 다른 탭이 저장
    const log = recordDeath(level, 0, EMPTY_DEATH_LOG, { x: 300, y: 500, kind: 'arrow' }); // 이 탭은 시작할 때 비어 있었음
    expect(log.kinds.arrow).toBe(2);
    expect(log.marks).toEqual([{ x: 300, y: 500, count: 2 }]);
  });

  it('starts afresh when the level layout changes, since old spots would point at moved traps', () => {
    const moved = testLevel({ solids: [{ x: 0, y: 500, width: 1990, height: 120 }] });
    expect(levelHash(level)).toBe(levelHash(testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }] })));
    expect(levelHash(moved)).not.toBe(levelHash(level));
    recordDeath(level, 0, EMPTY_DEATH_LOG, { x: 300, y: 500, kind: 'fall' });
    expect(loadDeathLog(moved, 0)).toEqual(EMPTY_DEATH_LOG);
    expect(new Set(LEVELS.map(levelHash)).size).toBe(LEVELS.length);
  });

  it('stops adding new spots at the cap but keeps counting causes and existing spots', () => {
    let log = EMPTY_DEATH_LOG;
    for (let i = 0; i < MAX_LOGGED_MARKS; i++) log = recordDeath(level, 0, log, { x: i * 40, y: 500, kind: 'fall' });
    log = recordDeath(level, 0, log, { x: 99_999, y: 500, kind: 'fall' });
    expect(log.marks).toHaveLength(MAX_LOGGED_MARKS); // 새 자리는 더하지 않는다(저장하기 전에)
    expect(parseDeathLog(localStorage.getItem(deathLogKey(level, 0))).marks.some((m) => m.x === 99_999)).toBe(false);
    log = recordDeath(level, 0, log, { x: 0, y: 500, kind: 'fall' });
    expect(log.marks).toHaveLength(MAX_LOGGED_MARKS);
    expect(log.marks[0].count).toBe(2);
    expect(log.kinds.fall).toBe(MAX_LOGGED_MARKS + 2);
  });

  it('drops broken values, unknown causes and bad marks', () => {
    expect(parseDeathLog(null)).toEqual(EMPTY_DEATH_LOG);
    expect(parseDeathLog('{not json')).toEqual(EMPTY_DEATH_LOG);
    expect(parseDeathLog('[1,2]')).toEqual(EMPTY_DEATH_LOG);
    const raw = JSON.stringify({
      kinds: { arrow: 3, notATrap: 5, fall: -1, ice: 1.5, toString: 2 },
      marks: [{ x: 10, y: 500, count: 2 }, { x: 'a', y: 500, count: 1 }, { x: 20, y: 500, count: 0 }, null],
    });
    expect(parseDeathLog(raw)).toEqual({ kinds: { arrow: 3 }, marks: [{ x: 10, y: 500, count: 2 }] });
  });

  it('clears every level\'s log, old layouts included, and leaves other keys alone', () => {
    recordDeath(level, 0, EMPTY_DEATH_LOG, { x: 300, y: 500, kind: 'fall' });
    localStorage.setItem('trap-runner:deaths:v1:2:deadbeef', '{}'); // 배치가 바뀌어 더 읽지 않는 예전 키
    localStorage.setItem('trap-runner:best:v2:1', JSON.stringify({ time: 10, deaths: 0 }));
    clearDeathLogs();
    expect(localStorage.getItem(deathLogKey(level, 0))).toBeNull();
    expect(localStorage.getItem('trap-runner:deaths:v1:2:deadbeef')).toBeNull();
    expect(localStorage.getItem('trap-runner:best:v2:1')).not.toBeNull();
  });

  it('still counts in this session when localStorage is blocked', () => {
    const blocked = (): never => { throw new DOMException('blocked', 'SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked, key: blocked, get length(): number { return blocked(); }, clear: () => {} });
    expect(loadDeathLog(level, 0)).toEqual(EMPTY_DEATH_LOG);
    const log = recordDeath(level, 0, { kinds: { fall: 1 }, marks: [] }, { x: 300, y: 500, kind: 'fall' });
    expect(log.kinds.fall).toBe(2);
    expect(() => clearDeathLogs()).not.toThrow();
  });

  it('keeps the hash of a level whose layout did not change when new trap fields are added empty, but not of a level that uses one', () => {
    // 새 함정 필드를 더하기 전의 레벨 JSON = 그 필드가 없는 JSON. 같은 배치면 저장한 기록을 그대로 읽어야 한다(Codex 리뷰).
    const added = ['shutterDoors', 'drawbridges', 'hiddenConveyors', 'fakePits'] as const;
    const legacyHash = (level: (typeof LEVELS)[number]): string => textHash(JSON.stringify(Object.fromEntries(Object.entries(level).filter(([k]) => !(added as readonly string[]).includes(k)))));
    let using = 0;
    for (const [i, level] of LEVELS.entries()) {
      if (added.some((k) => level[k].length > 0)) { using++; expect(levelHash(level), `level ${i + 1}`).not.toBe(legacyHash(level)); continue; }
      expect(levelHash(level), `level ${i + 1}`).toBe(legacyHash(level));
    }
    expect(using).toBe(3); // 셔터 문(레벨 2)·들리는 다리(레벨 3)·숨은 컨베이어(레벨 4)
  });

  it('keeps the hash of a fixed level the same as before the new trap fields (register new Level fields in ADDED_LEVEL_FIELDS)', () => {
    // 배치를 고정한 시험용 레벨을 지금의 defineLevel로 만든다. 새 Level 필드를 빈 값으로 더하고 deathLogStore.ts의 ADDED_LEVEL_FIELDS에
    // 등록하지 않으면 이 해시가 바뀌어, 그 함정이 없는 모든 레벨의 저장 기록을 잃는다(Codex 리뷰). 값은 셔터 문(#34) 이전 코드(a8216b5)에서 잰 것.
    const fixed = defineLevel({ width: 2000, height: 620, spawn: { x: 65, y: 350 }, solids: [{ x: 0, y: 500, width: 2000, height: 120 }], goal: { x: 1900, y: 440, width: 40, height: 60 }, checkpoints: [] });
    expect(levelHash(fixed)).toBe('dcd2d5a3');
  });
});
