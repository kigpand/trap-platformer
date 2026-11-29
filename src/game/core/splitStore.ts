import type { Level } from '../world/level';
import { levelHash } from './deathLogStore';

// 체크포인트 구간 기록(docs/game-design.md "기록" — 2026-11-29 프로젝트 오너 결정): 스폰 → 체크포인트 1 → … → 마지막 체크포인트 → 목표를
// 구간으로 나눠, 레벨마다 구간별 가장 빠른 시간을 브라우저에 저장한다. 진짜 클리어한 런의 구간만 저장한다(최고 기록·고스트와 같음).
// 값은 구간 순서대로 초(아직 기록이 없는 구간은 null). 레벨 배치가 바뀌면 키가 바뀌어 새로 시작한다(누적 사망 기록과 같은 해시).
export type Splits = readonly (number | null)[];
const KEY_PREFIX = 'trap-runner:splits:v1:';
export const splitKey = (level: Level, levelIndex: number): string => `${KEY_PREFIX}${levelIndex + 1}:${levelHash(level)}`;
export const segmentCount = (level: Level): number => level.checkpoints.length + 1;

// 이번 런의 구간 시간. reached[k]는 구간 k가 시작된 런 시간(0번은 스폰이라 0, k번은 체크포인트 k에 처음 닿은 시각)이고, 마지막 구간은
// end(목표에 닿은 시각)에서 끝난다. 끝을 모르면(건너뛴 체크포인트, 아직 닿지 않음) 그 구간은 null.
// 구간 시간은 1ms로 맞춘다 — 런 시간이 1/60초씩 더한 부동소수점이라, 같은 구간을 같은 스텝 수로 달려도 뺄셈 오차로 "갱신"이 되지 않게.
export const roundSplit = (t: number): number => Math.round(t * 1000) / 1000;
export function segmentTimes(reached: readonly (number | null)[], end: number | null): Splits {
  return reached.map((start, k) => {
    const finish = k + 1 < reached.length ? reached[k + 1] : end;
    return start === null || finish === null || finish < start ? null : roundSplit(finish - start);
  });
}

// 구간마다 더 빠른 쪽을 남긴다. improved는 이번 런이 새로 세운(또는 처음 채운) 구간 수.
export function mergeSplits(best: Splits, run: Splits): { best: Splits; improved: number } {
  let improved = 0;
  const merged = run.map((t, k) => {
    const b = best[k] ?? null;
    if (t !== null && (b === null || t < b)) { improved++; return t; }
    return b;
  });
  return { best: merged, improved };
}

// 모든 구간에 기록이 있을 때만 합(이론상 최고 기록)을 낸다.
export function sumOfBest(best: Splits): number | null {
  let sum = 0;
  for (const t of best) { if (t === null) return null; sum += t; }
  return sum;
}

// 깨졌거나 구간 수가 다른 값은 기록이 없는 것으로 본다.
export function parseSplits(raw: string | null, count: number): Splits {
  const empty: Splits = Array.from({ length: count }, () => null);
  if (raw === null) return empty;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== count) return empty;
    const out: (number | null)[] = [];
    for (const v of parsed) {
      if (v === null) out.push(null);
      else if (typeof v === 'number' && Number.isFinite(v) && v > 0) out.push(v);
      else return empty;
    }
    return out;
  } catch { return empty; }
}

export function loadSplits(level: Level, levelIndex: number): Splits {
  try { return parseSplits(localStorage.getItem(splitKey(level, levelIndex)), segmentCount(level)); } catch { return parseSplits(null, segmentCount(level)); }
}

// 합친 기록을 저장한다(비교·합치기는 GameController가 저장소를 다시 읽어 한다 — 다른 탭이 그사이 더 빠른 구간을 저장했을 수 있다).
export function saveSplits(level: Level, levelIndex: number, splits: Splits): void {
  try { localStorage.setItem(splitKey(level, levelIndex), JSON.stringify(splits)); } catch { /* 저장 실패(차단) 시 이번 세션에만 */ }
}
