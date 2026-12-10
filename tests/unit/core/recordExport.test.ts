// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameController } from '../../../src/game/core/GameController';
import { deathLogKey, EMPTY_DEATH_LOG, levelHash, recordDeath } from '../../../src/game/core/deathLogStore';
import { buildRecordExport, recordExportFileName } from '../../../src/game/core/recordExport';
import { saveSplits } from '../../../src/game/core/splitStore';
import { CanvasRenderer } from '../../../src/game/rendering/CanvasRenderer';
import { testLevel } from '../world/fixtures';

// 기록 내보내기(docs/game-design.md "기록"): 누적 사망 기록과 구간 최고를 레벨마다 JSON 하나로 — 플레이테스트 기록표용.
const cp = (x: number) => ({ zone: { x, y: 400, width: 20, height: 100 }, respawnX: x, respawnY: 468 });
const a = testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], checkpoints: [cp(200)] });
const b = testLevel({ solids: [{ x: 0, y: 500, width: 3000, height: 120 }] });
const at = new Date(2026, 11, 10, 9, 5);

describe('record export', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  it('lists each level with its layout hash, deaths ranked by count with names and total, spots, and split bests with their sum', () => {
    let log = recordDeath(a, 0, EMPTY_DEATH_LOG, { x: 300, y: 500, kind: 'fall' });
    log = recordDeath(a, 0, log, { x: 900, y: 500, kind: 'hiddenBlock' });
    log = recordDeath(a, 0, log, { x: 905, y: 500, kind: 'hiddenBlock' });
    const out = buildRecordExport([a, b], [log, EMPTY_DEATH_LOG], [[1.25, 2.5], [null]], at);
    expect(out).toEqual({
      format: 'trap-runner-records', version: 1, exportedAt: at.toISOString(),
      levels: [
        {
          level: 1, hash: levelHash(a),
          deaths: { total: 3, kinds: [{ kind: 'hiddenBlock', name: '숨겨진 블록', count: 2 }, { kind: 'fall', name: '그냥 떨어짐', count: 1 }], marks: [{ x: 300, y: 500, count: 1 }, { x: 900, y: 500, count: 2 }] },
          splits: { segments: [1.25, 2.5], sumOfBest: 3.75 },
        },
        { level: 2, hash: levelHash(b), deaths: { total: 0, kinds: [], marks: [] }, splits: { segments: [null], sumOfBest: null } },
      ],
    });
    expect(JSON.parse(JSON.stringify(out))).toEqual(out); // 그대로 JSON으로 왕복
  });

  it('names the file by the local date', () => {
    expect(recordExportFileName(at)).toBe('trap-runner-records-2026-12-10.json');
  });

  it('exports what the controller holds: stored records at start, other-tab deaths, and nothing after clearing the death log', () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(CanvasRenderer.prototype, 'render').mockImplementation(() => {});
    recordDeath(b, 1, EMPTY_DEATH_LOG, { x: 50, y: 500, kind: 'fall' });
    saveSplits(a, 0, [1, 2]);
    const controller = new GameController(document.createElement('canvas'), () => {}, (e) => { throw e; }, [a, b]);
    controller.start();
    let out = controller.exportRecords(at);
    expect(out.levels.map((l) => [l.deaths.total, l.splits.sumOfBest])).toEqual([[0, 3], [1, null]]);

    // 다른 탭이 레벨 1에 사망을 더함 → storage 이벤트로 합친 기록이 내보내진다
    const other = recordDeath(a, 0, EMPTY_DEATH_LOG, { x: 400, y: 500, kind: 'fallingPlatform' });
    window.dispatchEvent(new StorageEvent('storage', { key: deathLogKey(a, 0), newValue: JSON.stringify(other) }));
    out = controller.exportRecords(at);
    expect(out.levels[0].deaths).toEqual({ total: 1, kinds: [{ kind: 'fallingPlatform', name: '낙하하는 발판', count: 1 }], marks: [{ x: 400, y: 500, count: 1 }] });

    // 다른 탭이 저장소를 통째로 지움(storage 이벤트의 key가 null) → 지워진 사망 기록을 내보내지 않는다(Codex 리뷰 P2)
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    out = controller.exportRecords(at);
    expect(out.levels.map((l) => [l.deaths.total, l.deaths.marks.length])).toEqual([[0, 0], [0, 0]]);

    recordDeath(b, 1, EMPTY_DEATH_LOG, { x: 50, y: 500, kind: 'fall' });
    window.dispatchEvent(new StorageEvent('storage', { key: deathLogKey(b, 1) }));
    controller.clearDeathLog();
    out = controller.exportRecords(at);
    expect(out.levels.map((l) => l.deaths.total)).toEqual([0, 0]);
    expect(out.levels[0].splits.sumOfBest).toBe(3); // 구간 최고는 지우지 않는다
    controller.dispose();
  });
});
