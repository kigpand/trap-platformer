import { rankDeaths } from '../rendering/taunts';
import type { Level } from '../world/level';
import { levelHash, type DeathLog } from './deathLogStore';
import { sumOfBest, type Splits } from './splitStore';

// 기록 내보내기(docs/game-design.md "기록"): 누적 사망 기록과 체크포인트 구간 최고를 레벨마다 JSON 하나로 묶어,
// 직접 플레이한 뒤 플레이테스트 기록표(docs/playtests/)를 숫자로 채울 수 있게 한다. 저장소를 바꾸지 않는 읽기 전용 스냅샷이다.
// hash는 기록을 쌓은 레벨 배치(levelHash) — 배치가 바뀐 뒤의 내보내기와 섞지 않게.
export interface RecordExport {
  readonly format: 'trap-runner-records';
  readonly version: 1;
  readonly exportedAt: string;
  readonly levels: readonly {
    readonly level: number;
    readonly hash: string;
    readonly deaths: {
      readonly total: number;
      readonly kinds: readonly { kind: string; name: string; count: number }[];
      readonly marks: readonly { x: number; y: number; count: number }[];
    };
    readonly splits: { readonly segments: Splits; readonly sumOfBest: number | null };
  }[];
}

export function buildRecordExport(levels: readonly Level[], deathLogs: readonly DeathLog[], splitBests: readonly Splits[], exportedAt: Date): RecordExport {
  return {
    format: 'trap-runner-records',
    version: 1,
    exportedAt: exportedAt.toISOString(),
    levels: levels.map((level, i) => {
      const kinds = rankDeaths(deathLogs[i].kinds);
      return {
        level: i + 1,
        hash: levelHash(level),
        deaths: { total: kinds.reduce((sum, k) => sum + k.count, 0), kinds, marks: deathLogs[i].marks.map(({ x, y, count }) => ({ x, y, count })) },
        splits: { segments: splitBests[i], sumOfBest: sumOfBest(splitBests[i]) },
      };
    }),
  };
}

// 내려받을 파일 이름(로컬 날짜) — 같은 날 여러 번 받으면 브라우저가 번호를 붙인다.
export function recordExportFileName(at: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `trap-runner-records-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}.json`;
}
