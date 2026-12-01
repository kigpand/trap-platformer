import { overlaps, type Rect } from '../physics/AABB';
import { createPlayer, GRAVITY, JUMP_SPEED, MAX_FALL_SPEED, PLAYER_HEIGHT, PLAYER_WIDTH, SPEED, type Player } from '../entities/Player';
import { createEnemy, ENEMY_HEIGHT, ENEMY_SPEED, ENEMY_WIDTH, updateEnemy, type Enemy } from '../entities/Enemy';
import { moveWithCollisions } from '../physics/Collision';
import type { AmbushEnemy, Arrow, ArrowTrap, BaitGem, Boulder, CountingPlatform, MirrorEnemy, DescendingCeiling, RhythmPlatform, Shadow, ShutterDoor, Drawbridge, DodgingPlatform, FallingCeiling, FakeGoal, Level, PopUpSpike, SkyDrop, SkyDropGroup, SpringFloor, PipeEnemy, SinkingPipe, RollingStone } from './level';
import { staticSolids } from './level';
import { cameraX, VIEW_WIDTH } from './viewport';

const FALL_TRIGGER_DELAY = 0.2; // docs/traps-spec.md #2 유예 시간
const HIDDEN_BLOCK_DELAY = 0.1; // docs/traps-spec.md #1 유예 시간
const AMBUSH_WARNING_DELAY = 0.3; // docs/traps-spec.md #3 경고 시간
const CONDITIONAL_DWELL_THRESHOLD = 1.0; // docs/traps-spec.md #5 "영역 내 1초 이상 체류"
const DEATH_CAUSE_DURATION = 2.0; // docs/traps-spec.md "사망 원인 표시": 화면에 보이는 동안 2초 강조
const DEATH_MARK_MERGE = 16; // px — 가로·세로 모두 이 안이면 같은 자리의 사망으로 합친다
const FALL_CAUSE_WINDOW = 3.0; // 낙사형 함정은 사망 직전 3초 안에 마지막으로 발동한 함정을 원인으로 본다
const TAUNT_DURATION = 2.0; // docs/game-design.md "놀리는 사망 메시지": 재시작 직후 2초
const VANISH_TILE = 40; // docs/traps-spec.md #6 칸 너비
const VANISH_SPEED = 190; // #6 붕괴 전선 속도(플레이어 210px/s보다 조금 느림 — 멈추지 않고 달리면 지나간다)
const CEILING_DELAY = 0.1; // #9 트리거 후 낙하까지. 떨어지기 시작하면 최대 속도라 0.1초 + 약 0.09초(80px) 만에 바닥에 닿는다
const FALL_START_SPEED = MAX_FALL_SPEED; // #9 떨어지는 천장·#13 쏟아지는 적은 최대 낙하 속도로 떨어지기 시작한다(반응하기 어렵게, 원인 표시로 학습)
const DODGE_DURATION = 0.2; // #8 발판이 미끄러지는 시간
const GOAL_HOP_DURATION = 0.25; // #12 목표가 다음 위치로 이동하는 시간
const SKY_DROP_WARNING = 0.25; // #13 경고 시작부터 떨어지기까지
export const BOULDER_SIZE = 60; // #19 돌덩이 크기
export const GEM_SIZE = 20; // #21 미끼 보물 크기
const LANDING_SPIKE_WIDTH = 40; // #23 착지 예측 가시 크기
const LANDING_SPIKE_HEIGHT = 16;
const MIRROR_RANGE = 400; // #29 플레이어와 이만큼(수평 거리) 안에 있어야 따라 뛴다
export const ARROW_WIDTH = 30; // #26 화살 크기
export const ARROW_HEIGHT = 6;
const ARROW_SPEED = 360; // #26 한 스텝 6px — 플레이어와의 상대 이동량(최대 9.5px)이 폭 합(56px)보다 작아 스텝마다 겹침만 봐도 놓치지 않는다
export const ARROW_WARNING = 0.4; // #26 경고 시작부터 나오기까지
const RHYTHM_WARNING = 0.3; // #27 사라지기 전 깜박이는 시간
const ICE_ACCEL = 120; // #28 얼음 위 수평 가속도(px/s²) — 210px/s에서 멈추기까지 1.75초·약 184px(2026-11-08 프로젝트 오너 결정, 예전 300)
export const SHADOW_DELAY_STEPS = 42; // #22 그림자가 따라오기까지(0.7초)
const LANDING_PREDICTION_STEPS = 600; // #23 궤적 예측 상한(10초) — 착지도 낙사도 없으면 솟지 않는다
const BOULDER_SPEED = 180; // #19 굴러가는 속도(플레이어 210px/s보다 느림)
export const WIND_MAX_FALL = 180; // 바람 구간 안에서 떨어지는 속도 상한(평소 900)
export const MUD_SPEED = 105; // 진흙 위 걷기 속도(평소 210의 절반)
export const MUD_JUMP_SPEED = 360; // 진흙 위 점프 초기 속도(평소 480 — 최고 약 48px)
// 점프 입력 버퍼: 바닥에 없을 때 누른 점프는 그 뒤 이만큼의 스텝 안에 바닥에 서면 그 스텝에 실행된다(docs/physics-spec.md "점프 입력 버퍼").
export const JUMP_BUFFER_STEPS = 6;
// 코요테 타임: 스스로 움직여 바닥을 벗어난 뒤 이만큼의 스텝 동안은 공중이어도 점프할 수 있다(docs/physics-spec.md "코요테 타임").
export const COYOTE_STEPS = 6;
const PIPE_ENEMY_WARNING = 0.3; // #31 경고 시간(#3과 같음)
const PIPE_ENEMY_RISE = 0.3; // #31 입구에서 다 올라오기까지
const SINK_SPEED = 150; // #32 가라앉는 속도
export const STONE_SIZE = 30; // #33 돌 크기
const STONE_DELAY = 0.3; // #33 나타나서 구르기 시작하기까지
const STONE_SPEED = 150; // #33 구르는 속도(플레이어보다 느림)

export interface InputState { horizontal: -1 | 0 | 1; jumpPressed: boolean; restartPressed: boolean }
// 효과음 재생을 위해 한 번의 update 동안 일어난 일을 기록한다. World는 소리를 모르고,
// GameController가 drainEvents()로 꺼내 SoundPlayer에 넘긴다.
export type WorldEvent = 'jump' | 'death' | 'checkpoint' | 'clear';
// 함정 발동 이벤트(docs/game-design.md "소리"의 함정 효과음 표). 위치가 없는 WorldEvent와 달리 일어난 영역을 함께 넘겨,
// GameController가 화면 밖 소리 규칙으로 거르고(뒤늦게 화면 밖에서 일어난 일은 소리를 내지 않음) 연출에도 쓴다.
export type TrapEventKind = 'spring' | 'fling' | 'collapse' | 'slam' | 'spikes' | 'warning' | 'arrow' | 'gem' | 'reverse' | 'shadow' | 'boulder';
export interface TrapEvent { readonly kind: TrapEventKind; readonly rect: Rect }
// time은 이번 런의 경과 시간(초, 0.1초 단위 내림). runDeaths는 이번 런의 사망 수 — deaths(FALLS)는 수동 재시작에도 누적된다.
// deathKind는 가장 최근 사망의 원인 종류(원인 없는 낙사·수동 재시작 뒤에는 null) — 스크린 리더 사망 알림에 놀리는 문구를 붙인다.
// runDeathsByKind는 이번 런의 사망을 원인별로 센 것(원인 없는 낙사는 'fall') — 합계가 runDeaths와 같다(클리어 화면의 당한 함정 통계).
export interface GameSnapshot {
  x: number; y: number; grounded: boolean; deaths: number; cleared: boolean; checkpoint: boolean; time: number; runDeaths: number;
  deathKind: DeathCauseKind | null; runDeathsByKind: Partial<Record<DeathStatKind, number>>;
  // deathRepeat: 가장 최근 사망 자리(이번 런 사망 표식)에서 이번 런에 죽은 횟수 — 반복 사망 문구용(원인 없는 사망·재시작 뒤엔 0).
  deathRepeat: number;
}
// 낙하 발판/숨겨진 블록처럼 접촉 후 유예 시간이 지나면 솔리드 속성을 잃는 함정의 공통 상태.
export interface CollapsingSolidState { readonly rect: Rect; solid: boolean; timer: number | null }
// 갑자기 출현하는 적: 트리거 진입 전(enemy=null, warningTimer=null) -> 경고 중(warningTimer 카운트다운)
// -> 등장(enemy 생성, warningTimer=null로 복귀). 등장 후에는 일반 적과 동일하게 behaves.
export interface AmbushState { readonly config: AmbushEnemy; warningTimer: number | null; enemy: Enemy | null }
// 조건부 함정 트리거: 영역에 겹쳐 있는 동안 dwellTime이 누적되고, 벗어나면 0으로 되돌아간다
// ("체류" 조건이므로 연속으로 머물러야 한다). 기준 시간을 넘기면 발동.
export interface ConditionalTrapState { readonly zone: Rect; dwellTime: number }

function isStandingOn(player: Player, rect: Rect): boolean {
  return player.grounded && player.x < rect.x + rect.width && player.x + player.width > rect.x
    && Math.abs(player.y + player.height - rect.y) < 0.5;
}

function isTouchingSide(player: Player, rect: Rect): boolean {
  const verticalOverlap = player.y < rect.y + rect.height && player.y + player.height > rect.y;
  const touchingLeft = Math.abs(player.x + player.width - rect.x) < 0.5;
  const touchingRight = Math.abs(player.x - (rect.x + rect.width)) < 0.5;
  return verticalOverlap && (touchingLeft || touchingRight);
}

function createCollapsingSolids(rects: readonly Rect[]): CollapsingSolidState[] {
  return rects.map((rect) => ({ rect, solid: true, timer: null }));
}

function createEnemies(level: Level): Enemy[] {
  return level.enemies.map((e) => createEnemy(e.minX, e.maxX, e.y));
}

function createAmbushes(level: Level): AmbushState[] {
  return level.ambushes.map((config) => ({ config, warningTimer: null, enemy: null }));
}

function createConditionalTraps(level: Level): ConditionalTrapState[] {
  return level.conditionalTraps.map((c) => ({ zone: c.zone, dwellTime: 0 }));
}

// 접촉 시 타이머를 시작하고, 유예 시간이 지나면 솔리드 속성을 제거한다.
// grounded 보정은 여기서 하지 않는다 — 플레이어가 다른 솔리드에도 걸쳐 있을 수 있어
// "이 함정 하나"만 보고 지우면 틀릴 수 있다(Codex 리뷰: ground1a와 숨겨진 블록 경계에
// 걸쳐 서 있을 때 블록이 붕괴하면 고정 바닥이 받치고 있어도 점프가 무시되던 버그).
// 대신 모든 붕괴 처리가 끝난 뒤 World.update에서 남아있는 솔리드 전체를 기준으로 한 번에 재확인한다.
// 이번 스텝에 무너졌으면 true — 낙사 원인(사망 직전 3초 안에 발동한 함정)을 기록하는 데 쓴다.
function updateCollapsing(state: CollapsingSolidState, triggered: boolean, delay: number, dt: number): boolean {
  if (!state.solid) return false;
  if (state.timer === null && triggered) state.timer = delay;
  if (state.timer !== null) {
    state.timer -= dt;
    if (state.timer <= 0) { state.solid = false; return true; }
  }
  return false;
}

// #6 사라지는 땅: 밟는 순간(elapsed = 0) 구간 시작점에서 전선이 출발하고, i번째 칸은
// elapsed ≥ (i + 1) × VANISH_TILE / VANISH_SPEED초에 통째로 사라진다. tilesGone은 앞에서부터 사라진 칸 수.
export interface VanishingGroundState { readonly rect: Rect; elapsed: number | null; tilesGone: number }
// #7 투명 블록: 위로 이동 중에 아랫면에 닿으면 visible이 되고, 그때부터 일반 솔리드다.
export interface InvisibleBlockState { readonly rect: Rect; visible: boolean }
// #9 떨어지는 천장: idle(솔리드) → armed(트리거 후 0.1초) → falling(솔리드 아님, 닿으면 즉사) → landed(솔리드 장애물).
// 구덩이로 떨어지면 gone.
export interface FallingCeilingState {
  readonly config: FallingCeiling; y: number; vy: number; phase: 'idle' | 'armed' | 'falling' | 'landed' | 'gone'; timer: number;
}

// #8 도망가는 발판: idle → moving(0.2초 동안 to로 선형 이동) → moved. 언제나 현재 위치의 솔리드다.
export interface DodgingPlatformState { readonly config: DodgingPlatform; x: number; y: number; elapsed: number | null }
// #10 솟아오르는 가시: 한 번 솟으면 그 목숨 동안 유지된다.
export interface PopUpSpikeState { readonly config: PopUpSpike; raised: boolean }
// #12 도망가는 목표: 현재 목표 위치와, 이동 중이면 출발·도착과 경과 시간. hopIndex는 다음에 쓸 goalHops 번호.
export interface GoalState { rect: Rect; hopIndex: number; move: { from: Rect; to: Rect; elapsed: number } | null }

// #13 하늘에서 쏟아지는 적. 그룹은 트리거 진입 뒤 경과 시간(elapsed)을 세고, 적마다
// idle → warning(delay부터 SKY_DROP_WARNING초) → falling(중력) → patrolling(착지 후 일반 적처럼 왕복) 또는 gone(구덩이 아래).
// 중력은 이 적의 등장 단계에만 있다 — 일반 왕복 적·갑자기 출현하는 적에는 없다(traps-spec "적 충돌 규칙").
export interface SkyDropEnemyState { readonly drop: SkyDrop; phase: 'idle' | 'warning' | 'falling' | 'patrolling' | 'gone'; enemy: Enemy | null; vy: number }
export interface SkyDropGroupState { readonly config: SkyDropGroup; elapsed: number | null; readonly enemies: SkyDropEnemyState[] }

export function vanishingTileCount(rect: Rect): number { return Math.ceil(rect.width / VANISH_TILE); }
export function vanishingTile(rect: Rect, i: number): Rect {
  return { x: rect.x + i * VANISH_TILE, y: rect.y, width: Math.min(VANISH_TILE, rect.width - i * VANISH_TILE), height: rect.height };
}
export function ceilingRect(c: FallingCeilingState): Rect { return { ...c.config.block, y: c.y }; }

export function dodgingRect(d: DodgingPlatformState): Rect { return { ...d.config.platform, x: d.x, y: d.y }; }
function createDodgingPlatforms(level: Level): DodgingPlatformState[] {
  return level.dodgingPlatforms.map((config) => ({ config, x: config.platform.x, y: config.platform.y, elapsed: null }));
}
function createPopUpSpikes(level: Level): PopUpSpikeState[] {
  return level.popUpSpikes.map((config) => ({ config, raised: false }));
}
function createGoal(level: Level): GoalState { return { rect: level.goal, hopIndex: 0, move: null }; }
function createSkyDrops(level: Level): SkyDropGroupState[] {
  return level.skyDrops.map((config) => ({
    config, elapsed: null, enemies: config.drops.map((drop) => ({ drop, phase: 'idle', enemy: null, vy: 0 })),
  }));
}
// 사망 원인 표시 영역: 움직이는 적 대신 트리거와 떨어지는 x 위치들(트리거 높이만큼)을 합친 영역.
function skyDropArea(group: SkyDropGroup): Rect {
  return group.drops.reduce<Rect>((area, d) => union(area, { x: d.x, y: group.trigger.y, width: ENEMY_WIDTH, height: group.trigger.height }), group.trigger);
}

// #17 뒷걸음 스프링 바닥: 한 번 튕긴 뒤에는 그 목숨 동안 눌린 스프링 모양으로 그린다(bounced).
export interface SpringFloorState { readonly config: SpringFloor; bounced: boolean }
function createSpringFloors(level: Level): SpringFloorState[] {
  return level.springFloors.map((config) => ({ config, bounced: false }));
}
// #19 따라오는 돌덩이: idle(트리거 전) → rolling(x가 오른쪽으로 180px/s) → gone(끝 x 도달). 그 목숨 동안 한 번만 굴러온다.
export interface BoulderState { readonly config: Boulder; phase: 'idle' | 'rolling' | 'gone'; x: number }
function createBoulders(level: Level): BoulderState[] {
  return level.boulders.map((config) => ({ config, phase: 'idle', x: config.startX }));
}
export function boulderRect(b: BoulderState): Rect { return { x: b.x, y: b.config.y, width: BOULDER_SIZE, height: BOULDER_SIZE }; }
// 사망 원인 표시 영역: 트리거와 굴러간 길(시작 x부터 끝 x까지)을 합친 영역.
function boulderArea(b: Boulder): Rect {
  return union(b.trigger, { x: b.startX, y: b.y, width: b.endX - b.startX, height: BOULDER_SIZE });
}
// #31 적이 나오는 파이프: idle → warning(경고) → emerging(입구에서 올라옴) → walking(왼쪽으로 걸으며 떨어지고 착지) →
// patrolling(파이프 왼쪽에 착지한 뒤 일반 적처럼 왕복). 떨어져 월드 아래로 나가면 gone.
export interface PipeEnemyState { readonly config: PipeEnemy; phase: 'idle' | 'warning' | 'emerging' | 'walking' | 'patrolling' | 'gone'; timer: number; enemy: Enemy | null; vy: number }
function createPipeEnemies(level: Level): PipeEnemyState[] {
  return level.pipeEnemies.map((config) => ({ config, phase: 'idle', timer: 0, enemy: null, vy: 0 }));
}
// 판정 영역: 올라오는 동안은 입구 위로 나온 부분만.
export function pipeEnemyRect(s: PipeEnemyState): Rect | null {
  const e = s.enemy;
  if (!e) return null;
  return s.phase === 'emerging' ? { x: e.x, y: e.y, width: e.width, height: s.config.pipe.y - e.y } : e;
}
function pipeEnemyArea(c: PipeEnemy): Rect {
  return union(union(c.trigger, c.pipe), { x: c.minX, y: c.pipe.y + c.pipe.height - ENEMY_HEIGHT, width: c.maxX - c.minX, height: ENEMY_HEIGHT });
}
// #32 가라앉는 파이프: idle → armed(윗면에 선 뒤 유예) → sinking(offset만큼 아래로) → gone. plug는 파이프 아래를 메운 땅 기둥.
export interface SinkingPipeState { readonly config: SinkingPipe; readonly plug: Rect; phase: 'idle' | 'armed' | 'sinking' | 'gone'; timer: number; offset: number }
function createSinkingPipes(level: Level): SinkingPipeState[] {
  return level.sinkingPipes.map((config) => {
    const top = config.pipe.y + config.pipe.height;
    return { config, plug: { x: config.pipe.x, y: top, width: config.pipe.width, height: level.height - top }, phase: 'idle', timer: 0, offset: 0 };
  });
}
// 지금 위치의 파이프와 땅 기둥(사라졌으면 빈 목록).
export function sinkingPipeRects(s: SinkingPipeState): Rect[] {
  if (s.phase === 'gone') return [];
  return [{ ...s.config.pipe, y: s.config.pipe.y + s.offset }, { ...s.plug, y: s.plug.y + s.offset }];
}
// #33 굴러 내려오는 돌: idle → waiting(나타나 멈춤) → rolling(왼쪽으로 구르며 떨어지고 착지) → gone.
export interface RollingStoneState { readonly config: RollingStone; phase: 'idle' | 'waiting' | 'rolling' | 'gone'; timer: number; x: number; y: number; vy: number }
function createRollingStones(level: Level): RollingStoneState[] {
  return level.rollingStones.map((config) => ({ config, phase: 'idle', timer: 0, x: config.x, y: config.y, vy: 0 }));
}
export function stoneRect(s: RollingStoneState): Rect { return { x: s.x, y: s.y, width: STONE_SIZE, height: STONE_SIZE }; }
function stoneArea(c: RollingStone, level: Level): Rect {
  const base = Math.max(...level.hills.filter((h) => h.x <= c.x && c.x < h.x + h.topWidth + 2 * (h.steps - 1) * h.stepWidth).map((h) => h.y), c.y + STONE_SIZE);
  return union(c.trigger, { x: c.endX, y: c.y, width: c.x + STONE_SIZE - c.endX, height: base - c.y });
}
// #20 가짜 벽: 플레이어가 한 번 겹치면 그 목숨 동안 반투명하게 그린다(revealed). 솔리드가 아니다.
export interface FakeWallState { readonly rect: Rect; revealed: boolean }
// #21 미끼 보물: 처음 닿으면 사라진다(taken, 그 목숨 동안 유지).
export interface BaitGemState { readonly config: BaitGem; taken: boolean }
export function gemRect(g: BaitGem): Rect { return { x: g.x, y: g.y, width: GEM_SIZE, height: GEM_SIZE }; }
// #23 착지 예측 가시: 구역 안에서 처음 뛴 순간 fired, 착지면이 있었으면 spikes(솟은 가시). 그 목숨 동안 유지.
// armed는 플레이어가 가시와 처음으로 겹치지 않게 된 뒤 true — 제자리 점프는 솟는 순간 플레이어가 가시 위에 있어,
// 바로 위험하게 하면 공중에서 비킬 틈도 없이 발동 스텝에 죽는다.
export interface LandingSpikeState { readonly zone: Rect; fired: boolean; spikes: Rect | null; armed: boolean }
// #22 따라 하는 그림자: idle → active(트리거한 스텝부터 위치 기록) → gone(끝 x를 넘음). steps는 트리거 뒤 기록한 스텝 수,
// origin은 트리거한 순간의 위치(SHADOW_DELAY_STEPS번째 스텝 전까지 충돌 없는 흐린 윤곽을 그릴 자리), body는 SHADOW_DELAY_STEPS번째
// 스텝부터 충돌하는 그림자의 위치(SHADOW_DELAY_STEPS스텝 전 기록). trail은 아직 재생하지 않은 기록만 담아 최대 SHADOW_DELAY_STEPS개를 넘지 않는다.
export interface ShadowState {
  readonly config: Shadow; phase: 'idle' | 'active' | 'gone'; steps: number;
  origin: { x: number; y: number } | null; body: { x: number; y: number } | null; readonly trail: { x: number; y: number }[];
}
function createShadows(level: Level): ShadowState[] {
  return level.shadows.map((config) => ({ config, phase: 'idle', steps: 0, origin: null, body: null, trail: [] }));
}
export function shadowRect(pos: { x: number; y: number }): Rect { return { x: pos.x, y: pos.y, width: PLAYER_WIDTH, height: PLAYER_HEIGHT }; }
// #25 내려오는 천장: idle → descending(트리거 뒤 일정 속도) → stopped(아랫면이 floorY). 언제나 현재 위치의 솔리드다.
export interface DescendingCeilingState { readonly config: DescendingCeiling; phase: 'idle' | 'descending' | 'stopped'; y: number }
function createDescendingCeilings(level: Level): DescendingCeilingState[] {
  return level.descendingCeilings.map((config) => ({ config, phase: 'idle', y: config.block.y }));
}
export function descendingRect(c: DescendingCeilingState): Rect { return { ...c.config.block, y: c.y }; }
// #34 내려오는 셔터 문: 트리거 스텝부터 SHUTTER_DROP_SPEED로 바닥까지 닫혀(겹치면 깔림) SHUTTER_CLOSED_TIME 동안 닫혀 있다가
// SHUTTER_RISE_SPEED로 처음 높이까지 올라간 뒤 그 목숨 동안은 열려 있다. 문은 언제나 현재 위치의 솔리드다.
// 380px/s: 트리거(문 앞 24px)에서 달려 들어오는 플레이어가 문 아래로 다 들어간 뒤에야 아랫면이 머리 높이를 지난다 — 더 빠르면 닫히는 문이
// 벽처럼 앞을 막아 깔리지 않는다.
export const SHUTTER_DROP_SPEED = 380;
export const SHUTTER_CLOSED_TIME = 1.0;
export const SHUTTER_RISE_SPEED = 160;
export interface ShutterDoorState { readonly config: ShutterDoor; phase: 'open' | 'closing' | 'closed' | 'opening' | 'done'; y: number; timer: number }
function createShutterDoors(level: Level): ShutterDoorState[] {
  return level.shutterDoors.map((config) => ({ config, phase: 'open', y: config.door.y, timer: 0 }));
}
export function shutterRect(s: ShutterDoorState): Rect { return { ...s.config.door, y: s.y }; }
// #35 들리는 다리: 트리거 스텝에 건너편 끝을 축으로 세워져(구덩이 위 바닥이 사라짐), 그 뒤로 BRIDGE_UP_TIME 서 있고
// BRIDGE_DOWN_TIME 놓여 있기를 반복한다(2026-12-01 프로젝트 오너 결정 — 셔터 문의 "기다리기"와 달리 놓이는 박자에 맞춰 바로 건너야 함).
// 놓인 동안은 다리, 선 동안은 건너편 끝에 선 판이 솔리드다. 처음 트리거 전(down)은 놓여 있다.
export const BRIDGE_UP_TIME = 1.2;
export const BRIDGE_DOWN_TIME = 1.8;
export interface DrawbridgeState { readonly config: Drawbridge; phase: 'down' | 'up' | 'lowered'; timer: number }
function createDrawbridges(level: Level): DrawbridgeState[] {
  return level.drawbridges.map((config) => ({ config, phase: 'down', timer: 0 }));
}
// 선 다리: 건너편 끝에 다리 길이만큼 위로 선 판(두께는 놓였을 때의 높이).
export function raisedBridgeRect(b: Drawbridge): Rect {
  const { bridge } = b;
  return { x: bridge.x + bridge.width - bridge.height, y: bridge.y + bridge.height - bridge.width, width: bridge.height, height: bridge.width };
}
export function drawbridgeRect(d: DrawbridgeState): Rect { return d.phase === 'up' ? raisedBridgeRect(d.config) : d.config.bridge; }
// #27 박자 발판의 t초 상태: 나타나 있는지와, 사라지기 0.3초 전 깜박임 구간인지. World와 렌더러가 같은 계산을 쓴다.
export function rhythmPhase(r: RhythmPlatform, t: number): { solid: boolean; warning: boolean } {
  const phase = (((t + r.offset) % r.period) + r.period) % r.period;
  const solid = phase < r.onDuration - 1e-6; // 1/60 누적 오차로 경계 스텝이 흔들리지 않게
  return { solid, warning: solid && phase >= r.onDuration - RHYTHM_WARNING - 1e-6 };
}
// #26 화살 발사대: 트리거 뒤 경과 시간(elapsed, 트리거 스텝 포함)을 세고, 화살마다 idle → warning(delay부터 0.4초)
// → flying(fromX에서 나타난 스텝은 움직이지 않음) → gone(toX 도달). 그 목숨 동안 한 번만 발동한다.
export interface ArrowState { readonly arrow: Arrow; phase: 'idle' | 'warning' | 'flying' | 'gone'; x: number }
export interface ArrowTrapState { readonly config: ArrowTrap; elapsed: number | null; readonly arrows: ArrowState[] }
function createArrowTraps(level: Level): ArrowTrapState[] {
  return level.arrowTraps.map((config) => ({ config, elapsed: null, arrows: config.arrows.map((arrow) => ({ arrow, phase: 'idle', x: arrow.fromX })) }));
}
export function arrowRect(a: ArrowState): Rect { return { x: a.x, y: a.arrow.y, width: ARROW_WIDTH, height: ARROW_HEIGHT }; }
// 사망 원인 표시 영역: 트리거와, 그 발사대의 모든 화살이 날아가는 길을 합친 영역.
function arrowTrapArea(t: ArrowTrap): Rect {
  return t.arrows.reduce<Rect>((area, a) => union(area, { x: Math.min(a.fromX, a.toX), y: a.y, width: Math.abs(a.toX - a.fromX) + ARROW_WIDTH, height: ARROW_HEIGHT }), t.trigger);
}
// #29 따라 뛰는 적: 일반 왕복 적에 점프 상태(vy, airborne)만 더한다. 중력은 뛰는 동안에만 받는다(traps-spec "적 충돌 규칙" 예외).
export interface MirrorEnemyState { readonly config: MirrorEnemy; readonly enemy: Enemy; vy: number; airborne: boolean }
function createMirrorEnemies(level: Level): MirrorEnemyState[] {
  return level.mirrorEnemies.map((config) => ({ config, enemy: createEnemy(config.minX, config.maxX, config.y), vy: 0, airborne: false }));
}
// 사망 원인 표시 영역: 왕복 구간과 점프 높이(v²/2g)를 합친 영역.
function mirrorArea(m: MirrorEnemy): Rect {
  const apex = (m.jumpSpeed * m.jumpSpeed) / (2 * GRAVITY);
  return { x: m.minX, y: m.y - apex, width: m.maxX - m.minX, height: apex + ENEMY_HEIGHT };
}
// #30 세 번째 착지에 무너지는 발판: 공중에서 착지한 횟수(count)와 아직 솔리드인지.
export interface CountingPlatformState { readonly config: CountingPlatform; count: number; solid: boolean }
function createCountingPlatforms(level: Level): CountingPlatformState[] {
  return level.countingPlatforms.map((config) => ({ config, count: 0, solid: true }));
}
// #14 가짜 클리어: 바닥이 꺼졌는지(그 목숨 동안 유지).
export interface FakeGoalState { readonly config: FakeGoal; collapsed: boolean }
function createFakeGoals(level: Level): FakeGoalState[] {
  return level.fakeGoals.map((config) => ({ config, collapsed: false }));
}
const FAKE_CLEAR_RELEASE = 80; // #14 깃발 영역 좌우로 이만큼 밖으로 나가면 가짜 클리어가 풀린다
// 강제 비행(#15·#17 공통): 비행 중에는 좌우 입력 대신 vx를 넣는다. launched는 발동한 스텝 표시 — 그 스텝은 착지로 보지 않는다.
export interface ForcedFlightState { readonly vx: number; launched: boolean }
// #16 좌우 반전: 지금 겹쳐 있는 구역. 구역을 벗어나면(어느 쪽으로든) 바로 풀리고, 다시 들어오면 다시 걸린다.
export interface ReverseState { readonly zone: Rect }

function createVanishingGrounds(level: Level): VanishingGroundState[] {
  return level.vanishingGrounds.map((rect) => ({ rect, elapsed: null, tilesGone: 0 }));
}
function createInvisibleBlocks(level: Level): InvisibleBlockState[] {
  return level.invisibleBlocks.map((rect) => ({ rect, visible: false }));
}
function createFallingCeilings(level: Level): FallingCeilingState[] {
  return level.fallingCeilings.map((config) => ({ config, y: config.block.y, vy: 0, phase: 'idle', timer: 0 }));
}

// 함정으로 사망한 직후, 원인이 된 함정의 영역을 강조 표시하는 상태(docs/traps-spec.md "공통 규칙"의 사망 원인 표시).
// remaining은 update(고정 스텝)에서, 그리고 그 영역이 화면에 보이는 동안에만 줄어든다 — 일시정지 중이나
// 체크포인트 없이 먼 시작점에서 재시작해 영역이 화면 밖에 있을 때는 플레이어가 볼 때까지 남는다.
// 사망 원인의 종류. 놀리는 사망 메시지(docs/game-design.md)를 고르는 데 쓴다 — 문구 자체는 렌더링 쪽(rendering/taunts.ts)에 있다.
export type DeathCauseKind =
  | 'hiddenBlock' | 'fallingPlatform' | 'ambush' | 'hazard' | 'conditional' | 'enemy'
  | 'vanishingGround' | 'invisibleBlock' | 'dodgingPlatform' | 'fallingCeiling' | 'popUpSpikes'
  | 'fakeCheckpoint' | 'fleeingGoal' | 'skyDrop' | 'flingJump' | 'reverseZone' | 'fakeClear' | 'boulder' | 'baitGem' | 'landingSpikes' | 'shadow' | 'heavyShoes' | 'ice' | 'descendingCeiling' | 'shutterDoor' | 'drawbridge' | 'hiddenConveyor' | 'fakePit' | 'rhythmPlatform' | 'arrow' | 'mirrorEnemy' | 'countingPlatform' | 'pipeEnemy' | 'sinkingPipe' | 'rollingStone';
// 놀리는 문구의 종류: 사망 원인 + 죽지 않는 문구(17번 스프링 바닥이 튕길 때, 21번 미끼 보물을 먹을 때 같은 자리에 띄운다).
export type TauntKind = DeathCauseKind | 'springFloor' | 'baitGemPickup';
// 당한 함정 통계의 종류: 사망 원인 + 원인 없는 낙사.
export type DeathStatKind = DeathCauseKind | 'fall';
export interface DeathCause { readonly rect: Rect; readonly kind: DeathCauseKind }
// 이번 런의 사망 표식: 발밑 가운데 위치와 그 자리에서 죽은 횟수.
export interface DeathMark { readonly x: number; readonly y: number; count: number }
// 사망 자리를 표식 목록에 더한다: 가로·세로 DEATH_MARK_MERGE 안의 표식이 있으면 그 횟수를 늘린다. 이번 런 표식과
// 누적 사망 기록(core/deathLogStore.ts)이 같은 규칙을 쓴다. 새 자리이고 목록이 limit개에 닿았으면 더하지 않고 false를 돌려준다.
export function addDeathMarkAt(marks: DeathMark[], x: number, y: number, limit = Infinity): boolean {
  const near = marks.find((m) => Math.abs(m.x - x) <= DEATH_MARK_MERGE && Math.abs(m.y - y) <= DEATH_MARK_MERGE);
  if (near) { near.count++; return true; }
  if (marks.length >= limit) return false;
  marks.push({ x, y, count: 1 });
  return true;
}
export interface DeathCauseState { readonly rect: Rect; readonly kind: DeathCauseKind; remaining: number }

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

// 움직이는 적은 적 자체 대신 그 적이 다니는 구간을 원인으로 표시한다(재시작하면 적 위치가 초기화되므로).
function patrolArea(e: Enemy): Rect {
  return { x: e.minX, y: e.y, width: e.maxX - e.minX, height: e.height };
}

function isOnScreen(rect: Rect, playerX: number, levelWidth: number): boolean {
  const left = cameraX(playerX, VIEW_WIDTH, levelWidth);
  return rect.x < left + VIEW_WIDTH && rect.x + rect.width > left;
}

// #23 점프 궤적 예측: 출발 상태(점프 직후 속도와 수평 속도)에서 입력을 유지한다고 보고 update와 같은 순서
// (중력 → 충돌 이동 → 레벨 가로 범위 고정)로 고정 스텝을 진행한다. 착지 상태(구덩이로 떨어지거나 상한까지 착지하지
// 않으면 null)와, 그때까지 지나간 수평 범위(minX ~ maxX, 플레이어 폭 포함)를 돌려준다 — World의 가시 위치와
// 배치 규칙 테스트(예측 궤적 범위 안에 상태가 바뀌는 솔리드 금지)가 같은 계산을 쓴다.
export function simulateJump(start: Player, solids: readonly Rect[], level: Pick<Level, 'width' | 'height'>, dt: number, platforms: readonly Rect[] = []): { landing: Player | null; minX: number; maxX: number } {
  const sim: Player = { ...start };
  let minX = sim.x, maxX = sim.x + sim.width;
  for (let i = 0; i < LANDING_PREDICTION_STEPS; i++) {
    sim.vx = start.vx; // 충돌 이동은 벽에 막히면 vx를 0으로 만든다 — update처럼 매 스텝 입력 속도를 다시 넣는다
    sim.vy = Math.min(MAX_FALL_SPEED, sim.vy + GRAVITY * dt);
    moveWithCollisions(sim, solids, sim.vx * dt, sim.vy * dt, platforms);
    sim.x = Math.max(0, Math.min(level.width - sim.width, sim.x));
    minX = Math.min(minX, sim.x); maxX = Math.max(maxX, sim.x + sim.width);
    if (sim.grounded) return { landing: sim, minX, maxX };
    if (sim.y > level.height + 100) break; // 구덩이로 떨어지는 궤적
  }
  return { landing: null, minX, maxX };
}

// 목숨마다 새로 만드는 함정·적 상태 전체. 생성자와 reset()이 같은 createLifeState로 만든다 — 예전에는 두 곳에 같은 목록을
// 따로 적어, 함정을 더할 때 한쪽을 빠뜨리면 재시작해도 그 함정이 초기화되지 않을 수 있었다. 새 함정 상태는 여기 한 곳에 더한다
// (World가 LifeState를 구현하므로 빠뜨리면 컴파일 오류).
export interface LifeState {
  fallingPlatforms: CollapsingSolidState[];
  hiddenBlocks: CollapsingSolidState[];
  enemies: Enemy[];
  ambushes: AmbushState[];
  conditionalTraps: ConditionalTrapState[];
  vanishingGrounds: VanishingGroundState[];
  invisibleBlocks: InvisibleBlockState[];
  fallingCeilings: FallingCeilingState[];
  dodgingPlatforms: DodgingPlatformState[];
  popUpSpikes: PopUpSpikeState[];
  goal: GoalState;
  skyDrops: SkyDropGroupState[];
  springFloors: SpringFloorState[];
  fakeGoals: FakeGoalState[];
  boulders: BoulderState[];
  fakeWalls: FakeWallState[];
  baitGems: BaitGemState[];
  landingSpikes: LandingSpikeState[];
  shadows: ShadowState[];
  descendingCeilings: DescendingCeilingState[];
  shutterDoors: ShutterDoorState[];
  drawbridges: DrawbridgeState[];
  arrowTraps: ArrowTrapState[];
  mirrorEnemies: MirrorEnemyState[];
  countingPlatforms: CountingPlatformState[];
  pipeEnemies: PipeEnemyState[];
  sinkingPipes: SinkingPipeState[];
  rollingStones: RollingStoneState[];
}
export function createLifeState(level: Level): LifeState {
  return {
    fallingPlatforms: createCollapsingSolids(level.fallingPlatforms),
    hiddenBlocks: createCollapsingSolids(level.hiddenBlocks),
    enemies: createEnemies(level),
    ambushes: createAmbushes(level),
    conditionalTraps: createConditionalTraps(level),
    vanishingGrounds: createVanishingGrounds(level),
    invisibleBlocks: createInvisibleBlocks(level),
    fallingCeilings: createFallingCeilings(level),
    dodgingPlatforms: createDodgingPlatforms(level),
    popUpSpikes: createPopUpSpikes(level),
    goal: createGoal(level),
    skyDrops: createSkyDrops(level),
    springFloors: createSpringFloors(level),
    fakeGoals: createFakeGoals(level),
    boulders: createBoulders(level),
    fakeWalls: level.fakeWalls.map((rect) => ({ rect, revealed: false })),
    baitGems: level.baitGems.map((config) => ({ config, taken: false })),
    landingSpikes: level.landingSpikeZones.map((zone) => ({ zone, fired: false, spikes: null, armed: false })),
    shadows: createShadows(level),
    descendingCeilings: createDescendingCeilings(level),
    shutterDoors: createShutterDoors(level),
    drawbridges: createDrawbridges(level),
    arrowTraps: createArrowTraps(level),
    mirrorEnemies: createMirrorEnemies(level),
    countingPlatforms: createCountingPlatforms(level),
    pipeEnemies: createPipeEnemies(level),
    sinkingPipes: createSinkingPipes(level),
    rollingStones: createRollingStones(level),
  };
}

export class World implements LifeState {
  player: Player;
  deaths = 0;
  cleared = false;
  fallingPlatforms!: CollapsingSolidState[];
  hiddenBlocks!: CollapsingSolidState[];
  enemies!: Enemy[];
  ambushes!: AmbushState[];
  conditionalTraps!: ConditionalTrapState[];
  vanishingGrounds!: VanishingGroundState[];
  invisibleBlocks!: InvisibleBlockState[];
  fallingCeilings!: FallingCeilingState[];
  dodgingPlatforms!: DodgingPlatformState[];
  popUpSpikes!: PopUpSpikeState[];
  goal!: GoalState;
  skyDrops!: SkyDropGroupState[];
  springFloors!: SpringFloorState[];
  fakeGoals!: FakeGoalState[];
  boulders!: BoulderState[];
  fakeWalls!: FakeWallState[];
  baitGems!: BaitGemState[];
  landingSpikes!: LandingSpikeState[];
  shadows!: ShadowState[];
  descendingCeilings!: DescendingCeilingState[];
  shutterDoors!: ShutterDoorState[];
  drawbridges!: DrawbridgeState[];
  arrowTraps!: ArrowTrapState[];
  mirrorEnemies!: MirrorEnemyState[];
  countingPlatforms!: CountingPlatformState[];
  pipeEnemies!: PipeEnemyState[];
  sinkingPipes!: SinkingPipeState[];
  rollingStones!: RollingStoneState[];
  // #14 가짜 클리어 중이면 그 깃발과, 닿은 순간의 표시용 런 시간. 화면에는 진짜 클리어처럼 시간이 멈춘 것으로 보이지만
  // 실제 런 시간(runTime)은 계속 흐르고 기록도 저장하지 않는다.
  fakeClear: { readonly goal: FakeGoalState; readonly time: number } | null = null;
  flight: ForcedFlightState | null = null;
  reverse: ReverseState | null = null;
  // #16 이번 목숨에 이미 걸려 본 구역 — 반전 소리는 구역마다 처음 걸릴 때 한 번만 낸다. 경계에서 →를 누르면 들락날락하며
  // 매 몇 스텝마다 다시 걸리므로, 걸릴 때마다 내면 소리가 연달아 울린다.
  private reverseHeard = new Set<Rect>();
  // #24 이동을 마친 위치가 무거운 신발 구역 안이면 true — 렌더러가 "⤓" 표시를 띄운다.
  heavyShoes = false;
  // 점프 입력 버퍼에 남은 스텝 수(0이면 없음). 목숨이 바뀌면 비운다.
  private jumpBuffer = 0;
  // 코요테 타임에 남은 스텝 수. 바닥에 서서 끝난 스텝마다 채우고, 점프·트램펄린·발밑이 사라짐에서는 0으로 비운다
  // (스프링·날려버리는 점프의 강제 비행 중에는 applyInput이 코요테 점프를 막고, 비행은 착지로만 끝난다).
  private coyote = 0;
  // 마지막으로 바닥에 서서 끝난 스텝의 자리와 그곳이 진흙이었는지. 코요테 점프는 이 자리에서 뛴 것으로 판정한다.
  private lastGround: { readonly rect: Rect; readonly mud: boolean } | null = null;
  // #27 이번 목숨이 시작된 뒤 흐른 시뮬레이션 시간 — 박자 발판의 박자는 목숨마다 처음부터 시작한다.
  lifeTime = 0;
  activeCheckpoint: { x: number; y: number } | null = null;
  deathCause: DeathCauseState | null = null;
  // 낙사형 함정(1·2번)이 마지막으로 발동한 영역과 시각(clock). 3초 안에 낙사하면 이것을 원인으로 표시한다.
  private lastFallTrap: { cause: DeathCause; at: number } | null = null;
  // 놀리는 사망 메시지: 원인이 있는 사망 직후 2초(고정 스텝에서만 감소). lastDeathKind는 스냅샷용으로 다음 사망까지 남긴다.
  // repeat: 그 자리에서 이번 런에 죽은 횟수(반복 사망 문구 — rendering/taunts.ts의 repeatLine). 죽지 않는 문구(스프링·보석)는 1.
  taunt: { readonly kind: TauntKind; remaining: number; readonly repeat: number } | null = null;
  private lastDeathKind: DeathCauseKind | null = null;
  private lastDeathRepeat = 0;
  // 런 시간과 달리 클리어 뒤에도 흐르는 시뮬레이션 시계 — 낙사 원인의 3초 판정에만 쓴다.
  private clock = 0;
  // 기록용 "런": 수동 재시작(R)으로만 새로 시작한다. 사망은 체크포인트에서 이어 가므로 런을 끊지 않는다.
  // 시간은 update(고정 스텝)에서만 쌓이므로 일시정지 중에는 흐르지 않는다. 클리어하면 런이 끝나 더 쌓이지 않는다.
  runTime = 0;
  runDeaths = 0;
  private runDeathsByKind: Partial<Record<DeathStatKind, number>> = {};
  private runComplete = false;
  // 이번 런의 사망 위치(docs/game-design.md "기록"): 발밑 가운데. 가까운 자리(DEATH_MARK_MERGE 안)의 사망은 한 표식으로 합쳐 센다.
  // 런과 함께 수동 재시작(R)으로 비우고, 다음 레벨은 새 World라 비어서 시작한다. 렌더러가 읽기만 한다.
  deathMarks: DeathMark[] = [];
  // 마지막으로 센 사망(이번 런 사망 수에 들어간 것)의 자리와 원인. 컨트롤러가 'death' 이벤트에서 읽어 누적 기록에 더한다.
  // 세지 않는 사망(클리어 뒤)이나 수동 재시작(R)이면 null.
  lastDeath: { readonly x: number; readonly y: number; readonly kind: DeathStatKind } | null = null;
  // 마지막으로 땅에 서 있던 발밑 높이 — 구덩이 낙사의 표식은 화면 아래가 아니라 떨어진 바닥 높이에 둔다.
  private lastFootY = 0;
  private events: WorldEvent[] = [];
  private trapEvents: TrapEvent[] = [];
  // 움직이지 않는 지형(바닥·블록·파이프·언덕 기둥). 레벨마다 한 번 만든다.
  readonly terrain: readonly Rect[];
  // 레벨 의존 상태는 필드 초기화식이 아니라 생성자에서 만든다 — 초기화식은 매개변수 속성(this.level)이
  // 할당되기 전에 실행되기 때문이다.
  constructor(readonly level: Level) {
    this.player = createPlayer(level.spawn.x, level.spawn.y);
    this.lastFootY = level.spawn.y + this.player.height;
    this.terrain = staticSolids(level);
    // 목숨마다 새로 만드는 상태(필드 선언의 !는 여기서 채우기 때문 — createLifeState가 LifeState 전체를 돌려준다).
    Object.assign(this, createLifeState(level));
  }
  // 함정이 만들고 없애는 솔리드(레벨의 고정 바닥 제외). 플레이어 충돌·지지 재확인·떨어지는 천장 착지가 같은 목록을 쓴다.
  dynamicSolids(exclude?: FallingCeilingState): Rect[] {
    const rects: Rect[] = [];
    for (const s of [...this.fallingPlatforms, ...this.hiddenBlocks]) if (s.solid) rects.push(s.rect);
    for (const vg of this.vanishingGrounds) {
      for (let i = vg.tilesGone; i < vanishingTileCount(vg.rect); i++) rects.push(vanishingTile(vg.rect, i));
    }
    for (const ib of this.invisibleBlocks) if (ib.visible) rects.push(ib.rect);
    for (const c of this.fallingCeilings) if (c !== exclude && (c.phase === 'idle' || c.phase === 'armed' || c.phase === 'landed')) rects.push(ceilingRect(c));
    for (const d of this.dodgingPlatforms) rects.push(dodgingRect(d));
    for (const fg of this.fakeGoals) if (!fg.collapsed) rects.push(...fg.config.floor);
    for (const c of this.descendingCeilings) rects.push(descendingRect(c));
    for (const s of this.shutterDoors) rects.push(shutterRect(s));
    for (const d of this.drawbridges) rects.push(drawbridgeRect(d));
    for (const r of this.level.rhythmPlatforms) if (rhythmPhase(r, this.lifeTime).solid) rects.push(r.rect);
    for (const c of this.countingPlatforms) if (c.solid) rects.push(c.config.rect);
    for (const sp of this.sinkingPipes) rects.push(...sinkingPipeRects(sp));
    return rects;
  }
  drainEvents(): WorldEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }
  drainTrapEvents(): TrapEvent[] {
    const drained = this.trapEvents;
    this.trapEvents = [];
    return drained;
  }
  private trapEvent(kind: TrapEventKind, rect: Rect): void { this.trapEvents.push({ kind, rect }); }
  // cause: 이 사망의 원인(영역과 종류, 없으면 표시하지 않음). 수동 재시작(R)은 원인 없이 부른다.
  reset(countDeath = false, cause: DeathCause | null = null): void {
    this.lastDeath = null;
    let repeat = 1; // 클리어한 뒤의 사망은 표식을 남기지 않아 1
    if (countDeath) {
      this.deaths++; this.events.push('death');
      if (!this.runComplete) {
        this.runDeaths++;
        const kind = cause?.kind ?? 'fall';
        this.runDeathsByKind[kind] = (this.runDeathsByKind[kind] ?? 0) + 1;
        const mark = this.addDeathMark();
        repeat = mark.count;
        this.lastDeath = { x: mark.x, y: mark.y, kind };
      }
    } else {
      this.activeCheckpoint = null; // 수동 재시작(R)은 체크포인트 진행도도 초기화한다
      this.runTime = 0; this.runDeaths = 0; this.runDeathsByKind = {}; this.runComplete = false;
      this.deathMarks = [];
    }
    this.deathCause = cause ? { rect: cause.rect, kind: cause.kind, remaining: DEATH_CAUSE_DURATION } : null; // 이전 표시는 항상 새 사망(또는 R)으로 대체된다
    this.taunt = cause ? { kind: cause.kind, remaining: TAUNT_DURATION, repeat } : null;
    this.lastDeathKind = countDeath ? cause?.kind ?? null : null;
    this.lastDeathRepeat = countDeath && cause ? repeat : 0;
    this.lastFallTrap = null;
    const spawn = countDeath && this.activeCheckpoint ? this.activeCheckpoint : this.level.spawn;
    this.player = createPlayer(spawn.x, spawn.y);
    this.lastFootY = spawn.y + this.player.height;
    this.cleared = false;
    Object.assign(this, createLifeState(this.level));
    this.lifeTime = 0;
    this.fakeClear = null;
    this.flight = null;
    this.reverse = null;
    this.reverseHeard.clear();
    this.heavyShoes = false;
    this.jumpBuffer = 0;
    this.coyote = 0;
    this.lastGround = null;
  }
  // 사망한 자리(발밑 가운데)를 표식으로 남긴다. 구덩이에 빠졌으면 떨어진 x에, 마지막으로 서 있던 바닥 높이로 둔다.
  // 그 표식의 횟수(이번 런에 그 자리에서 죽은 횟수)도 돌려준다.
  private addDeathMark(): { x: number; y: number; count: number } {
    const p = this.player;
    const x = p.x + p.width / 2;
    const y = p.y > this.level.height ? this.lastFootY : p.y + p.height;
    addDeathMarkAt(this.deathMarks, x, y);
    const mark = this.deathMarks.find((m) => Math.abs(m.x - x) <= DEATH_MARK_MERGE && Math.abs(m.y - y) <= DEATH_MARK_MERGE);
    return { x, y, count: mark?.count ?? 1 };
  }
  // 고정 스텝 하나. 단계의 순서가 동작의 일부다(각 단계 주석 참고) — 단계를 옮기거나 합치면 테스트·해법 여유가 바뀔 수 있다.
  update(dt: number, input: InputState): void {
    if (input.restartPressed) { this.reset(); return; }
    this.tickTimers(dt);
    this.updateCollapses(dt);
    this.applyInput(dt, input);
    const wasAirborne = this.moveAndLand(dt);
    const { crushedBy, squashedBy, shutBy } = this.updateTraps(dt, wasAirborne);
    this.saveCheckpoints();
    this.resolveOutcome(crushedBy, squashedBy, shutBy);
  }
  // 1. 시계·박자 발판·놀리는 문구·사망 원인 표시의 시간을 흘린다.
  private tickTimers(dt: number): void {
    if (!this.runComplete) this.runTime += dt;
    this.clock += dt;
    // #27 박자 발판: 시간을 먼저 흘려 이번 스텝의 켜짐·꺼짐을 정하고, 아래 지지 재확인이 꺼진 발판을 바로 반영한다.
    // 꺼지는 순간 그 위에 서 있었을 때만 3초 낙사 원인으로 기록한다 — 박자 발판은 화면 밖에서도 계속 꺼지므로,
    // 꺼질 때마다 기록하면 상관없는 낙사까지 먼 발판 탓이 된다.
    for (const r of this.level.rhythmPlatforms) {
      if (rhythmPhase(r, this.lifeTime).solid && !rhythmPhase(r, this.lifeTime + dt).solid && isStandingOn(this.player, r.rect)) {
        this.lastFallTrap = { cause: { rect: r.rect, kind: 'rhythmPlatform' }, at: this.clock };
      }
    }
    this.lifeTime += dt;
    if (this.taunt) {
      this.taunt.remaining -= dt;
      if (this.taunt.remaining <= 1e-6) this.taunt = null;
    }
    if (this.deathCause && isOnScreen(this.deathCause.rect, this.player.x, this.level.width)) {
      this.deathCause.remaining -= dt;
      if (this.deathCause.remaining <= 1e-6) this.deathCause = null; // 1/60 누적 오차로 120스텝 뒤에도 0보다 조금 크게 남지 않게
    }
  }
  // 2. 붕괴하는 발판·땅·가라앉는 파이프를 처리하고 지지를 다시 확인한다(점프 입력보다 먼저).
  private updateCollapses(dt: number): void {
    const p = this.player;
    // 점프 입력을 확인하기 전에 붕괴를 먼저 처리하고, 남은 솔리드 기준으로 grounded를
    // 다시 확인해 발판이 사라진 바로 그 프레임부터 정확한 값을 쓰도록 한다
    // (Codex 리뷰: 붕괴 직후 한 프레임 점프 가능 버그).
    for (const fp of this.fallingPlatforms) {
      if (updateCollapsing(fp, isStandingOn(p, fp.rect), FALL_TRIGGER_DELAY, dt)) {
        this.lastFallTrap = { cause: { rect: fp.rect, kind: 'fallingPlatform' }, at: this.clock };
        this.trapEvent('collapse', fp.rect);
      }
    }
    for (const hb of this.hiddenBlocks) {
      const triggered = isStandingOn(p, hb.rect) || isTouchingSide(p, hb.rect);
      if (updateCollapsing(hb, triggered, HIDDEN_BLOCK_DELAY, dt)) {
        this.lastFallTrap = { cause: { rect: hb.rect, kind: 'hiddenBlock' }, at: this.clock };
        this.trapEvent('collapse', hb.rect);
      }
    }
    for (const vg of this.vanishingGrounds) {
      if (vg.elapsed === null) {
        if (!isStandingOn(p, vg.rect)) continue;
        vg.elapsed = 0;
        this.trapEvent('collapse', vg.rect); // 무너지기 시작할 때 한 번
      }
      vg.elapsed += dt;
      const gone = Math.min(vanishingTileCount(vg.rect), Math.floor((vg.elapsed * VANISH_SPEED) / VANISH_TILE + 1e-6));
      if (gone > vg.tilesGone) { vg.tilesGone = gone; this.lastFallTrap = { cause: { rect: vg.rect, kind: 'vanishingGround' }, at: this.clock }; }
    }
    // #35 들리는 다리: 트리거 스텝에 처음 세워지고, 그 뒤로 서고 놓이기를 반복한다. 설 때마다 다리 위 바닥이 사라진다(구덩이 낙사의
    // 원인 — 3초 규칙). 바뀔 자리(놓일 다리·설 판)에 플레이어가 겹쳐 있으면 비킬 때까지 지금 상태로 기다린다 — 겹친 채 솔리드가 되면
    // 충돌 처리가 플레이어를 옆으로 밀어낸다(Codex 리뷰: 다리가 놓일 때 구덩이로 떨어지던 플레이어가 출발 쪽으로 61px 순간이동).
    for (const d of this.drawbridges) {
      const raised = raisedBridgeRect(d.config);
      const raise = (): void => {
        d.phase = 'up'; d.timer = BRIDGE_UP_TIME;
        this.lastFallTrap = { cause: { rect: union(union(d.config.bridge, raised), d.config.trigger), kind: 'drawbridge' }, at: this.clock };
        this.trapEvent('slam', raised);
      };
      if (d.phase === 'down') { if (overlaps(p, d.config.trigger) && !overlaps(p, raised)) raise(); continue; }
      d.timer -= dt;
      if (d.timer > 1e-6) continue;
      if (d.phase === 'up' && !overlaps(p, d.config.bridge)) { d.phase = 'lowered'; d.timer = BRIDGE_DOWN_TIME; }
      else if (d.phase === 'lowered' && !overlaps(p, raised)) raise();
    }
    // #32 가라앉는 파이프: 윗면에 선 스텝부터 유예를 세고, 지나면 땅 기둥과 함께 가라앉는다(가라앉는 동안에도 솔리드).
    for (const sp of this.sinkingPipes) {
      if (sp.phase === 'idle') {
        if (!isStandingOn(p, sp.config.pipe)) continue;
        sp.phase = 'armed'; sp.timer = sp.config.delay;
      }
      if (sp.phase === 'armed') {
        sp.timer -= dt;
        if (sp.timer > 1e-6) continue;
        sp.phase = 'sinking';
        this.lastFallTrap = { cause: { rect: union(sp.config.pipe, sp.plug), kind: 'sinkingPipe' }, at: this.clock };
        this.trapEvent('collapse', sp.config.pipe);
      }
      if (sp.phase !== 'sinking') continue;
      sp.offset += SINK_SPEED * dt;
      if (sp.config.pipe.y + sp.offset > this.level.height) sp.phase = 'gone';
    }
    // 위에서 무언가 막 사라졌어도 다른 솔리드(예: 인접한 고정 바닥)가 여전히 받치고 있을 수 있다 —
    // 붕괴된 함정 "하나"만 보고 판단하지 않고, 남아있는 솔리드 전체를 기준으로 다시 확인한다.
    if (p.grounded) {
      const stillSupported = [...this.terrain, ...this.dynamicSolids(), ...this.level.oneWayPlatforms].some((s) => isStandingOn(p, s));
      if (!stillSupported) { p.grounded = false; this.coyote = 0; } // 발밑이 사라진 것은 코요테 타임을 주지 않는다
    }
  }
  // 3. 좌우 입력(반전·얼음·진흙·벨트)과 점프(날려버리는 점프·무거운 신발·착지 예측 가시·따라 뛰는 적)를 반영한다.
  private applyInput(dt: number, input: InputState): void {
    const p = this.player;
    // #16 좌우 반전은 공중에서도 걸려 있다. 강제 비행 중에는 어차피 좌우 입력을 쓰지 않는다.
    const horizontal = this.reverse ? -input.horizontal as -1 | 0 | 1 : input.horizontal;
    // #28 얼음 바닥: 얼음 위에 서 있고 이번 스텝에 뛰지 않으면 수평 속도가 목표 속도로 ICE_ACCEL씩만 바뀐다.
    // 뛰는 스텝과 공중·일반 바닥에서는 평소처럼 즉시 바뀐다(docs/physics-spec.md의 함정 예외).
    // 점프 입력 버퍼: 누른 스텝에 바닥에 없으면 기억해 두었다가 JUMP_BUFFER_STEPS 안에 바닥에 서는 스텝에 뛴다.
    // 버퍼로 뛴 점프는 그 스텝에 직접 누른 점프와 똑같다(날려버리는 점프·무거운 신발·착지 예측 가시·따라 뛰는 적 포함).
    if (input.jumpPressed) this.jumpBuffer = JUMP_BUFFER_STEPS + 1;
    const jumping = this.jumpBuffer > 0 && (p.grounded || (this.coyote > 0 && !this.flight));
    this.jumpBuffer = jumping ? 0 : Math.max(0, this.jumpBuffer - 1);
    const ice = !this.flight && !jumping && p.grounded ? this.level.iceFloors.find((t) => isStandingOn(p, t)) : undefined;
    // 지형지물: 진흙 위에서는 걷기가 느리고(뛰는 스텝 포함 — 진흙에서 뛰어오르는 첫 걸음도 무겁다), 컨베이어 위에서는 벨트 속도가 더해진다
    // (뛰는 스텝은 제외 — 공중은 평소 규칙). 둘 다 바닥에 서 있을 때만이다.
    const mud = !this.flight && p.grounded && this.level.mudFloors.some((t) => isStandingOn(p, t));
    // #36 숨은 컨베이어 바닥: 평범한 바닥처럼 그리는 벨트 — 보이는 벨트와 똑같이 민다. 위에 서 있는 동안 밀려 떨어지면 이 벨트 탓(3초 규칙).
    // 한 스텝에 벨트 하나만 민다 — 두 벨트에 걸치면 플레이어 가운데 아래의 벨트(Codex 리뷰: 경계에서 두 속도가 더해졌다).
    const belts = !this.flight && !jumping && p.grounded
      ? [...this.level.conveyors.map((c) => ({ c, hidden: false })), ...this.level.hiddenConveyors.map((c) => ({ c, hidden: true }))].filter((b) => isStandingOn(p, b.c.rect))
      : [];
    const centre = p.x + p.width / 2;
    const under = belts.find((b) => centre >= b.c.rect.x && centre < b.c.rect.x + b.c.rect.width) ?? belts[0];
    const belt = under?.c;
    if (under?.hidden) this.lastFallTrap = { cause: { rect: under.c.rect, kind: 'hiddenConveyor' }, at: this.clock };
    if (this.flight) p.vx = this.flight.vx;
    else {
      const target = horizontal * (mud ? MUD_SPEED : SPEED) + (belt ? belt.speed : 0);
      if (ice) {
        const dv = ICE_ACCEL * dt;
        p.vx = Math.max(p.vx - dv, Math.min(p.vx + dv, target));
        this.lastFallTrap = { cause: { rect: ice, kind: 'ice' }, at: this.clock }; // 미끄러져 떨어지면 얼음 탓(3초 규칙)
      } else p.vx = target;
      if (horizontal !== 0) p.facing = horizontal;
    }
    if (jumping) {
      // 코요테 점프(공중에서 뜀)는 마지막으로 서 있던 자리에서 뛴 것으로 본다 — 가장자리 구역 함정(#15·#23·#24)과 진흙 점프를
      // 가장자리를 지나친 뒤 늦게 뛰어 피하지 못하게(2026-11-23 프로젝트 오너 결정).
      const at: Rect = p.grounded || !this.lastGround ? p : this.lastGround.rect;
      const jumpMud = p.grounded ? mud : this.lastGround?.mud === true;
      // #15 날려버리는 점프: 구역 안에서 바닥에 선 채 뛰면 보통 점프 대신 강제 비행.
      const fling = this.level.flingZones.find((f) => overlaps(at, f.zone));
      if (fling) {
        this.launch(fling.vx, fling.vy);
        this.trapEvent('fling', fling.zone);
        this.lastFallTrap = { cause: { rect: fling.zone, kind: 'flingJump' }, at: this.clock };
      } else {
        // #24 무거운 신발: 구역 안에서 뛰면 낮고 짧은 점프. 떨어지면 3초 규칙으로 구역 탓.
        const heavy = this.level.heavyZones.find((h) => overlaps(at, h.zone));
        if (heavy) this.lastFallTrap = { cause: { rect: heavy.zone, kind: 'heavyShoes' }, at: this.clock };
        p.vy = -(heavy ? heavy.jumpSpeed : jumpMud ? MUD_JUMP_SPEED : JUMP_SPEED); p.grounded = false; this.coyote = 0;
        // #23 착지 예측 가시: 이 점프가 지금 입력을 유지한 채 떨어질 자리에 즉시 가시를 솟게 한다.
        const ls = this.landingSpikes.find((s) => !s.fired && overlaps(at, s.zone));
        if (ls) {
          ls.fired = true; ls.spikes = this.predictLandingSpikes(dt);
          if (ls.spikes) this.trapEvent('spikes', ls.spikes);
        }
      }
      this.events.push('jump');
      // #29 따라 뛰는 적: 점프 입력으로 바닥을 떠난 스텝(보통·무거운 신발·날려버리는 점프)에 400px 안의 바닥에 있는 적이 같이 뛴다.
      // 스프링 바닥(#17)은 여기를 거치지 않으므로 뛰지 않는다.
      const center = p.x + p.width / 2;
      for (const m of this.mirrorEnemies) {
        if (m.airborne || Math.abs(m.enemy.x + m.enemy.width / 2 - center) > MIRROR_RANGE) continue;
        m.airborne = true; m.vy = -m.config.jumpSpeed;
      }
    }
  }
  // 4. 중력(바람)·투명 블록·충돌 이동·착지 판정(세 번째 착지 발판·강제 비행 끝·스프링·트램펄린). 이동 전 공중 여부를 돌려준다.
  private moveAndLand(dt: number): boolean {
    const p = this.player;
    // 지형지물 바람 구간: 안에 있는 동안 중력이 약해지고 떨어지는 속도가 묶인다(강제 비행 중에는 평소대로).
    const wind = this.flight ? undefined : this.level.windZones.find((w) => overlaps(p, w.zone));
    p.vy = Math.min(wind ? WIND_MAX_FALL : MAX_FALL_SPEED, p.vy + (wind ? GRAVITY - wind.lift : GRAVITY) * dt);
    // #7 투명 블록: 이번 이동으로 머리가 아랫면을 지나가면(위로 이동 중, 블록 아래에서 출발) 나타나 솔리드가 된다.
    // 수평 겹침은 머리가 아랫면 높이에 닿는 바로 그 순간의 x로 판정한다 — 이동 후 x로 보면, 옆에서 대각선으로
    // 올라오다 아랫면 높이를 지난 뒤에야 수평으로 겹치는 경우를 아래에서 찧은 것으로 오인한다(Codex 리뷰).
    // 옆이나 위에서 닿는 경우는 여기 걸리지 않고, 보이지 않는 동안은 솔리드 목록에 없어 그대로 통과한다.
    if (p.vy < 0) {
      const dy = p.vy * dt;
      for (const ib of this.invisibleBlocks) {
        if (ib.visible) continue;
        const bottom = ib.rect.y + ib.rect.height;
        if (p.y < bottom - 0.5 || p.y + dy >= bottom) continue; // 이번 스텝에 아래에서 아랫면 높이를 지나지 않는다
        const t = Math.min(1, Math.max(0, (bottom - p.y) / dy)); // 아랫면 높이에 닿는 시점(스텝 내 비율)
        const xAtContact = p.x + p.vx * dt * t;
        if (xAtContact < ib.rect.x + ib.rect.width && xAtContact + p.width > ib.rect.x) {
          ib.visible = true; this.lastFallTrap = { cause: { rect: ib.rect, kind: 'invisibleBlock' }, at: this.clock };
        }
      }
    }
    const solids = [...this.terrain, ...this.dynamicSolids()];
    const wasAirborne = !p.grounded; // 이동 전 공중 여부 — 이번 스텝에 착지해도 "공중에서 들어온 것"으로 본다(#8)
    moveWithCollisions(p, solids, p.vx * dt, p.vy * dt, this.level.oneWayPlatforms);
    p.x = Math.max(0, Math.min(this.level.width - p.width, p.x));
    // #30 세 번째 착지에 무너지는 발판: 공중에서 이 발판에 착지한 스텝만 센다(옆에서 걸어 올라오면 세지 않음). 정한 횟수째 착지한
    // 스텝에 사라지고, 같은 스텝 안에서 남은 솔리드로 지지를 다시 계산한다 — 착지로 grounded=true가 된 채 두면 다음 스텝에
    // 공중에서 뛸 수 있다(1·2번 붕괴 함정의 "붕괴 직후 한 프레임 점프"와 같은 결함, Codex 리뷰).
    if (wasAirborne && p.grounded) {
      const landedOn = this.countingPlatforms.find((c) => c.solid && isStandingOn(p, c.config.rect));
      if (landedOn && ++landedOn.count >= landedOn.config.landings) {
        landedOn.solid = false;
        this.trapEvent('collapse', landedOn.config.rect);
        this.lastFallTrap = { cause: { rect: landedOn.config.rect, kind: 'countingPlatform' }, at: this.clock };
        if (![...this.terrain, ...this.dynamicSolids(), ...this.level.oneWayPlatforms].some((s) => isStandingOn(p, s))) { p.grounded = false; this.coyote = 0; }
      }
    }
    // 강제 비행은 발동한 다음 스텝부터, 이동 뒤 grounded가 된 첫 스텝(착지)에서 끝난다. 천장 충돌은 grounded가 아니다.
    if (this.flight) {
      if (!this.flight.launched && p.grounded) this.flight = null;
      else this.flight.launched = false;
    }
    // #17 스프링 바닥: 이동을 마치고 타일 위에 서게 된 바로 그 스텝(걸어 올라섬·착지)에 강제 비행으로 튕긴다 — 다음 스텝
    // 시작까지 기다리지 않는다. 비행이 끝나며 타일 위에 착지해도 같은 스텝에 다시 튕긴다. 죽지 않으므로 놀리는 문구만 띄운다.
    if (!this.flight) {
      const spring = this.springFloors.find((sf) => isStandingOn(p, sf.config.tile));
      if (spring) {
        spring.bounced = true;
        this.trapEvent('spring', spring.config.tile);
        this.launch(spring.config.vx, spring.config.vy);
        this.taunt = { kind: 'springFloor', remaining: TAUNT_DURATION, repeat: 1 };
      }
    }
    // 지형지물 트램펄린: 이동을 마치고 타일 위에 서게 된 스텝(걸어 올라섬·착지)에 위로 튕긴다. 스프링(#17)과 달리 강제 비행이 아니라
    // 공중 좌우 조작은 평소대로이고, 숨겨 두지 않으므로 놀리는 문구도 없다.
    if (!this.flight) {
      const tramp = this.level.trampolines.find((t) => isStandingOn(p, t.tile));
      if (tramp) { p.vy = -tramp.speed; p.grounded = false; this.coyote = 0; this.trapEvent('spring', tramp.tile); }
    }
    // 코요테 타임: 바닥에 서서 끝난 스텝에 채운다(+1 — 바닥을 벗어나는 스텝 자체는 세지 않고, 그 뒤 COYOTE_STEPS 스텝 동안 뛸 수 있게).
    if (p.grounded) {
      this.coyote = COYOTE_STEPS + 1;
      this.lastGround = { rect: { x: p.x, y: p.y, width: p.width, height: p.height }, mud: this.level.mudFloors.some((t) => isStandingOn(p, t)) };
    } else if (this.coyote > 0) this.coyote--;
    return wasAirborne;
  }
  // 5. 이동을 마친 위치로 함정·적을 갱신한다. 깔림 판정은 사망 판정(7)에서 쓰도록 돌려준다.
  // 순서가 동작의 일부다(같은 스텝 안에서 앞 함정의 결과를 뒤 함정이 본다) — 나눈 메서드를 원래 순서대로 부른다.
  private updateTraps(dt: number, wasAirborne: boolean): { crushedBy: FallingCeilingState | null; squashedBy: DescendingCeilingState | null; shutBy: ShutterDoorState | null } {
    this.updateZoneTraps();
    this.updateEnemies(dt);
    this.updateMovingTargets(dt, wasAirborne);
    this.updateSkyDrops(dt);
    this.updateBoulders(dt);
    this.updateTerrainTraps(dt);
    this.updateArrows(dt);
    const crushed = this.updateCeilings(dt);
    this.updateAmbushes(dt);
    return crushed;
  }
  // 5-1. 위치로 정해지는 함정: 좌우 반전·무거운 신발·가짜 벽·착지 예측 가시 무장·그림자·미끼 보물.
  private updateZoneTraps(): void {
    const p = this.player;
    this.updateReverse();
    this.heavyShoes = this.level.heavyZones.some((h) => overlaps(p, h.zone));
    // #20 가짜 벽은 겹치면 가짜임이 드러난다. #21 미끼 보물은 닿으면 사라지며 놀리고, 3초 안의 낙사는 보석 탓으로 본다.
    for (const w of this.fakeWalls) if (!w.revealed && overlaps(p, w.rect)) w.revealed = true;
    for (const ls of this.landingSpikes) if (ls.spikes && !ls.armed && !overlaps(p, ls.spikes)) ls.armed = true;
    // #22 따라 하는 그림자: 트리거한 스텝(0번째)부터 이동을 마친 위치를 기록하고, SHADOW_DELAY_STEPS번째 스텝부터 그만큼 전 기록을 재생한다.
    for (const sh of this.shadows) {
      if (sh.phase === 'idle') {
        if (!overlaps(p, sh.config.trigger)) continue;
        sh.phase = 'active';
        sh.origin = { x: p.x, y: p.y };
      }
      if (sh.phase !== 'active') continue;
      sh.trail.push({ x: p.x, y: p.y });
      sh.steps++;
      if (sh.trail.length > SHADOW_DELAY_STEPS) {
        const appearing = sh.body === null;
        sh.body = sh.trail.shift() ?? null;
        if (appearing && sh.body) this.trapEvent('shadow', shadowRect(sh.body)); // 실체가 되는 순간 한 번
      }
      if (sh.body && sh.body.x > sh.config.endX) { sh.phase = 'gone'; sh.body = null; sh.trail.length = 0; }
    }
    for (const g of this.baitGems) {
      if (g.taken || !overlaps(p, gemRect(g.config))) continue;
      g.taken = true;
      this.trapEvent('gem', gemRect(g.config));
      this.taunt = { kind: 'baitGemPickup', remaining: TAUNT_DURATION, repeat: 1 };
      this.lastFallTrap = { cause: { rect: gemRect(g.config), kind: 'baitGem' }, at: this.clock };
    }
  }
  // 5-2. 왕복 적과 따라 뛰는 적.
  private updateEnemies(dt: number): void {
    for (const e of this.enemies) updateEnemy(e, dt);
    for (const m of this.mirrorEnemies) {
      updateEnemy(m.enemy, dt); // 뛰는 동안에도 왕복은 그대로
      if (!m.airborne) continue;
      m.vy = Math.min(MAX_FALL_SPEED, m.vy + GRAVITY * dt);
      m.enemy.y += m.vy * dt;
      if (m.enemy.y >= m.config.y) { m.enemy.y = m.config.y; m.vy = 0; m.airborne = false; } // 원래 높이로 착지
    }
  }
  // 5-3. 움직이는 대상: 도망가는 발판·솟아오르는 가시·도망가는 목표.
  private updateMovingTargets(dt: number, wasAirborne: boolean): void {
    const p = this.player;
    // #8 도망가는 발판: 공중에서 트리거에 들어오면 한 번만 미끄러진다. 3초 안의 낙사는 발판의 원래 위치를 원인으로 본다.
    // 공중 여부는 이동 전·후 둘 중 하나라도 공중이면 참이다 — 이동 뒤 grounded만 보면 착지하는 바로 그 스텝에
    // 처음 트리거에 들어온 경우를 놓친다(Codex 리뷰).
    for (const d of this.dodgingPlatforms) {
      if (d.elapsed === null) {
        if ((!wasAirborne && p.grounded) || !overlaps(p, d.config.trigger)) continue;
        d.elapsed = 0;
        this.lastFallTrap = { cause: { rect: d.config.platform, kind: 'dodgingPlatform' }, at: this.clock };
      }
      if (d.elapsed >= DODGE_DURATION) continue;
      d.elapsed = d.elapsed + dt >= DODGE_DURATION - 1e-6 ? DODGE_DURATION : d.elapsed + dt; // 1/60 누적 오차로 한 스텝 늦지 않게
      const k = d.elapsed / DODGE_DURATION;
      d.x = d.config.platform.x + (d.config.to.x - d.config.platform.x) * k;
      d.y = d.config.platform.y + (d.config.to.y - d.config.platform.y) * k;
    }
    // #10 솟아오르는 가시: 트리거에 들어오면 즉시 솟는다.
    for (const sp of this.popUpSpikes) if (!sp.raised && overlaps(p, sp.config.trigger)) { sp.raised = true; this.trapEvent('spikes', sp.config.spikes); }
    // #12 도망가는 목표: 다음 트리거에 들어오면 0.25초 동안 다음 위치로 이동한다(이동 중에는 클리어 판정 없음).
    // 트리거한 스텝부터 이동을 시작해 15스텝째에 도착한다(Codex 리뷰: 트리거 스텝을 건너뛰어 16스텝이 걸렸다).
    const g = this.goal;
    if (!g.move && g.hopIndex < this.level.goalHops.length && !this.cleared) {
      const hop = this.level.goalHops[g.hopIndex];
      if (overlaps(p, hop.trigger)) {
        g.move = { from: g.rect, to: hop.to, elapsed: 0 };
        g.hopIndex++;
        this.lastFallTrap = { cause: { rect: union(hop.trigger, hop.to), kind: 'fleeingGoal' }, at: this.clock };
      }
    }
    if (g.move) {
      g.move.elapsed += dt;
      if (g.move.elapsed >= GOAL_HOP_DURATION - 1e-6) { g.rect = g.move.to; g.move = null; }
      else {
        const k = g.move.elapsed / GOAL_HOP_DURATION;
        g.rect = { ...g.move.to, x: g.move.from.x + (g.move.to.x - g.move.from.x) * k, y: g.move.from.y + (g.move.to.y - g.move.from.y) * k };
      }
    }
  }
  // 5-4. 하늘에서 쏟아지는 적(#13).
  private updateSkyDrops(dt: number): void {
    const p = this.player;
    // #13 하늘에서 쏟아지는 적: 트리거 스텝부터 시간을 세고(다른 함정과 같이 그 스텝도 포함), 적마다 delay가 지나면
    // 경고, 경고 SKY_DROP_WARNING초 뒤 화면 맨 위 바깥(y = -적 높이)에서 생성해 떨어뜨린다. 착지 판정은 플레이어와 같은 솔리드 목록을 쓴다.
    for (const g of this.skyDrops) {
      if (g.elapsed === null) {
        if (!overlaps(p, g.config.trigger)) continue;
        g.elapsed = 0;
      }
      g.elapsed += dt;
      for (const se of g.enemies) {
        if (se.phase === 'idle' && g.elapsed >= se.drop.delay - 1e-6) { se.phase = 'warning'; this.trapEvent('warning', { x: se.drop.x, y: 0, width: ENEMY_WIDTH, height: ENEMY_HEIGHT }); }
        if (se.phase === 'warning' && g.elapsed >= se.drop.delay + SKY_DROP_WARNING - 1e-6) {
          se.enemy = { ...createEnemy(se.drop.minX, se.drop.maxX, -ENEMY_HEIGHT), x: se.drop.x };
          se.phase = 'falling';
          se.vy = FALL_START_SPEED;
          continue; // 생성된 스텝에는 화면 위 바깥에 둔다
        }
        const e = se.enemy;
        if (!e) continue;
        if (se.phase === 'falling') {
          se.vy = Math.min(MAX_FALL_SPEED, se.vy + GRAVITY * dt);
          e.y += se.vy * dt;
          const ground = [...this.terrain, ...this.dynamicSolids()].find((s) => overlaps(e, s));
          if (ground) { e.y = ground.y - e.height; se.phase = 'patrolling'; }
          else if (e.y > this.level.height + 100) { se.phase = 'gone'; se.enemy = null; }
        } else if (se.phase === 'patrolling') updateEnemy(e, dt);
      }
    }
  }
  // 5-5. 따라오는 돌덩이(#19).
  private updateBoulders(dt: number): void {
    const p = this.player;
    // #19 따라오는 돌덩이: 트리거에 들어온 스텝에 시작 x에 나타나고(그 스텝은 움직이지 않음), 다음 스텝부터 굴러간다.
    // 지형을 따라 오르내리지 않고 솔리드도 아니다.
    for (const b of this.boulders) {
      if (b.phase === 'idle') {
        if (!overlaps(p, b.config.trigger)) continue;
        b.phase = 'rolling';
        this.trapEvent('boulder', boulderRect(b));
        continue;
      }
      if (b.phase !== 'rolling') continue;
      b.x += BOULDER_SPEED * dt;
      if (b.x + BOULDER_SIZE >= b.config.endX - 1e-6) b.phase = 'gone';
    }
  }
  // 5-6. 지형지물 함정: 적이 나오는 파이프(#31)·굴러 내려오는 돌(#33).
  private updateTerrainTraps(dt: number): void {
    const p = this.player;
    // #31 적이 나오는 파이프: 경고 → 올라옴 → 왼쪽으로 걸어 내려섬(13번처럼 착지 판정에만 솔리드를 씀) → 왕복.
    for (const pe of this.pipeEnemies) {
      const pipe = pe.config.pipe;
      if (pe.phase === 'idle') {
        if (!overlaps(p, pe.config.trigger)) continue;
        pe.phase = 'warning'; pe.timer = 0;
        this.trapEvent('warning', { x: pipe.x, y: pipe.y - ENEMY_HEIGHT, width: pipe.width, height: ENEMY_HEIGHT });
      }
      pe.timer += dt;
      if (pe.phase === 'warning') {
        if (pe.timer < PIPE_ENEMY_WARNING - 1e-6) continue;
        pe.phase = 'emerging'; pe.timer = 0;
        pe.enemy = { ...createEnemy(pe.config.minX, pe.config.maxX, pipe.y), x: pipe.x + (pipe.width - ENEMY_WIDTH) / 2, vx: -ENEMY_SPEED };
        continue; // 생긴 스텝에는 입구 아래에 둔다
      }
      const e = pe.enemy;
      if (!e) continue;
      if (pe.phase === 'emerging') {
        e.y = pipe.y - ENEMY_HEIGHT * Math.min(1, pe.timer / PIPE_ENEMY_RISE);
        if (pe.timer >= PIPE_ENEMY_RISE - 1e-6) { e.y = pipe.y - ENEMY_HEIGHT; pe.phase = 'walking'; pe.vy = 0; }
      } else if (pe.phase === 'walking') {
        e.x += e.vx * dt;
        pe.vy = Math.min(MAX_FALL_SPEED, pe.vy + GRAVITY * dt);
        e.y += pe.vy * dt;
        const ground = [...this.terrain, ...this.dynamicSolids()].find((s) => overlaps(e, s));
        if (ground) {
          e.y = ground.y - e.height; pe.vy = 0;
          if (e.x + e.width <= pipe.x) pe.phase = 'patrolling';
        } else if (e.y > this.level.height + 100) { pe.phase = 'gone'; pe.enemy = null; }
      } else if (pe.phase === 'patrolling') updateEnemy(e, dt);
    }

    // #33 굴러 내려오는 돌: 트리거 스텝에 나타나 STONE_DELAY 뒤 왼쪽으로 구르고, 받침이 없으면 떨어져 아래 단에 올라선다.
    for (const st of this.rollingStones) {
      if (st.phase === 'idle') {
        if (!overlaps(p, st.config.trigger)) continue;
        st.phase = 'waiting'; st.timer = 0;
        this.trapEvent('boulder', stoneRect(st));
        continue;
      }
      if (st.phase === 'waiting') {
        st.timer += dt;
        if (st.timer >= STONE_DELAY - 1e-6) st.phase = 'rolling';
        continue;
      }
      if (st.phase !== 'rolling') continue;
      st.x -= STONE_SPEED * dt;
      st.vy = Math.min(MAX_FALL_SPEED, st.vy + GRAVITY * dt);
      st.y += st.vy * dt;
      const r = stoneRect(st);
      const ground = [...this.terrain, ...this.dynamicSolids()].find((s) => overlaps(r, s));
      if (ground) { st.y = ground.y - STONE_SIZE; st.vy = 0; }
      if (st.x <= st.config.endX + 1e-6 || st.y > this.level.height + 100) st.phase = 'gone';
    }
  }
  // 5-7. 화살 발사대(#26).
  private updateArrows(dt: number): void {
    const p = this.player;
    // #26 화살 발사대: 하늘에서 쏟아지는 적(#13)처럼 트리거 스텝부터 시간을 세고, 화살마다 경고 → 생성 → 비행.
    for (const t of this.arrowTraps) {
      if (t.elapsed === null) {
        if (!overlaps(p, t.config.trigger)) continue;
        t.elapsed = 0;
      }
      t.elapsed += dt;
      for (const a of t.arrows) {
        if (a.phase === 'idle' && t.elapsed >= a.arrow.delay - 1e-6) { a.phase = 'warning'; this.trapEvent('warning', arrowRect(a)); }
        if (a.phase === 'warning' && t.elapsed >= a.arrow.delay + ARROW_WARNING - 1e-6) { a.phase = 'flying'; a.x = a.arrow.fromX; this.trapEvent('arrow', arrowRect(a)); continue; }
        if (a.phase !== 'flying') continue;
        const dir = Math.sign(a.arrow.toX - a.arrow.fromX);
        a.x += dir * ARROW_SPEED * dt;
        if ((dir >= 0 && a.x >= a.arrow.toX - 1e-6) || (dir < 0 && a.x <= a.arrow.toX + 1e-6)) a.phase = 'gone';
      }
    }
  }
  // 5-8. 내려오는 천장(#25)·떨어지는 천장(#9). 깔림 판정을 돌려준다.
  private updateCeilings(dt: number): { crushedBy: FallingCeilingState | null; squashedBy: DescendingCeilingState | null; shutBy: ShutterDoorState | null } {
    const p = this.player;
    // #25 내려오는 천장: 트리거 스텝부터 일정 속도로 내려와, 플레이어와 겹치면 깔린다(9번처럼 이동 뒤 확인).
    let squashedBy: DescendingCeilingState | null = null;
    for (const c of this.descendingCeilings) {
      if (c.phase === 'idle') {
        if (!overlaps(p, c.config.trigger)) continue;
        c.phase = 'descending';
      }
      if (c.phase !== 'descending') continue;
      const stopY = c.config.floorY - c.config.block.height;
      c.y = Math.min(stopY, c.y + c.config.speed * dt);
      if (c.y >= stopY - 1e-6) { c.y = stopY; c.phase = 'stopped'; this.trapEvent('slam', descendingRect(c)); }
      if (overlaps(p, descendingRect(c))) squashedBy = c;
    }

    // #34 내려오는 셔터 문: 닫히는 동안 플레이어와 겹치면 깔린다(내려오는 천장처럼 이동 뒤 확인). 닫힌 뒤·올라가는 동안은 벽일 뿐이다.
    let shutBy: ShutterDoorState | null = null;
    for (const s of this.shutterDoors) {
      const closedY = s.config.floorY - s.config.door.height;
      if (s.phase === 'open' && overlaps(p, s.config.trigger)) s.phase = 'closing';
      if (s.phase === 'closing') {
        s.y = Math.min(closedY, s.y + SHUTTER_DROP_SPEED * dt);
        if (overlaps(p, shutterRect(s))) shutBy = s;
        if (s.y >= closedY - 1e-6) { s.y = closedY; s.phase = 'closed'; s.timer = SHUTTER_CLOSED_TIME; this.trapEvent('slam', shutterRect(s)); }
      } else if (s.phase === 'closed') {
        s.timer -= dt;
        if (s.timer <= 1e-6) s.phase = 'opening';
      } else if (s.phase === 'opening') {
        s.y = Math.max(s.config.door.y, s.y - SHUTTER_RISE_SPEED * dt);
        if (s.y <= s.config.door.y + 1e-6) { s.y = s.config.door.y; s.phase = 'done'; }
      }
    }

    // #9 떨어지는 천장: 떨어지는 중 플레이어와 겹치면 깔림(착지 판정보다 먼저 확인해 서 있는 플레이어 위로 떨어져도 깔린다).
    let crushedBy: FallingCeilingState | null = null;
    for (const c of this.fallingCeilings) {
      if (c.phase === 'idle' && overlaps(p, c.config.trigger)) { c.phase = 'armed'; c.timer = CEILING_DELAY; }
      if (c.phase === 'armed') {
        c.timer -= dt;
        if (c.timer <= 1e-6) { c.phase = 'falling'; c.vy = FALL_START_SPEED; } // 부동소수 오차로 0보다 조금 크게 남아 한 프레임 늦어지지 않게
      }
      if (c.phase !== 'falling') continue;
      c.vy = Math.min(MAX_FALL_SPEED, c.vy + GRAVITY * dt);
      c.y += c.vy * dt;
      if (overlaps(p, ceilingRect(c))) crushedBy = c;
      const ground = [...this.terrain, ...this.dynamicSolids(c)].find((s) => overlaps(ceilingRect(c), s));
      if (ground) { c.y = ground.y - c.config.block.height; c.vy = 0; c.phase = 'landed'; this.trapEvent('slam', ceilingRect(c)); }
      else if (c.y > this.level.height + 100) c.phase = 'gone';
    }
    return { crushedBy, squashedBy, shutBy };
  }
  // 5-9. 갑자기 출현하는 적(#3)과 조건부 함정(#5)의 머문 시간.
  private updateAmbushes(dt: number): void {
    const p = this.player;
    for (const amb of this.ambushes) {
      if (amb.enemy) { updateEnemy(amb.enemy, dt); continue; }
      if (amb.warningTimer === null && overlaps(p, amb.config.trigger)) {
        amb.warningTimer = AMBUSH_WARNING_DELAY;
        this.trapEvent('warning', { x: amb.config.minX, y: amb.config.y, width: ENEMY_WIDTH, height: ENEMY_HEIGHT });
      }
      if (amb.warningTimer !== null) {
        amb.warningTimer -= dt;
        if (amb.warningTimer <= 0) {
          amb.enemy = createEnemy(amb.config.minX, amb.config.maxX, amb.config.y);
          amb.warningTimer = null;
        }
      }
    }

    for (const ct of this.conditionalTraps) ct.dwellTime = overlaps(p, ct.zone) ? ct.dwellTime + dt : 0;
  }
  // 6. 체크포인트 저장(가짜 체크포인트에 닿은 스텝은 저장하지 않음).
  private saveCheckpoints(): void {
    const p = this.player;
    // 가짜 체크포인트(#11)에 닿은 스텝에는 진짜 체크포인트도 저장하지 않는다 — 사망 판정보다 저장이 먼저라
    // 둘이 겹치면 진짜를 저장한 뒤 죽어, 가짜에 당하고도 진행이 저장됐다(Codex 리뷰).
    const touchingFake = this.level.fakeCheckpoints.some((zone) => overlaps(p, zone));
    for (const cp of this.level.checkpoints) {
      if (touchingFake || !overlaps(p, cp.zone)) continue;
      const current = this.activeCheckpoint;
      if (current?.x !== cp.respawnX || current.y !== cp.respawnY) this.events.push('checkpoint'); // 새로 활성화될 때만
      this.activeCheckpoint = { x: cp.respawnX, y: cp.respawnY };
    }
  }
  // 7. 사망 판정(먼저 걸린 원인 하나로 재시작), 가짜 클리어·클리어, 낙사.
  private resolveOutcome(crushedBy: FallingCeilingState | null, squashedBy: DescendingCeilingState | null, shutBy: ShutterDoorState | null): void {
    const p = this.player;
    if (p.grounded) this.lastFootY = p.y + p.height;
    if (crushedBy) { this.reset(true, { rect: crushedBy.config.block, kind: 'fallingCeiling' }); return; }
    if (squashedBy) { this.reset(true, { rect: union(squashedBy.config.block, squashedBy.config.trigger), kind: 'descendingCeiling' }); return; }
    if (shutBy) { this.reset(true, { rect: union({ ...shutBy.config.door, height: shutBy.config.floorY - shutBy.config.door.y }, shutBy.config.trigger), kind: 'shutterDoor' }); return; }
    // #37 가짜 구덩이: 구덩이를 뛰어 넘으려다 그 위 숨은 가시에 닿으면 즉사(원인 = 바닥과 가시 영역).
    const fakePit = this.level.fakePits.find((f) => overlaps(p, f.spikes));
    if (fakePit) { this.reset(true, { rect: union(fakePit.floor, fakePit.spikes), kind: 'fakePit' }); return; }
    const hazard = this.level.hazards.find((h) => overlaps(p, h));
    if (hazard) { this.reset(true, { rect: hazard, kind: 'hazard' }); return; }
    const arrowTrap = this.arrowTraps.find((t) => t.arrows.some((a) => a.phase === 'flying' && overlaps(p, arrowRect(a))));
    if (arrowTrap) { this.reset(true, { rect: arrowTrapArea(arrowTrap.config), kind: 'arrow' }); return; }
    const shadow = this.shadows.find((sh) => sh.body && overlaps(p, shadowRect(sh.body)));
    if (shadow) { this.reset(true, { rect: shadow.config.trigger, kind: 'shadow' }); return; }
    const landing = this.landingSpikes.find((s) => s.armed && s.spikes && overlaps(p, s.spikes));
    if (landing?.spikes) { this.reset(true, { rect: union(landing.spikes, landing.zone), kind: 'landingSpikes' }); return; }
    const spike = this.popUpSpikes.find((sp) => sp.raised && overlaps(p, sp.config.spikes));
    if (spike) { this.reset(true, { rect: spike.config.spikes, kind: 'popUpSpikes' }); return; }
    const fakeCheckpoint = this.level.fakeCheckpoints.find((zone) => overlaps(p, zone));
    if (fakeCheckpoint) { this.reset(true, { rect: fakeCheckpoint, kind: 'fakeCheckpoint' }); return; }
    const boulder = this.boulders.find((b) => b.phase === 'rolling' && overlaps(p, boulderRect(b)));
    if (boulder) { this.reset(true, { rect: boulderArea(boulder.config), kind: 'boulder' }); return; }
    const stone = this.rollingStones.find((st) => (st.phase === 'waiting' || st.phase === 'rolling') && overlaps(p, stoneRect(st)));
    if (stone) { this.reset(true, { rect: stoneArea(stone.config, this.level), kind: 'rollingStone' }); return; }
    const pipeEnemy = this.pipeEnemies.find((pe) => { const r = pipeEnemyRect(pe); return r !== null && r.height > 0 && overlaps(p, r); });
    if (pipeEnemy) { this.reset(true, { rect: pipeEnemyArea(pipeEnemy.config), kind: 'pipeEnemy' }); return; }
    const mirror = this.mirrorEnemies.find((m) => overlaps(p, m.enemy));
    if (mirror) { this.reset(true, { rect: mirrorArea(mirror.config), kind: 'mirrorEnemy' }); return; }
    const enemy = this.enemies.find((e) => overlaps(p, e));
    if (enemy) { this.reset(true, { rect: patrolArea(enemy), kind: 'enemy' }); return; }
    const skyGroup = this.skyDrops.find((g) => g.enemies.some((se) => se.enemy && overlaps(p, se.enemy)));
    if (skyGroup) { this.reset(true, { rect: skyDropArea(skyGroup.config), kind: 'skyDrop' }); return; }
    const ambush = this.ambushes.find((a) => a.enemy && overlaps(p, a.enemy));
    if (ambush?.enemy) { this.reset(true, { rect: union(ambush.config.trigger, patrolArea(ambush.enemy)), kind: 'ambush' }); return; }
    const conditional = this.conditionalTraps.find((ct) => ct.dwellTime >= CONDITIONAL_DWELL_THRESHOLD);
    if (conditional) { this.reset(true, { rect: conditional.zone, kind: 'conditional' }); return; }
    // #14 가짜 클리어: 깃발에 닿으면 진짜 클리어와 같은 'clear' 이벤트를 내고(효과음·기록 화면은 컨트롤러가 흉내 낸다),
    // 깃발에서 좌우 80px 밖으로 나가면 풀린다. 바닥이 꺼진 깃발은 그 목숨 동안 다시 걸리지 않는다.
    if (this.fakeClear) {
      const flag = this.fakeClear.goal.config.flag;
      if (p.x + p.width < flag.x - FAKE_CLEAR_RELEASE || p.x > flag.x + flag.width + FAKE_CLEAR_RELEASE) this.fakeClear = null;
    } else if (!this.cleared) {
      const fake = this.fakeGoals.find((fg) => !fg.collapsed && overlaps(p, fg.config.flag));
      if (fake) { this.fakeClear = { goal: fake, time: this.displayTime() }; this.events.push('clear'); }
    }
    if (!this.goal.move && overlaps(p, this.goal.rect) && !this.cleared) { this.cleared = true; this.runComplete = true; this.events.push('clear'); }
    if (p.y > this.level.height + 100) {
      // 그냥 구덩이에 빠진 낙사는 표시하지 않고, 직전 3초 안에 무너진 함정이 있으면 그것을 원인으로 본다.
      const fallTrap = this.lastFallTrap && this.clock - this.lastFallTrap.at <= FALL_CAUSE_WINDOW ? this.lastFallTrap.cause : null;
      this.reset(true, fallTrap);
    }
  }
  // #23 지금 플레이어 상태(점프 직후 속도, 이번 스텝의 수평 속도)로 궤적을 미리 계산해(simulateJump), 착지하면
  // 그 자리에 놓을 가시를 돌려준다. 솔리드는 지금 상태로 고정해 본다 — 점프 동안 바뀌는 솔리드는 배치 제약으로
  // 예측 궤적이 지나가는 범위에 두지 않는다(traps-spec #23, LevelRules.test.ts).
  private predictLandingSpikes(dt: number): Rect | null {
    const { landing } = simulateJump(this.player, [...this.terrain, ...this.dynamicSolids()], this.level, dt, this.level.oneWayPlatforms);
    if (!landing) return null;
    const bottom = landing.y + landing.height;
    return { x: landing.x + landing.width / 2 - LANDING_SPIKE_WIDTH / 2, y: bottom - LANDING_SPIKE_HEIGHT, width: LANDING_SPIKE_WIDTH, height: LANDING_SPIKE_HEIGHT };
  }
  // #14 가짜 클리어 중 "다음 레벨"(N·버튼)을 누르면 깃발 아래 바닥이 즉시 사라진다. 가짜 클리어 중이 아니면 false.
  // 화면은 바로 평소대로 돌아가고, 떨어져 죽으면 3초 규칙으로 가짜 깃발이 원인이 된다.
  collapseFakeFloor(): boolean {
    if (!this.fakeClear) return false;
    const { goal } = this.fakeClear;
    goal.collapsed = true;
    for (const f of goal.config.floor) this.trapEvent('collapse', f);
    this.fakeClear = null;
    this.lastFallTrap = { cause: { rect: goal.config.flag, kind: 'fakeClear' }, at: this.clock };
    return true;
  }
  private displayTime(): number { return Math.floor(this.runTime * 10 + 1e-6) / 10; } // 1/60 누적 오차로 1.0초가 0.9초로 보이지 않게
  // 강제 비행 발동: 이번 스텝의 속도를 (vx, vy)로 바꾸고 grounded를 해제한다.
  private launch(vx: number, vy: number): void {
    const p = this.player;
    p.vx = vx; p.vy = vy; p.grounded = false;
    if (vx !== 0) p.facing = vx > 0 ? 1 : -1;
    this.flight = { vx, launched: true };
  }
  // #16 이동을 마친 위치로 반전 걸림·풀림을 정한다(다음 스텝의 입력부터 적용). 구역과 겹쳐 있는 동안만 걸리고, 벗어나면(어느 쪽으로든)
  // 풀린다 — 프로젝트 오너 결정(2026-11-08): 구역 밖에서는 반전이 남지 않는다. 겹쳐 있는 동안에는 반전 뒤의 낙사를 이 구역 탓으로 보도록
  // 매 스텝 기록한다.
  private updateReverse(): void {
    const zone = this.level.reverseZones.find((z) => overlaps(this.player, z));
    if (!zone) { this.reverse = null; return; }
    if (this.reverse?.zone !== zone) {
      this.reverse = { zone };
      if (!this.reverseHeard.has(zone)) { this.reverseHeard.add(zone); this.trapEvent('reverse', zone); }
    }
    this.lastFallTrap = { cause: { rect: zone, kind: 'reverseZone' }, at: this.clock };
  }
  snapshot(): GameSnapshot {
    const p = this.player;
    return {
      x: Math.round(p.x), y: Math.round(p.y), grounded: p.grounded, deaths: this.deaths,
      cleared: this.cleared || this.fakeClear !== null, // 가짜 클리어도 화면에는 클리어로 보인다(#14)
      checkpoint: this.activeCheckpoint !== null,
      time: this.fakeClear ? this.fakeClear.time : this.displayTime(),
      runDeaths: this.runDeaths,
      deathKind: this.lastDeathKind,
      deathRepeat: this.lastDeathRepeat,
      runDeathsByKind: { ...this.runDeathsByKind },
    };
  }
}
