import { ENEMY_HEIGHT, ENEMY_WIDTH, type Enemy } from '../entities/Enemy';
import type { Player } from '../entities/Player';
import { cameraX, VIEW_WIDTH } from '../world/viewport';
import { hillColumns } from '../world/level';
import {
  drawPixelSprite, ENEMY_WALK_1, ENEMY_WALK_2, PLAYER_IDLE, PLAYER_JUMP, PLAYER_WALK_1, PLAYER_WALK_2,
} from './Sprites';
import { arrowRect, boulderRect, pipeEnemyRect, sinkingPipeRects, stoneRect, ceilingRect, descendingRect, gemRect, rhythmPhase, SHADOW_DELAY_STEPS, shadowRect, shutterRect, drawbridgeRect, dodgingRect, vanishingTile, vanishingTileCount, type DeathMark, type World } from '../world/World';
import type { Rect } from '../physics/AABB';
import { drawBackground } from './background';
import { drawBlock, drawConveyor, drawGround, drawMud, drawPipe, drawPlatform, drawTrampoline, drawWind, GROUND_FILL } from './terrain';
import { drawFlag, drawGoal, drawSign, drawSpikes } from './props';
export { GOAL_FILL, SPIKE_FILL } from './props';
import { repeatLine, TAUNTS } from './taunts';

export const VIEW_HEIGHT = 540;
const WALK_CYCLE_MS = 160; // 걷기 2프레임 전환 주기 — 렌더링 전용 타이밍(시뮬레이션 상태 아님)

// 사망 표식: 발밑 가운데 위의 작은 픽셀 ×, 두 번 이상이면 위에 횟수. 화면에 걸치는 것만 그린다. labelGap은 ×와 횟수 글자 사이 —
// 누적 기록(B)의 횟수는 같은 자리의 이번 런 횟수와 겹치지 않게 더 위에 쓴다.
function drawDeathMarks(ctx: CanvasRenderingContext2D, marks: readonly DeathMark[], fill: string, cam: number, labelGap: number): void {
  ctx.fillStyle = fill;
  for (const m of marks) {
    const left = m.x - DEATH_MARK_SIZE / 2, top = m.y - DEATH_MARK_SIZE;
    if (left > cam + VIEW_WIDTH || left + DEATH_MARK_SIZE < cam) continue;
    for (let i = 0; i < DEATH_MARK_SIZE; i += 2) {
      ctx.fillRect(left + i, top + i, 2, 2);
      ctx.fillRect(left + DEATH_MARK_SIZE - 2 - i, top + i, 2, 2);
    }
    if (m.count > 1) ctx.fillText(`×${m.count}`, m.x, top - labelGap);
  }
}
function playerFrame(p: Player) { return poseFrame(!p.grounded, p.vx !== 0); }
function poseFrame(airborne: boolean, moving: boolean) {
  if (airborne) return PLAYER_JUMP;
  if (!moving) return PLAYER_IDLE;
  return Math.floor(performance.now() / WALK_CYCLE_MS) % 2 === 0 ? PLAYER_WALK_1 : PLAYER_WALK_2;
}

function enemyFrame() {
  return Math.floor(performance.now() / WALK_CYCLE_MS) % 2 === 0 ? ENEMY_WALK_1 : ENEMY_WALK_2;
}

function drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy): void {
  drawPixelSprite(ctx, enemyFrame(), e.x, e.y, e.width, e.height, e.vx < 0);
}
// game/core가 이 모양으로 넘겨준다(FrameMetrics) — 타입만 필요하므로 core -> rendering
// 의존 방향을 만들지 않게 구조적으로만 맞춘다.
export interface RenderMetrics { fps: number; steps: number }
export const HAZARD_REVEAL_FILL = '#b91c1c';
const HAZARD_REVEAL_TOP = '#fca5a5';
export const DEATH_CAUSE_OVERLAY = 'rgba(185,28,28,0.45)';
export const VANISH_WARNING_FILL = '#c2622f'; // 다음에 무너질 칸(낙하 발판 경고색과 같은 주황)
export const TAUNT_COLOR = '#fca5a5';
export const REPEAT_COLOR = '#fde68a'; // 반복 사망 문구(놀리는 문구 아래 줄)
export const HIDDEN_BELT_DRIFT = 0.05; // 숨은 컨베이어 바닥의 무늬가 흐르는 속도(벨트 속도 대비)
export const SKY_WARNING_FILL = '#facc15'; // 하늘에서 쏟아지는 적의 낙하 경고(갑자기 출현하는 적 경고와 같은 노랑)
const CHECKPOINT_IDLE = '#64748b';
export const SPRING_FILL = '#94a3b8'; // 한 번 튕긴 뒤의 눌린 스프링(#17)
export const REVERSE_MARK = '⇄';
export const HEAVY_MARK = '⤓'; // 무거운 신발 구역 안에 있는 동안 플레이어 위에 띄우는 표시(#24)
export const CRACK_FILL = '#1f2a1a'; // #30 착지할 때마다 하나씩 늘어나는 금
export const ARROW_FILL = '#f8fafc'; // #26 화살
export const ARROW_WARNING_FILL = '#facc15'; // #26 화살이 들어올 화면 가장자리 경고(다른 경고와 같은 노랑)
export const RHYTHM_GHOST = 'rgba(153,197,119,0.18)'; // #27 사라진 박자 발판(다시 나타날 자리)
export const RHYTHM_WARNING_FILL = '#d9f99d'; // #27 사라지기 0.3초 전 깜박임
export const ICE_FILL = '#bae6fd'; // #28 얼음 바닥
const ICE_SHINE = '#f0f9ff';
export const FAKE_WALL_REVEALED = 'rgba(95,102,128,0.35)'; // #20 한 번 겹친 가짜 벽(반투명)
export const GEM_FILL = '#22d3ee'; // #21 미끼 보물
export const GEM_SHINE = '#ecfeff';
export const SHADOW_FILL = 'rgba(91,33,182,0.7)'; // #22 따라오는(충돌하는) 그림자
export const SHADOW_OUTLINE_RGB = '167,139,250'; // #22 충돌 없는 흐린 윤곽(점점 진해짐)
export const BOULDER_FILL = '#78716c'; // #19 따라오는 돌덩이
const BOULDER_SHADE = '#57534e';

// 연출(docs/game-design.md "연출"): 화면 흔들림과 파편은 렌더러만 가진 그림 상태다 — World를 바꾸지 않으므로 같은 입력은
// 연출과 상관없이 같은 결과를 낸다. GameController가 고정 스텝마다 stepEffects로 흘려, 일시정지 중에는 멈춘다.
const SHAKE_DURATION = 0.3; // 초
export const SHAKE_AMPLITUDE = 6; // px
const DEBRIS_PER_RECT = 6;
const DEBRIS_LIFE = 0.6; // 초
const MAX_DEBRIS = 60; // 한꺼번에 많이 무너져도 그리기 양이 늘지 않게
const DEBRIS_SIZE = 6;
export const DEBRIS_FILL = '#54453a';
// 이번 런의 사망 표식(docs/game-design.md "기록"): 발밑에 놓는 8px 픽셀 ×, 같은 자리에서 여러 번 죽었으면 위에 횟수.
export const DEATH_MARK_FILL = 'rgba(226,232,240,0.7)';
// 누적 사망 기록의 표식(B를 켰을 때만) — 이번 런 표식(회백색)과 구분되는 하늘색.
export const LOGGED_DEATH_FILL = 'rgba(103,232,249,0.8)';
// 고스트(최고 기록 런)의 반투명 흰 실루엣 — 보라색 반투명인 따라 하는 그림자(#20, SHADOW_FILL)와 헷갈리지 않게 색이 다르고 머리 위에 BEST를 쓴다.
export const GHOST_FILL = 'rgba(236,244,255,0.38)';
const GHOST_LABEL = 'rgba(236,244,255,0.7)';
// 고스트의 한 순간(core/ghostStore.ts가 기록에서 꺼내 준다).
export interface GhostPose { x: number; y: number; facing: 1 | -1; airborne: boolean; moving: boolean }
const DEATH_MARK_SIZE = 8;
interface Debris { x: number; y: number; vx: number; vy: number; life: number }
// 운영체제의 "동작 줄이기"를 켠 사용자에게는 화면을 흔들지 않는다.
const prefersReducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export class CanvasRenderer {
  debug = false;
  // 누적 사망 기록의 표식(컨트롤러가 지금 레벨 것으로 넣어 준다). 그리기만 하고 바꾸지 않는다.
  loggedDeaths: readonly DeathMark[] = [];
  // 지금 보여 줄 고스트의 자세(꺼져 있거나 기록이 없으면 null). 컨트롤러가 런 시간에 맞춰 넣어 준다.
  ghost: GhostPose | null = null;
  private shake = 0; // 남은 흔들림 시간(초)
  private debris: Debris[] = [];
  constructor(private readonly canvas: HTMLCanvasElement, private readonly reducedMotion: () => boolean = prefersReducedMotion) {}
  // 깔림 사망·천장 착지·가짜 클리어 바닥 꺼짐에 0.3초 동안 최대 6px 흔든다(점점 잦아듦).
  shakeScreen(): void {
    if (!this.reducedMotion()) this.shake = SHAKE_DURATION;
  }
  // 사라진 발판·블록·바닥의 윗면에서 작은 조각을 몇 개 떨어뜨린다(그림일 뿐 부딪히지 않는다).
  addDebris(rect: Rect): void {
    for (let i = 0; i < DEBRIS_PER_RECT; i++) {
      this.debris.push({ x: rect.x + ((i + 0.5) * rect.width) / DEBRIS_PER_RECT, y: rect.y, vx: (i - (DEBRIS_PER_RECT - 1) / 2) * 30, vy: -150 - (i % 3) * 40, life: DEBRIS_LIFE });
    }
    if (this.debris.length > MAX_DEBRIS) this.debris.splice(0, this.debris.length - MAX_DEBRIS);
  }
  stepEffects(dt: number): void {
    this.shake = Math.max(0, this.shake - dt);
    for (const d of this.debris) { d.vy += 1350 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt; }
    this.debris = this.debris.filter((d) => d.life > 0);
  }
  // 이번 그림의 흔들림 오프셋. 무작위 대신 남은 시간으로 정해 테스트에서 재현된다.
  shakeOffset(): { x: number; y: number } {
    if (this.shake <= 0) return { x: 0, y: 0 };
    const k = this.shake / SHAKE_DURATION;
    return { x: Math.round(SHAKE_AMPLITUDE * k * Math.sin(this.shake * 120)), y: Math.round(SHAKE_AMPLITUDE * k * Math.cos(this.shake * 97)) };
  }
  render(world: World, metrics: RenderMetrics): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    // 정수 배율(1 또는 2)로 그리고 화면 크기는 CSS가 맞춘다. 정수가 아닌 배율(1.25·1.5)이나 소수 카메라 위치에서는 맞닿은 두 사각형의
    // 경계가 기기 픽셀 중간에 걸려 양쪽이 안티앨리어싱되고 배경이 비쳐 이음매가 보였다 — 위장 바닥의 위치가 드러났다.
    // 화면에 크게 보일 때(게임 화면이 창을 채우는 레이아웃)는 기기 픽셀 비율이 1이어도 2배로 그려, CSS가 키우는(흐려지는) 대신
    // 줄이게 한다. 배율은 여전히 정수 1·2다.
    const dpr = window.devicePixelRatio || 1;
    const scale = Math.min(Math.max(Math.ceil(dpr), Math.ceil((this.canvas.clientWidth * dpr) / VIEW_WIDTH - 1e-9)), 2);
    const width = Math.round(VIEW_WIDTH * scale), height = Math.round(VIEW_HEIGHT * scale);
    if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    const level = world.level;
    const cam = Math.round(cameraX(world.player.x, VIEW_WIDTH, level.width) * scale) / scale; // 기기 픽셀 단위로 맞춘다(위 이음매)
    const shake = this.shakeOffset();
    ctx.save(); ctx.translate(shake.x, shake.y); drawBackground(ctx, cam, { width: VIEW_WIDTH, height: VIEW_HEIGHT }, SHAKE_AMPLITUDE); ctx.restore();
    ctx.save(); ctx.translate(-cam + shake.x, shake.y);
    // 화면(카메라 가로 범위)과 겹치는 사각형만 그린다 — 레벨이 길어져도 바닥·함정 타일을 그리는 양이 화면 크기만큼으로 유지된다.
    // 개수가 많고 길이 방향으로 늘어나는 지형 계열에만 쓰고, 몇 개뿐인 적·움직이는 함정은 그대로 그린다.
    const inView = (r: Rect): boolean => r.x < cam + VIEW_WIDTH && r.x + r.width > cam;
    // 적도 화면에 걸칠 때만 그린다(지형과 같음) — 화면 밖 적까지 그리면 적 수만큼 프레임 그리기 양이 늘어 예산(budget.test.ts)을 먹는다(2026-11-28 리뷰).
    const drawEnemyInView = (e: Enemy): void => { if (inView(e)) drawEnemy(ctx, e); };
    const view = { x: cam, width: VIEW_WIDTH, height: VIEW_HEIGHT }; // 땅·블록 무늬를 그릴 범위(terrain.ts)
    const wave = Math.floor(performance.now() / 400) % 2; // 목표 깃발이 나부끼는 프레임(렌더링 전용 타이밍)
    for (const p of level.solids) {
      if (!inView(p)) continue;
      drawGround(ctx, p, view);
      if (this.debug) { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2; ctx.strokeRect(p.x, p.y, p.width, p.height); }
    }
    // 지형지물: 언덕은 기둥마다 바닥처럼 그려 드러난 단마다 풀이 나고, 파이프는 금속 관으로 그린다.
    for (const c of level.hills.flatMap(hillColumns)) {
      if (!inView(c)) continue;
      drawGround(ctx, c, view);
      if (this.debug) { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2; ctx.strokeRect(c.x, c.y, c.width, c.height); }
    }
    // #31 입구에서 올라오는 적은 파이프보다 먼저 그려, 입구 아래 부분이 파이프에 가려지게 한다.
    for (const pe of world.pipeEnemies) if (pe.phase === 'emerging' && pe.enemy) drawEnemyInView(pe.enemy);
    for (const pl of level.oneWayPlatforms) {
      if (!inView(pl)) continue;
      drawPlatform(ctx, pl);
      if (this.debug) { ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(pl.x, pl.y, pl.width, pl.height); }
    }
    for (const p of level.pipes) {
      if (!inView(p)) continue;
      drawPipe(ctx, p);
      if (this.debug) { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2; ctx.strokeRect(p.x, p.y, p.width, p.height); }
    }
    // #32 가라앉는 파이프: 진짜 파이프와 그 아래 바닥과 똑같이 그린다. 땅 기둥은 가라앉은 만큼 무늬를 함께 옮긴다.
    for (const sp of world.sinkingPipes) {
      const rects = sinkingPipeRects(sp);
      if (rects.length === 0) continue;
      const [pipe, plug] = rects;
      drawGround(ctx, plug, view, { x: 0, y: sp.offset });
      drawPipe(ctx, pipe);
      if (this.debug) { ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2; ctx.strokeRect(pipe.x, pipe.y, pipe.width, pipe.height + plug.height); }
    }
    for (const h of level.hazards) {
      if (!inView(h)) continue;
      // 평소엔 일반 바닥과 똑같이 그리고, 이 타일로 사망한 직후에만 경고색으로 원인을 드러낸다(traps-spec #4).
      const revealed = world.deathCause?.rect === h;
      if (revealed) {
        ctx.fillStyle = HAZARD_REVEAL_FILL; ctx.fillRect(h.x, h.y, h.width, h.height);
        ctx.fillStyle = HAZARD_REVEAL_TOP; ctx.fillRect(h.x, h.y, h.width, Math.min(8, h.height));
        ctx.strokeStyle = HAZARD_REVEAL_TOP; ctx.lineWidth = 3; ctx.strokeRect(h.x, h.y, h.width, h.height);
      } else drawGround(ctx, h, view);
      if (this.debug) { ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2; ctx.strokeRect(h.x, h.y, h.width, h.height); }
    }
    // #6 사라지는 땅: 남은 칸은 일반 바닥처럼, 붕괴가 시작되면 다음에 사라질 칸만 경고색으로.
    for (const vg of world.vanishingGrounds) {
      for (let i = vg.tilesGone; i < vanishingTileCount(vg.rect); i++) {
        const t = vanishingTile(vg.rect, i);
        if (!inView(t)) continue;
        const warning = vg.elapsed !== null && i === vg.tilesGone;
        if (warning) { ctx.fillStyle = VANISH_WARNING_FILL; ctx.fillRect(t.x, t.y, t.width, t.height); }
        else drawGround(ctx, t, view);
      }
      if (this.debug) { ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 2; ctx.strokeRect(vg.rect.x, vg.rect.y, vg.rect.width, vg.rect.height); }
    }
    // #7 투명 블록: 나타나기 전에는 그리지 않는다(디버그 오버레이에서만 외곽선).
    for (const ib of world.invisibleBlocks) {
      if (ib.visible) {
        drawBlock(ctx, ib.rect, view);
      } else if (this.debug) { ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 2; ctx.strokeRect(ib.rect.x, ib.rect.y, ib.rect.width, ib.rect.height); }
    }
    // #9 떨어지는 천장: 현재 위치에 평범한 블록으로 그린다(트리거 영역은 디버그에서만).
    for (const c of world.fallingCeilings) {
      if (c.phase !== 'gone') {
        const r = ceilingRect(c);
        drawBlock(ctx, r, view);
      }
      if (this.debug) { const t = c.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    for (const fp of world.fallingPlatforms) {
      if (!fp.solid) continue;
      ctx.fillStyle = fp.timer !== null ? '#c2622f' : GROUND_FILL;
      ctx.fillRect(fp.rect.x, fp.rect.y, fp.rect.width, fp.rect.height);
      if (this.debug) { ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2; ctx.strokeRect(fp.rect.x, fp.rect.y, fp.rect.width, fp.rect.height); }
    }
    for (const hb of world.hiddenBlocks) {
      if (!hb.solid) continue;
      drawGround(ctx, hb.rect, view);
      if (this.debug) { ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 2; ctx.strokeRect(hb.rect.x, hb.rect.y, hb.rect.width, hb.rect.height); }
    }
    for (const ct of world.conditionalTraps) {
      ctx.fillStyle = 'rgba(248,113,113,0.15)';
      ctx.fillRect(ct.zone.x, ct.zone.y, ct.zone.width, ct.zone.height);
      if (Math.floor(performance.now() / 150) % 2 === 0) {
        ctx.strokeStyle = '#f87171'; ctx.lineWidth = 3;
        ctx.strokeRect(ct.zone.x, ct.zone.y, ct.zone.width, ct.zone.height);
      }
    }
    for (const cp of level.checkpoints) {
      const reached = world.activeCheckpoint?.x === cp.respawnX && world.activeCheckpoint?.y === cp.respawnY;
      drawFlag(ctx, cp.zone, reached ? '#4ade80' : CHECKPOINT_IDLE);
      if (this.debug) { ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2; ctx.strokeRect(cp.zone.x, cp.zone.y, cp.zone.width, cp.zone.height); }
    }
    for (const zone of level.fakeCheckpoints) {
      drawFlag(ctx, zone, CHECKPOINT_IDLE);
      if (this.debug) { ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2; ctx.strokeRect(zone.x, zone.y, zone.width, zone.height); }
    }
    // #8 도망가는 발판: 현재 위치에 일반 발판처럼 그린다(트리거는 디버그에서만).
    for (const d of world.dodgingPlatforms) {
      const r = dodgingRect(d);
      drawGround(ctx, r, view, { x: r.x - d.config.platform.x, y: r.y - d.config.platform.y }); // 무늬가 발판과 같이 움직인다
      if (this.debug) { const t = d.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    // #10 솟아오르는 가시: 솟기 전에는 아무것도 없고(바닥과 같음), 솟으면 삼각형 가시를 줄지어 그린다.
    for (const sp of world.popUpSpikes) {
      const r = sp.config.spikes;
      if (sp.raised) drawSpikes(ctx, r);
      if (this.debug) {
        ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2; ctx.strokeRect(r.x, r.y, r.width, r.height);
        const t = sp.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.strokeRect(t.x, t.y, t.width, t.height);
      }
    }
    // #25 내려오는 천장: 현재 위치에 평범한 블록으로 그린다(트리거는 디버그에서만).
    for (const c of world.descendingCeilings) {
      const r = descendingRect(c);
      drawBlock(ctx, r, view, 'bottom'); // 아랫면 테두리(내려오는 쪽)
      if (this.debug) { const t = c.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    // #35 들리는 다리: 놓인 동안은 구덩이 위 평범한 블록(윗면 테두리), 선 동안은 건너편 끝에 선 판으로 그린다.
    for (const d of world.drawbridges) {
      const r = drawbridgeRect(d);
      if (!inView(r)) continue;
      drawBlock(ctx, r, view, 'top');
      if (this.debug) { const t = d.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    // #34 내려오는 셔터 문: 위에서 내려온 기둥처럼 현재 위치에 평범한 블록으로 그린다(아랫면 테두리 — 닫히는 쪽, 트리거는 디버그에서만).
    for (const s of world.shutterDoors) {
      const r = shutterRect(s);
      if (!inView(r)) continue;
      drawBlock(ctx, r, view, 'bottom');
      if (this.debug) { const t = s.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    // #27 박자 발판: 나타나 있으면 일반 발판, 사라지기 0.3초 전에는 0.1초마다 깜박이고, 사라진 동안은 흐린 자리만 보인다.
    for (const rp of level.rhythmPlatforms) {
      const r = rp.rect;
      if (!inView(r)) continue;
      const { solid, warning } = rhythmPhase(rp, world.lifeTime);
      if (!solid) { ctx.fillStyle = RHYTHM_GHOST; ctx.fillRect(r.x, r.y, r.width, r.height); continue; }
      const flash = warning && Math.floor(world.lifeTime * 10) % 2 === 0;
      if (flash) { ctx.fillStyle = RHYTHM_WARNING_FILL; ctx.fillRect(r.x, r.y, r.width, r.height); }
      else drawGround(ctx, r, view);
    }
    // #28 얼음 바닥: 바닥 윗면을 얼음색으로 덮고 반짝이 줄을 긋는다(보이는 함정).
    for (const t of level.iceFloors) {
      if (!inView(t)) continue;
      ctx.fillStyle = ICE_FILL; ctx.fillRect(t.x, t.y, t.width, Math.min(10, t.height));
      ctx.fillStyle = ICE_SHINE;
      for (let x = t.x + 6; x + 10 <= t.x + t.width; x += 24) ctx.fillRect(x, t.y + 2, 10, 2);
    }
    // 움직임을 바꾸는 지형지물: 진흙·컨베이어 벨트(흐르는 무늬는 렌더링 전용 시간)·트램펄린.
    for (const m of level.mudFloors) if (inView(m)) drawMud(ctx, m, view);
    const beltPhase = performance.now() / 1000;
    for (const c of level.conveyors) if (inView(c.rect)) drawConveyor(ctx, c.rect, c.speed, beltPhase, view);
    // #36 숨은 컨베이어 바닥: 같은 자리의 바닥과 같은 그림(drawGround)인데, 무늬만 벨트 방향으로 아주 천천히 흐른다(유일한 단서 — 2026-12-01
    // 프로젝트 오너 결정). 흐름 속도는 벨트 속도의 HIDDEN_BELT_DRIFT배. 무늬는 주기가 없어 오프셋을 되감지 않는다(Codex 리뷰 — % 4096으로
    // 되감으면 약 4분마다 무늬가 순간적으로 바뀌었다).
    for (const c of level.hiddenConveyors) if (inView(c.rect)) drawGround(ctx, c.rect, view, { x: Math.round(beltPhase * c.speed * HIDDEN_BELT_DRIFT), y: 0 });
    for (const t of level.trampolines) if (inView(t.tile)) drawTrampoline(ctx, t.tile);
    for (const w of level.windZones) if (inView(w.zone)) drawWind(ctx, w.zone, beltPhase, view);
    // #24 무거운 신발 구역은 보이지 않는다(디버그에서만).
    if (this.debug) { ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 2; for (const h of level.heavyZones) ctx.strokeRect(h.zone.x, h.zone.y, h.zone.width, h.zone.height); }
    // #17 스프링 바닥: 튕기기 전에는 아래 바닥과 똑같아 따로 그리지 않고, 튕긴 뒤에는 그 목숨 동안 눌린 스프링으로 그린다.
    for (const sf of world.springFloors) {
      const t = sf.config.tile;
      if (sf.bounced) {
        ctx.fillStyle = '#101729'; ctx.fillRect(t.x, t.y, t.width, 8);
        ctx.fillStyle = SPRING_FILL; ctx.fillRect(t.x + 2, t.y, t.width - 4, 3);
        ctx.strokeStyle = SPRING_FILL; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(t.x + 4, t.y + 4);
        for (let x = t.x + 4, up = false; x <= t.x + t.width - 4; x += 4, up = !up) ctx.lineTo(x, up ? t.y + 4 : t.y + 7);
        ctx.stroke();
      }
      if (this.debug) { ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    // #15 날려버리는 점프·#16 좌우 반전 구역은 보이지 않는다(디버그 오버레이에서만 외곽선).
    if (this.debug) {
      ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 2;
      for (const f of level.flingZones) ctx.strokeRect(f.zone.x, f.zone.y, f.zone.width, f.zone.height);
      for (const z of level.reverseZones) ctx.strokeRect(z.x, z.y, z.width, z.height);
    }
    // #20 가짜 벽: 공중 블록과 똑같이 그리다가, 한 번 겹치면 그 목숨 동안 반투명하게.
    for (const w of world.fakeWalls) {
      if (!inView(w.rect)) continue;
      const r = w.rect;
      if (w.revealed) { ctx.fillStyle = FAKE_WALL_REVEALED; ctx.fillRect(r.x, r.y, r.width, r.height); }
      else {
        drawBlock(ctx, r, view);
      }
      if (this.debug) { ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 2; ctx.strokeRect(r.x, r.y, r.width, r.height); }
    }
    // #21 미끼 보물: 마름모 보석에 반짝임. 먹으면 그리지 않는다.
    for (const g of world.baitGems) {
      if (g.taken) continue;
      const r = gemRect(g.config);
      ctx.fillStyle = GEM_FILL;
      ctx.beginPath();
      ctx.moveTo(r.x + r.width / 2, r.y); ctx.lineTo(r.x + r.width, r.y + r.height / 2);
      ctx.lineTo(r.x + r.width / 2, r.y + r.height); ctx.lineTo(r.x, r.y + r.height / 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = GEM_SHINE; ctx.fillRect(r.x + r.width / 2 - 2, r.y + 5, 4, 4);
    }
    // #14 가짜 클리어: 바닥은 일반 바닥처럼(꺼지면 그리지 않음), 깃발은 진짜 목표와 똑같이 그린다.
    for (const fg of world.fakeGoals) {
      if (!fg.collapsed) {
        for (const f of fg.config.floor) {
          drawGround(ctx, f, view);
          if (this.debug) { ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2; ctx.strokeRect(f.x, f.y, f.width, f.height); }
        }
      }
      const flag = fg.config.flag;
      drawGoal(ctx, flag, wave); // 진짜 목표와 같은 그림·같은 물결 프레임
    }
    // #18 가짜 안내 표지판: 기둥과 판자에 문구. 동작은 없다(짝이 되는 근처 함정이 동작한다).
    ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center';
    for (const sign of level.signs) {
      drawSign(ctx, sign.x, sign.y);
      ctx.fillStyle = '#3b2f22'; ctx.fillText(sign.text, sign.x, sign.y - 67);
    }
    ctx.textAlign = 'left';
    // #23 착지 예측 가시: 솟은 가시는 10번과 같은 모양. 구역은 보이지 않는다(디버그에서만).
    for (const ls of world.landingSpikes) {
      if (ls.spikes) drawSpikes(ctx, ls.spikes);
      if (this.debug) { ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 2; ctx.strokeRect(ls.zone.x, ls.zone.y, ls.zone.width, ls.zone.height); }
    }
    const goal = world.goal.rect; // #12 도망가는 목표: 현재(이동 중이면 이동 중인) 위치
    drawGoal(ctx, goal, wave);
    // #30 세 번째 착지에 무너지는 발판: 일반 발판에 착지 횟수만큼 금(세로 줄)을 긋는다. 무너지면 그리지 않는다.
    for (const c of world.countingPlatforms) {
      if (!c.solid || !inView(c.config.rect)) continue;
      const r = c.config.rect;
      drawGround(ctx, r, view);
      ctx.fillStyle = CRACK_FILL;
      for (let i = 0; i < c.count; i++) ctx.fillRect(r.x + ((i + 1) * r.width) / (c.config.landings + 1) - 1, r.y, 2, r.height);
    }
    // #29 따라 뛰는 적: 일반 왕복 적과 똑같이 그린다(처음엔 구분되지 않아야 한다).
    for (const m of world.mirrorEnemies) {
      drawEnemyInView(m.enemy);
      if (this.debug) { ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2; ctx.strokeRect(m.enemy.x, m.enemy.y, m.enemy.width, m.enemy.height); }
    }
    for (const e of world.enemies) {
      drawEnemyInView(e);
      if (this.debug) { ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2; ctx.strokeRect(e.x, e.y, e.width, e.height); }
    }
    for (const amb of world.ambushes) {
      if (amb.enemy) {
        const e = amb.enemy;
        drawEnemyInView(e);
        if (this.debug) { ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2; ctx.strokeRect(e.x, e.y, e.width, e.height); }
      } else if (amb.warningTimer !== null && Math.floor(amb.warningTimer * 10) % 2 === 0) {
        const { minX, y } = amb.config;
        ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3;
        ctx.strokeRect(minX, y, ENEMY_WIDTH, ENEMY_HEIGHT);
      }
      if (this.debug) { ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(amb.config.trigger.x, amb.config.trigger.y, amb.config.trigger.width, amb.config.trigger.height); }
    }
    // #31 적이 나오는 파이프: 경고 중에는 입구 위에 점멸 테두리, 다 올라온 뒤에는 일반 적처럼 그린다.
    for (const pe of world.pipeEnemies) {
      const pipe = pe.config.pipe;
      if (pe.phase === 'warning' && Math.floor(pe.timer * 10) % 2 === 0) {
        ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3;
        ctx.strokeRect(pipe.x + (pipe.width - ENEMY_WIDTH) / 2, pipe.y - ENEMY_HEIGHT, ENEMY_WIDTH, ENEMY_HEIGHT);
      }
      if ((pe.phase === 'walking' || pe.phase === 'patrolling') && pe.enemy) drawEnemyInView(pe.enemy);
      if (this.debug) {
        const r = pipeEnemyRect(pe);
        if (r) { ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2; ctx.strokeRect(r.x, r.y, r.width, r.height); }
        const t = pe.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height);
      }
    }
    // 사망 원인 표시: 가짜 안전지대는 위에서 타일 자체를 경고색으로 칠하고, 그 밖의 함정·적 구간은 영역 위에
    // 반투명 경고색과 테두리를 겹친다(docs/traps-spec.md "공통 규칙").
    const cause = world.deathCause?.rect;
    if (cause && !level.hazards.includes(cause)) {
      ctx.fillStyle = DEATH_CAUSE_OVERLAY; ctx.fillRect(cause.x, cause.y, cause.width, cause.height);
      ctx.strokeStyle = HAZARD_REVEAL_TOP; ctx.lineWidth = 3; ctx.strokeRect(cause.x, cause.y, cause.width, cause.height);
    }
    // #13 하늘에서 쏟아지는 적: 경고 중에는 떨어질 x 위치의 화면 맨 위에 점멸 표시, 떨어지는 중·착지 후에는 적을 그린다.
    for (const g of world.skyDrops) {
      for (const se of g.enemies) {
        if (se.phase === 'warning' && g.elapsed !== null && Math.floor((g.elapsed - se.drop.delay) * 10) % 2 === 0) {
          ctx.fillStyle = SKY_WARNING_FILL;
          ctx.beginPath(); ctx.moveTo(se.drop.x, 0); ctx.lineTo(se.drop.x + ENEMY_WIDTH, 0); ctx.lineTo(se.drop.x + ENEMY_WIDTH / 2, 14); ctx.closePath(); ctx.fill();
          ctx.fillRect(se.drop.x, 0, ENEMY_WIDTH, 4);
        }
        if (se.enemy) {
          drawEnemyInView(se.enemy);
          if (this.debug) { ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2; ctx.strokeRect(se.enemy.x, se.enemy.y, se.enemy.width, se.enemy.height); }
        }
      }
      if (this.debug) { const t = g.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    // #19 따라오는 돌덩이: 굴러가는 동안만 모서리를 깎은 돌로 그린다(트리거는 디버그에서만). 굴러가는 느낌을 위해
    // 이동 거리에 따라 무늬 줄이 돌아간다.
    for (const b of world.boulders) {
      if (b.phase === 'rolling') {
        const r = boulderRect(b);
        ctx.fillStyle = BOULDER_FILL;
        ctx.fillRect(r.x + 12, r.y, r.width - 24, r.height);
        ctx.fillRect(r.x, r.y + 12, r.width, r.height - 24);
        ctx.fillRect(r.x + 5, r.y + 5, r.width - 10, r.height - 10);
        const k = ((b.x - b.config.startX) / 16) % 4;
        ctx.fillStyle = BOULDER_SHADE;
        ctx.fillRect(r.x + 10 + k * 10, r.y + 14, 6, r.height - 28);
      }
      if (this.debug) { const t = b.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    // #33 굴러 내려오는 돌: 나타난 뒤(멈춘 동안 포함) 모서리를 깎은 작은 돌로 그리고, 구른 거리에 따라 무늬 줄이 돌아간다.
    for (const st of world.rollingStones) {
      if (st.phase === 'waiting' || st.phase === 'rolling') {
        const r = stoneRect(st);
        ctx.fillStyle = BOULDER_FILL;
        ctx.fillRect(r.x + 6, r.y, r.width - 12, r.height);
        ctx.fillRect(r.x, r.y + 6, r.width, r.height - 12);
        ctx.fillRect(r.x + 2, r.y + 2, r.width - 4, r.height - 4);
        const k = Math.floor((st.config.x - st.x) / 8) % 3;
        ctx.fillStyle = BOULDER_SHADE;
        ctx.fillRect(r.x + 6 + k * 7, r.y + 7, 4, r.height - 14);
      }
      if (this.debug) { const t = st.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    // #22 따라 하는 그림자: SHADOW_DELAY_STEPS번째 스텝 전에는 트리거한 자리에 충돌 없는 윤곽이 점점 진해지고, 그 뒤에는 반투명한 그림자.
    for (const sh of world.shadows) {
      if (sh.body) {
        const r = shadowRect(sh.body);
        ctx.fillStyle = SHADOW_FILL; ctx.fillRect(r.x, r.y, r.width, r.height);
      } else if (sh.phase === 'active' && sh.origin) {
        const r = shadowRect(sh.origin);
        ctx.fillStyle = `rgba(${SHADOW_OUTLINE_RGB},${(0.5 * Math.min(1, sh.steps / SHADOW_DELAY_STEPS)).toFixed(3)})`;
        ctx.fillRect(r.x, r.y, r.width, r.height);
      }
      if (this.debug) { const t = sh.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(t.x, t.y, t.width, t.height); }
    }
    // #26 화살 발사대: 경고 중에는 화살이 들어올 쪽 화면 가장자리, 화살 높이에 0.1초 간격으로 깜박이는 표시를 띄우고,
    // 날아가는 동안은 화살대와 촉을 그린다(트리거는 디버그에서만).
    for (const t of world.arrowTraps) {
      for (const a of t.arrows) {
        const dir = a.arrow.toX >= a.arrow.fromX ? 1 : -1;
        if (a.phase === 'warning' && t.elapsed !== null && Math.floor((t.elapsed - a.arrow.delay) * 10) % 2 === 0) {
          ctx.fillStyle = ARROW_WARNING_FILL;
          ctx.fillRect(dir > 0 ? cam : cam + VIEW_WIDTH - 12, a.arrow.y - 3, 12, 12);
        }
        if (a.phase === 'flying') {
          const r = arrowRect(a);
          ctx.fillStyle = ARROW_FILL; ctx.fillRect(r.x, r.y + 2, r.width, 2);
          const tip = dir > 0 ? r.x + r.width : r.x;
          ctx.beginPath(); ctx.moveTo(tip, r.y + 3); ctx.lineTo(tip - dir * 8, r.y); ctx.lineTo(tip - dir * 8, r.y + r.height); ctx.closePath(); ctx.fill();
        }
      }
      if (this.debug) { const tr = t.config.trigger; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.strokeRect(tr.x, tr.y, tr.width, tr.height); }
    }
    ctx.fillStyle = DEBRIS_FILL;
    for (const d of this.debris) ctx.fillRect(d.x - DEBRIS_SIZE / 2, d.y, DEBRIS_SIZE, DEBRIS_SIZE);
    // 사망 표식은 플레이어보다 먼저 그려, 다시 시작한 자리와 겹쳐도 플레이어가 위에 보인다. 누적 기록(B)은 이번 런 표식 아래에
    // 깔리도록 먼저 그린다 — 같은 자리면 이번 런 표식이 위에 보인다.
    ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
    if (this.debug) drawDeathMarks(ctx, this.loggedDeaths, LOGGED_DEATH_FILL, cam, 14);
    drawDeathMarks(ctx, world.deathMarks, DEATH_MARK_FILL, cam, 3);
    ctx.textAlign = 'left';
    const p = world.player;
    // 고스트는 플레이어 아래에 깔리게 먼저 그린다.
    const g = this.ghost;
    if (g) {
      drawPixelSprite(ctx, poseFrame(g.airborne, g.moving), g.x, g.y, p.width, p.height, g.facing < 0, GHOST_FILL);
      ctx.fillStyle = GHOST_LABEL; ctx.font = 'bold 9px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('BEST', g.x + p.width / 2, g.y - 4);
      ctx.textAlign = 'left';
    }
    drawPixelSprite(ctx, playerFrame(p), p.x, p.y, p.width, p.height, p.facing < 0);
    if (this.debug) { ctx.strokeStyle = '#ff3b87'; ctx.lineWidth = 2; ctx.strokeRect(p.x, p.y, p.width, p.height); }
    // 플레이어를 바꾸는 구역 표시: 좌우 반전(#16) "⇄", 무거운 신발(#24) "⤓". 명세상 두 구역은 겹치지 않지만 겹쳐도 함께 보인다.
    const marks = [world.reverse ? REVERSE_MARK : '', world.heavyShoes ? HEAVY_MARK : ''].filter(Boolean).join(' ');
    if (marks) {
      ctx.fillStyle = TAUNT_COLOR; ctx.font = 'bold 18px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(marks, p.x + p.width / 2, p.y - 8);
      ctx.textAlign = 'left';
    }
    ctx.restore();
    // 개발자용 문구는 B(디버그)를 켰을 때만, 위쪽 HUD(React 오버레이)에 가리지 않게 왼쪽 아래에 쓴다.
    if (this.debug) {
      const vx = p.vx.toFixed(0), vy = p.vy.toFixed(0);
      ctx.fillStyle = '#d5dee7'; ctx.font = '14px system-ui';
      ctx.fillText(`WORLD HEIGHT ${level.height}   |   COLLIDERS ON`, 20, VIEW_HEIGHT - 36);
      ctx.fillText(`FPS ${metrics.fps.toFixed(0)}   |   STEPS/FRAME ${metrics.steps}   |   VX ${vx}   |   VY ${vy}`, 20, VIEW_HEIGHT - 16);
    }
    // 놀리는 사망 메시지: 함정에 당한 직후 2초 동안 캔버스 위쪽 가운데에 띄운다.
    // 같은 자리에서 또 죽었으면 아래에 반복 사망 문구를 한 줄 더한다(taunts.ts의 repeatLine).
    if (world.taunt) {
      const again = repeatLine(world.taunt.repeat);
      ctx.font = 'bold 22px system-ui'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(16,23,41,0.75)'; ctx.fillRect(VIEW_WIDTH / 2 - 200, 96, 400, again ? 66 : 40);
      ctx.fillStyle = TAUNT_COLOR; ctx.fillText(TAUNTS[world.taunt.kind], VIEW_WIDTH / 2, 124);
      if (again) { ctx.font = 'bold 16px system-ui'; ctx.fillStyle = REPEAT_COLOR; ctx.fillText(again, VIEW_WIDTH / 2, 150); }
      ctx.textAlign = 'left';
    }
    // 클리어·일시정지 화면은 캔버스가 아니라 위에 겹친 React 창(App.tsx)이 그린다(2026-11-24 — 게임 UI 개편).
  }
}
