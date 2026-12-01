import type { World } from '../../../src/game/world/World';
import { stoneOnGroundNear, type Step } from './solution';

// 레벨 2 해법 입력(구간별). Level2.test.ts와 점프 여유 표(scripts/slack.js)가 함께 쓴다.
export const mirror = (w: World) => w.mirrorEnemies[0];
// 맵 곳곳의 평범한 파이프·언덕은 앞에서 뛰어 넘거나 오른다. 해당 구간의 끝(또는 중간)에 붙여 체크포인트 해법에도 들어간다.
const over = (x: number): Step[] => [{ run: x - 20 }, { jump: true }];
export const ORIGINAL: Step[] = [{ auto: 2060 }]; // 낙하 발판 → 갑자기 출현하는 적 → 체크포인트 → 가짜 안전지대 → 왕복 적 → 체크포인트 2
export const INVISIBLE_BLOCK: Step[] = [{ run: 2100 }, { jump: true }]; // 가장자리보다 일찍 뛰어 투명 블록 아래로
export const SPIKES_AND_FAKE: Step[] = [
  { run: 2490 }, { jump: true }, // 24px 가시: 솟기 전에 트리거·가시를 함께 넘는다
  { run: 2740 }, { jump: true }, // 높이 50px 가짜 체크포인트를 넘는다(출발 구간 29px, 실측)
];
export const VANISHING_CEILING_ENEMY: Step[] = [
  { run: 3520 }, // 사라지는 땅은 달려서 지난다(천장 트리거 3530 바로 앞까지)
  { right: 4 }, { left: 20 }, { wait: 1 }, { run: 3535 }, { jump: true }, // 천장을 먼저 떨어뜨리고 넘는다
  // 왕복 적: 천장을 넘어 착지한 곳(약 3656)은 순찰 구간(3700~) 밖이라 안전하다. 적이 멀어지는 중이면 뒤에서 따라잡아
  // 뛰다 적 위로 떨어지므로(상대 속도 90px/s), 적이 먼 끝(3760 이상)에서 돌아올 때까지 기다린 뒤 마주 오는 적을
  // 일찍(45px 앞) 뛰어 넘는다 — 보이는 것만 피하는 자동 플레이(20px 앞)로는 마주 오는 적을 못 넘는다.
  { waitUntil: (w) => w.enemies[1].vx < 0 && w.enemies[1].x >= 3760 },
  { runUntil: (w) => { const e = w.enemies[1]; const gap = e.x - (w.player.x + w.player.width); return w.player.grounded && gap <= 45; } },
  { jump: true },
];
export const DODGE: Step[] = [{ run: 3898 }, { hop: true }, { wait: 0.3 }, { jump: true }, { run: 4070 }, { jump: true }];
export const FLING: Step[] = [{ run: 4395 }, { jump: true }, ...over(4650), { run: 4870 }, { jump: true }]; // 뒤쪽 구덩이를 넘고, 날려버리는 점프 구역 앞에서 일찍 뛴다
export const REVERSE: Step[] = [{ runUntil: (w) => w.reverse !== null }, { leftUntil: (w) => w.reverse === null }, ...over(5600)]; // 반전이 걸리면 ←로 반대편까지
export const HEAVY: Step[] = [{ run: 6175 }, { jump: true }]; // 무거운 신발 구역 앞에서 뛴다
export const LANDING_SPIKES: Step[] = [{ run: 6615 }, { jump: true }]; // 착지 예측 가시 구역 앞에서 뛰어 턱 위로
export const ARROWS: Step[] = [
  { run: 7430 },
  { waitUntil: (w) => { const a = w.arrowTraps[0].arrows[0]; return a.phase === 'flying' && a.x <= w.player.x + w.player.width + 40; } },
  { hop: true }, // 낮은 화살은 뛰어 넘고
  { waitUntil: (w) => w.arrowTraps[0].arrows[1].phase === 'gone' }, // 높은 화살은 서서 머리 위로 보낸다
];
export const MIRROR: Step[] = [
  { run: 8780 }, { waitUntil: (w) => mirror(w).enemy.vx > 0 && mirror(w).enemy.x >= 9150 }, // 적이 먼 끝으로 간 사이
  { run: 9020 }, // 순찰 구간 안으로 들어가
  { waitUntil: (w) => mirror(w).enemy.vx < 0 && mirror(w).enemy.x - (w.player.x + w.player.width) <= 40 }, { hop: true }, // 다가오면 제자리에서 뛴다
  { waitUntil: (w) => !mirror(w).airborne && mirror(w).enemy.x + mirror(w).enemy.width < w.player.x - 10 }, // 적이 머리 위로 넘어갔다
  ...over(9450), { jump: true }, // 2단 언덕(단 40px — 두 번 뛰어 꼭대기로)
];
export const pipeEnemy = (w: World) => w.pipeEnemies[0];
export const COUNTING: Step[] = [
  { run: 10115 }, { jump: true }, { run: 10400 }, { jump: true },
  { run: 10610 }, { jump: true }, // 트리거를 밟고 한쪽 통과 발판 위로 — 파이프에서 나온 적은 발판 아래를 왕복한다
  { waitUntil: (w) => { const pe = pipeEnemy(w); return pe.phase === 'patrolling' && !!pe.enemy && pe.enemy.vx < 0 && pe.enemy.x < 10660; } },
  ...over(10800), // 적이 왼쪽으로 지나간 사이 발판 끝에서 내려와 파이프를 넘는다
]; // 발끝까지 버티다 늦게 뛰어 두 번만 착지, 발판(10620)에 올라갔다 끝에서 내려와 파이프
// 셔터 문(#34): 문 바로 앞 트리거에서 멈춰 문이 닫혔다 다시 올라가길 기다린다.
export const SHUTTER: Step[] = [{ run: 11060 }, { waitUntil: (w) => w.shutterDoors[0].phase === 'done' }];
export const BOULDER: Step[] = [{ run: 12295 }, { jump: true }];
// 돌덩이가 멈춘 뒤 3단 언덕: 두 번째 단에 오르면 꼭대기에 돌이 나타난다. 언덕 아래로 물러나 바닥까지 굴러온 돌을 제자리에서 넘고
// 다시 올라, 바람을 타고 넓은 구덩이(13820-14020)를 건넌다(단 위에서 넘으면 돌이 아래 단으로 떨어지는 순간과 겹친다).
export const STONE_WIND: Step[] = [
  ...over(13300), { leftUntil: (w) => w.player.x + w.player.width <= 13180 },
  { waitUntil: (w) => stoneOnGroundNear(w) }, { hop: true },
  ...over(13300), { jump: true }, { run: 13815 }, { jump: true },
];
// 장애물 코스(2026-11-27): 연이은 언덕 → 징검돌 구덩이 → 통나무 사이 슬라임 → 슬라임 위 공중 발판 길.
export const slime = (i: number) => (w: World) => w.enemies[i];
export const COURSE: Step[] = [
  { run: 14300 }, { jump: true }, // 2단 언덕(단 30px) 꼭대기로
  { jump: true }, { jump: true }, { jump: true }, // 바로 3단 언덕(단 25px)의 첫 단 → 꼭대기 → 반대쪽 바닥
  { run: 14895 }, { jump: true }, // 구덩이 가장자리에서 달려 뛰어 징검돌 위로
  { run: 15095 }, { jump: true }, // 징검돌 끝에서 건너편으로
  { run: 15330 }, { jump: true }, // 넓고 낮은 첫 통나무 위로(슬라임은 통나무에서 40px 떨어져 왕복)
  { waitUntil: (w) => slime(2)(w).vx < 0 && slime(2)(w).x >= 15650 }, // 슬라임이 먼 끝에서 돌아올 때
  { runUntil: (w) => { const e = slime(2)(w); return w.player.grounded && e.x - (w.player.x + w.player.width) <= 45; } }, { jump: true }, // 마주 오는 슬라임을 넘는다
  ...over(15760), // 둘째 통나무
  { run: 15890 }, { jump: true }, // 공중 발판 길: 조금 앞에서 뛰어 첫 블록(50 높이) 위로 — 블록 끝에서 뛰면 넘어가 슬라임 위로 떨어진다
  { jump: true }, // 둘째 블록(90 높이)
  { jump: true }, // 셋째 블록(다시 50 높이)
  { jump: true }, // 슬라임 순찰 구간(16,328) 너머 바닥으로
];
export const FLEEING_GOAL: Step[] = [{ run: 17010 }, { wait: 0.4 }, { run: 17180 }, { jump: true }, { run: 17680 }];
export const TAUNTING: Step[] = [...FLING, ...REVERSE, ...HEAVY, ...LANDING_SPIKES, ...ARROWS, ...MIRROR, ...COUNTING, ...SHUTTER, ...BOULDER, ...STONE_WIND, ...COURSE, ...FLEEING_GOAL];
export const AFTER_CP2: Step[] = [...INVISIBLE_BLOCK, ...SPIKES_AND_FAKE, ...VANISHING_CEILING_ENEMY, ...DODGE, ...TAUNTING];
export const FULL: Step[] = [...ORIGINAL, ...AFTER_CP2];
