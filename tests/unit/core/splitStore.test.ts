// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSplits, mergeSplits, parseSplits, saveSplits, segmentCount, segmentTimes, splitKey, sumOfBest } from '../../../src/game/core/splitStore';
import { testLevel } from '../world/fixtures';

const cp = (x: number) => ({ zone: { x, y: 400, width: 20, height: 100 }, respawnX: x, respawnY: 468 });
const level = testLevel({ solids: [{ x: 0, y: 500, width: 2000, height: 120 }], checkpoints: [cp(500), cp(1000)] });

describe('split store', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  it('splits a run into spawn → each checkpoint → goal, leaving out segments whose ends are unknown', () => {
    expect(segmentCount(level)).toBe(3);
    expect(segmentTimes([0, 4, 9], 15)).toEqual([4, 5, 6]);
    expect(segmentTimes([0, null, 9], 15)).toEqual([null, null, 6]); // 체크포인트 1을 건너뜀
    expect(segmentTimes([0, 4, null], null)).toEqual([4, null, null]); // 아직 클리어하지 않음
  });

  it('keeps the faster time per segment and counts the segments this run set', () => {
    expect(mergeSplits([null, null, null], [4, 5, 6])).toEqual({ best: [4, 5, 6], improved: 3 });
    expect(mergeSplits([4, 5, 6], [3, 5, 7])).toEqual({ best: [3, 5, 6], improved: 1 }); // 같은 시간은 갱신이 아님
    expect(mergeSplits([4, 5, 6], [null, 4, null])).toEqual({ best: [4, 4, 6], improved: 1 });
  });

  it('sums the best segments only when every segment has one', () => {
    expect(sumOfBest([3, 5, 6])).toBe(14);
    expect(sumOfBest([3, null, 6])).toBeNull();
  });

  it('stores per level and layout, and treats broken or wrong-length values as no record', () => {
    saveSplits(level, 0, [4, 5, 6]);
    expect(loadSplits(level, 0)).toEqual([4, 5, 6]);
    expect(loadSplits(level, 1)).toEqual([null, null, null]);
    const moved = testLevel({ solids: [{ x: 0, y: 500, width: 1990, height: 120 }], checkpoints: [cp(500), cp(1000)] });
    expect(splitKey(moved, 0)).not.toBe(splitKey(level, 0));
    expect(loadSplits(moved, 0)).toEqual([null, null, null]);
    expect(parseSplits('nope', 3)).toEqual([null, null, null]);
    expect(parseSplits('[1,2]', 3)).toEqual([null, null, null]);
    expect(parseSplits('[1,"x",3]', 3)).toEqual([null, null, null]);
    expect(parseSplits('[1,0,3]', 3)).toEqual([null, null, null]);
    expect(parseSplits('[1,null,3]', 3)).toEqual([1, null, 3]);
  });

  it('keeps working without storage', () => {
    const blocked = (): never => { throw new DOMException('blocked', 'SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked, clear: () => {} });
    expect(loadSplits(level, 0)).toEqual([null, null, null]);
    expect(() => saveSplits(level, 0, [1, 2, 3])).not.toThrow();
  });
});
