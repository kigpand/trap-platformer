import { GameLoop } from './GameLoop';
import { InputManager, type TouchAction } from './InputManager';
import { SoundPlayer } from '../audio/SoundPlayer';
import { CanvasRenderer } from '../rendering/CanvasRenderer';
import { World, type DeathCauseKind, type DeathStatKind, type GameSnapshot } from '../world/World';
import { LEVELS, type Level } from '../world/level';
import { isInView, isWithinHearing } from '../world/viewport';
import { encodePose, ghostKey, ghostPoseAt, loadGhost, loadGhostEnabled, MAX_GHOST_FRAMES, pruneStaleGhosts, saveGhostEnabled, saveGhostIfFaster, type Ghost } from './ghostStore';
import { loadSplits, mergeSplits, roundSplit, saveSplits, segmentCount, segmentTimes, splitKey, sumOfBest, type Splits } from './splitStore';
import { clearDeathLogs, deathLogKey, EMPTY_DEATH_LOG, loadDeathLog, recordDeath, type DeathLog } from './deathLogStore';
import { buildRecordExport, type RecordExport } from './recordExport';
// 클리어 시간과 최소 사망 수는 서로 다른 런에서 나올 수 있어 따로 갱신한다.
export interface BestRecord { time: number; deaths: number }
// HUD에 보여줄 상태: 월드 스냅샷 + 컨트롤러가 가진 정지·음소거·레벨·최고 기록 상태.
// level은 1부터 센다. best는 현재 레벨의 최고 기록, bests는 레벨 순서대로 모든 레벨의 기록(완료 화면용).
// newRecord는 마지막 클리어가 기록을 하나라도 갱신했는지(수동 재시작·레벨 전환 시 해제).
// levelDeaths는 이번 판(레벨 1부터 이어서 한 판)에서 레벨마다 원인별 사망 수 — 클리어한 레벨만 있고 나머지는 null(완료 화면용).
// debugPlayer는 B(충돌 박스 표시)를 켰을 때만 채우는 플레이어 위치·착지 상태. 꺼져 있으면 null이라 달리는 동안
// 좌표가 바뀌어도 스냅샷이 그대로여서 HUD가 매 스텝 다시 렌더링되지 않는다.
// debugDeaths도 B를 켰을 때만 채우는, 지금 레벨의 누적 사망 기록(원인별 사망 수와 합계 — deathLogStore.ts).
export interface HudSnapshot extends Omit<GameSnapshot, 'x' | 'y' | 'grounded'> {
  debugPlayer: { x: number; y: number; grounded: boolean } | null;
  debugDeaths: { total: number; kinds: Partial<Record<DeathStatKind, number>> } | null;
  // 고스트 보기를 켰는지, 지금 레벨에 저장된 고스트가 있는지(일시정지 창의 고스트 버튼).
  ghostEnabled: boolean; ghostAvailable: boolean;
  // 체크포인트 구간 기록(core/splitStore.ts). split은 방금 끝낸 구간(체크포인트에 처음 닿은 뒤 런 시간 SPLIT_SHOW_SECONDS 동안 — HUD 알림):
  // segment는 1부터, delta는 저장된 그 구간 최고와의 차이(기록이 없으면 null). splitSummary는 클리어 창에서만: 이번 런이 새로 세운 구간 수와
  // 구간 최고의 합(모든 구간에 기록이 있을 때만). 전체 구간 수는 내보내지 않는다 — "3 / 8"에서 클리어하면 가짜 클리어(#14)가 드러난다.
  split: { segment: number; time: number; delta: number | null } | null;
  splitSummary: { improved: number; sumOfBest: number | null } | null;
  // 일시정지 창의 구간 기록 표(정지 중에만): 이번 런의 구간 시간이나 저장된 최고가 있는 구간만 — 기록 없는 구간까지 늘어놓으면 전체 구간 수가
  // 드러나 가짜 클리어(#14)가 들킨다. 저장은 진짜 클리어로만 하니, 처음 클리어하기 전에는 이번 런에서 지난 구간만 보인다.
  // sumOfBest는 모든 구간에 최고가 있을 때만.
  splitTable: { rows: { segment: number; run: number | null; best: number | null }[]; sumOfBest: number | null } | null;
  paused: boolean; muted: boolean; volume: number;
  level: number; levelCount: number; best: BestRecord | null; bests: (BestRecord | null)[]; newRecord: boolean;
  levelDeaths: (Partial<Record<DeathStatKind, number>> | null)[];
}
// 화면을 흔드는 깔림 사망 종류.
const CRUSH_DEATHS: ReadonlySet<DeathCauseKind | null> = new Set(['fallingCeiling', 'descendingCeiling', 'shutterDoor', 'boulder', 'rollingStone']);
const MUTED_STORAGE_KEY = 'trap-runner:muted';
const VOLUME_STORAGE_KEY = 'trap-runner:volume';
const DEFAULT_VOLUME = 0.8;
export const SPLIT_SHOW_SECONDS = 3;
// 레벨별 최고 기록 저장 키. 맵 3배 확장으로 길어진 레벨은 예전(짧은 맵) 기록을 깰 수 없어 v2 키로 새로 시작한다
// (docs/history.md 약올리는 함정 5번). 예전 키('trap-runner:best', 'trap-runner:best:2'·':3')는 더 읽지 않는다.
const bestStorageKey = (levelIndex: number): string => `trap-runner:best:v2:${levelIndex + 1}`;
// 음소거 설정은 새로고침 후에도 유지한다. 시크릿 모드·저장소 차단 등으로 localStorage
// 접근이 예외를 던질 수 있으므로, 실패하면 기본값(소리 켬)으로 동작하고 저장은 건너뛴다.
function loadMuted(): boolean {
  try { return localStorage.getItem(MUTED_STORAGE_KEY) === '1'; } catch { return false; }
}
function saveMuted(muted: boolean): void {
  try { localStorage.setItem(MUTED_STORAGE_KEY, muted ? '1' : '0'); } catch { /* 저장 실패 시 이번 세션에만 적용 */ }
}
// 음량(0~1)도 같은 방식으로 저장한다. 값이 없거나 범위를 벗어나면 기본값을 쓴다.
function loadVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    const value = raw === null ? NaN : Number(raw);
    return value >= 0 && value <= 1 ? value : DEFAULT_VOLUME;
  } catch { return DEFAULT_VOLUME; }
}
function saveVolume(volume: number): void {
  try { localStorage.setItem(VOLUME_STORAGE_KEY, String(volume)); } catch { /* 저장 실패 시 이번 세션에만 적용 */ }
}
// 저장된 값이 깨졌거나(수동 편집 등) 형식이 다르면 기록이 없는 것으로 본다.
function loadBest(levelIndex: number): BestRecord | null {
  try {
    const raw = localStorage.getItem(bestStorageKey(levelIndex));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || !('time' in parsed) || !('deaths' in parsed)) return null;
    const { time, deaths } = parsed;
    if (typeof time !== 'number' || typeof deaths !== 'number' || !(time >= 0) || !Number.isInteger(deaths) || deaths < 0) return null;
    return { time, deaths };
  } catch { return null; }
}
function saveBest(levelIndex: number, best: BestRecord): void {
  try { localStorage.setItem(bestStorageKey(levelIndex), JSON.stringify(best)); } catch { /* 저장 실패 시 이번 세션에만 적용 */ }
}
export function mergeBest(best: BestRecord | null, run: BestRecord): { best: BestRecord; improved: boolean } {
  if (!best) return { best: run, improved: true };
  const merged = { time: Math.min(best.time, run.time), deaths: Math.min(best.deaths, run.deaths) };
  return { best: merged, improved: merged.time < best.time || merged.deaths < best.deaths };
}
export class GameController {
  private levelIndex = 0;
  private world: World;
  private readonly renderer: CanvasRenderer;
  private readonly input = new InputManager(window);
  private readonly sound = new SoundPlayer(window);
  private readonly loop: GameLoop;
  private lastSnapshot = '';
  private paused = false;
  private bests: (BestRecord | null)[];
  // 이번 판에서 떠나온(클리어한) 레벨의 원인별 사망 수. 지금 레벨은 World 스냅샷에서 바로 읽는다(publishSnapshot).
  private levelDeaths: (Partial<Record<DeathStatKind, number>> | null)[];
  private newRecord = false;
  // 레벨마다 누적 사망 기록. 렌더러는 지금 레벨의 표식을 B를 켰을 때만 그린다(syncDeathLog).
  private deathLogs: DeathLog[];
  // 고스트: 레벨마다 저장된 가장 빠른 런, 보기 설정, 이번 런의 기록 중인 프레임(core/ghostStore.ts).
  private ghosts: (Ghost | null)[];
  private ghostEnabled: boolean;
  private ghostFrames: number[] = [];
  private lastRunTime = 0;
  // 구간 기록: 레벨마다 저장된 구간 최고, 이번 런에서 구간이 시작된 런 시간(0번은 스폰), HUD 알림, 클리어 창 요약.
  private splitBests: Splits[];
  private reached: (number | null)[] = [];
  private lastSplit: { segment: number; time: number; delta: number | null; at: number } | null = null;
  private splitSummary: HudSnapshot['splitSummary'] = null;
  // #14 가짜 클리어 중 보여 줄 "진짜였다면"의 기록 화면(저장하지 않는다). world.fakeClear가 있을 때만 쓴다.
  private fakePreview: { best: BestRecord; improved: boolean } | null = null;
  constructor(
    canvas: HTMLCanvasElement,
    private readonly onSnapshot: (snapshot: HudSnapshot) => void,
    onError: (error: unknown) => void,
    // 진행할 레벨 목록. 게임은 LEVELS를 쓰고, 테스트는 시험용 레벨을 넘긴다 — 예전에는 테스트가 level 모듈을 통째로 mock해야 했고,
    // mock을 만드는 도중에 game 모듈을 불러오면 멈췄다(두 번 발생).
    private readonly levels: readonly Level[] = LEVELS,
  ) {
    this.world = new World(levels[0]);
    this.bests = levels.map((_, i) => loadBest(i));
    this.levelDeaths = levels.map(() => null);
    this.deathLogs = levels.map((level, i) => loadDeathLog(level, i));
    pruneStaleGhosts(levels);
    this.ghosts = levels.map((level, i) => loadGhost(level, i));
    this.ghostEnabled = loadGhostEnabled();
    this.splitBests = levels.map((level, i) => loadSplits(level, i));
    this.startRun();
    this.renderer = new CanvasRenderer(canvas);
    this.syncDeathLog();
    this.sound.muted = loadMuted();
    this.sound.volume = loadVolume();
    this.loop = new GameLoop((dt) => {
      const state = this.input.consume();
      if (state.toggleDebug) this.renderer.debug = !this.renderer.debug;
      if (state.togglePause) this.paused = !this.paused;
      if (state.toggleMute) this.setMuted(!this.sound.muted);
      if (state.nextLevel) this.advanceLevel();
      // 정지 중에는 world.update를 건너뛰지만, 재시작(R)은 World.update 안에서만
      // 처리되므로 그대로 두면 정지 중 R 입력이 사라진다. 재시작은 정지 여부와
      // 무관하게 별도로 처리한다.
      if (this.paused) {
        if (state.input.restartPressed) this.restartRun();
      } else {
        if (state.input.restartPressed) this.newRecord = false;
        this.world.update(dt, state.input);
      }
      // 런이 새로 시작하면(R·다음 레벨 — 런 시간이 줄어듦) 이번 런의 고스트 프레임·구간 기록을 비운다.
      if (this.world.runTime < this.lastRunTime) this.startRun();
      this.lastRunTime = this.world.runTime;
      this.recordGhostFrame();
      for (const event of this.world.drainEvents()) {
        if (event === 'checkpoint') this.recordSplit();
        if (event === 'clear') {
          if (this.world.fakeClear) { this.fakePreview = this.previewClear(); this.splitSummary = this.previewFakeSplits(); }
          else this.recordClear();
        }
        if (event === 'death' && this.world.lastDeath) {
          const i = this.levelIndex;
          this.deathLogs[i] = recordDeath(this.levels[i], i, this.deathLogs[i], this.world.lastDeath);
          this.syncDeathLog();
        }
        this.sound.play(event);
        // 천장·돌덩이에 깔려 죽으면 화면을 흔든다(연출, docs/game-design.md "연출").
        if (event === 'death' && CRUSH_DEATHS.has(this.world.snapshot().deathKind)) this.renderer.shakeScreen();
      }
      // 함정 효과음: 화면 밖 소리 규칙(렌더러와 같은 카메라 계산)으로 거른다 — 지나온 함정이 멀리서 뒤늦게 일으킨 일은 소리를 내지 않는다.
      for (const event of this.world.drainTrapEvents()) {
        if (isWithinHearing(event.rect, this.world.player.x, this.world.level.width)) this.sound.play(event.kind);
        if (event.kind === 'collapse') this.renderer.addDebris(event.rect);
        if (event.kind === 'slam' && isInView(event.rect, this.world.player.x, this.world.level.width)) this.renderer.shakeScreen();
      }
      if (!this.paused) this.renderer.stepEffects(dt);
      const ghost = this.ghostEnabled ? this.ghosts[this.levelIndex] : null;
      this.renderer.ghost = ghost ? ghostPoseAt(ghost, this.world.runTime) : null;
      this.sound.updateMusic(!this.paused); // 일시정지(탭 숨김 포함) 중에는 배경 음악도 멈춘다
      this.publishSnapshot();
    }, (metrics) => this.renderer.render(this.world, metrics), onError);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('storage', this.onStorage);
  }
  private publishSnapshot(): void {
    // 가짜 클리어 중에는 진짜 클리어였다면 보였을 기록(최고 기록·NEW RECORD!)을 그대로 보여 준다.
    const preview = this.world.fakeClear ? this.fakePreview : null;
    const bests = preview ? this.bests.map((b, j) => (j === this.levelIndex ? preview.best : b)) : this.bests;
    const { x, y, grounded, ...world } = this.world.snapshot();
    // 지금 레벨은 클리어 화면(진짜·가짜 클리어 모두)일 때만 채운다 — 가짜 클리어의 완료 화면도 진짜처럼 보여야 한다.
    const levelDeaths = this.levelDeaths.map((d, j) => (j === this.levelIndex ? (world.cleared ? world.runDeathsByKind : null) : d));
    const snapshot: HudSnapshot = {
      ...world, debugPlayer: this.renderer.debug ? { x, y, grounded } : null, debugDeaths: this.renderer.debug ? this.debugDeaths() : null,
      ghostEnabled: this.ghostEnabled, ghostAvailable: this.ghosts[this.levelIndex] !== null, paused: this.paused, muted: this.sound.muted, volume: this.sound.volume,
      level: this.levelIndex + 1, levelCount: this.levels.length, best: bests[this.levelIndex], bests, newRecord: preview ? preview.improved : this.newRecord,
      levelDeaths,
      split: this.lastSplit && !world.cleared && this.world.runTime - this.lastSplit.at < SPLIT_SHOW_SECONDS
        ? { segment: this.lastSplit.segment, time: this.lastSplit.time, delta: this.lastSplit.delta } : null,
      splitSummary: world.cleared ? this.splitSummary : null,
      splitTable: this.paused && !world.cleared ? this.splitTable() : null,
    };
    const serialized = JSON.stringify(snapshot);
    if (serialized !== this.lastSnapshot) { this.lastSnapshot = serialized; this.onSnapshot(snapshot); }
  }
  // 탭이 백그라운드로 가면 강제로 일시 정지한다 — 보이지 않는 동안 쌓인 큰 dt가
  // 물리 스텝을 몰아서 처리하며 순간이동/관통을 일으키는 것을 막는다. 탭이 다시
  // 보여도 자동으로 재생하지 않고, 사용자가 P로 직접 재개하게 한다.
  // 숨겨진 탭에서는 RAF가 멈춰 다음 스텝의 updateMusic(false)가 오지 않는다 — 여기서 바로 음악을 끊어야
  // 이미 예약된 구간이 숨겨진 뒤에도 재생되지 않는다.
  private onVisibilityChange = (): void => {
    if (!document.hidden) return;
    this.paused = true;
    this.input.clearInput();
    this.sound.updateMusic(false);
    this.publishSnapshot();
  };
  // 다른 탭이 최고 기록을 저장하면 이 탭의 BEST 표시·완료 화면에도 바로 합친다(storage 이벤트는 다른 탭에서 바뀔 때만 온다).
  // 클리어할 때처럼 시간과 사망 수를 따로 합쳐, 이 탭이 가진 더 좋은 값은 그대로 남는다. 깨진 값이나 다른 키는 무시한다.
  private onStorage = (event: StorageEvent): void => {
    // 다른 탭이 저장소를 통째로 지우면(localStorage.clear — key가 null) 누적 사망 기록·고스트도 키별 지우기처럼 저장소를 따라 비운다
    // (디버그 패널·기록 내보내기·고스트에 지워진 기록이 남지 않게 — Codex 리뷰). 최고 기록·구간 최고는 키별 이벤트처럼 이 탭의 값을 남긴다.
    if (event.key === null) {
      this.deathLogs = this.levels.map((level, j) => loadDeathLog(level, j));
      this.ghosts = this.levels.map((level, j) => loadGhost(level, j));
      this.syncDeathLog();
      this.publishSnapshot();
      return;
    }
    // 다른 탭이 누적 사망 기록을 바꾸면(사망·지우기) 다시 읽는다 — 이 탭도 사망할 때마다 저장소를 다시 읽어 더하므로 덮어쓰지 않는다.
    const g = this.levels.findIndex((level, j) => ghostKey(level, j) === event.key);
    if (g >= 0) { this.ghosts[g] = loadGhost(this.levels[g], g); this.publishSnapshot(); return; }
    // 다른 탭이 구간 기록을 저장하면 합친다(일시정지 창의 표·HUD 알림의 비교 기준).
    const sp = this.levels.findIndex((level, j) => splitKey(level, j) === event.key);
    if (sp >= 0) {
      const merged = mergeSplits(this.splitBests[sp], loadSplits(this.levels[sp], sp)).best;
      this.splitBests = this.splitBests.map((b, j) => (j === sp ? merged : b));
      this.publishSnapshot();
      return;
    }
    const d = this.levels.findIndex((level, j) => deathLogKey(level, j) === event.key);
    if (d >= 0) {
      this.deathLogs[d] = loadDeathLog(this.levels[d], d);
      this.syncDeathLog();
      this.publishSnapshot();
      return;
    }
    const i = this.levels.findIndex((_, j) => bestStorageKey(j) === event.key);
    if (i < 0) return;
    const stored = loadBest(i);
    if (!stored) return;
    const { best } = mergeBest(this.bests[i], stored);
    this.bests = this.bests.map((b, j) => (j === i ? best : b));
    this.publishSnapshot();
  };
  // 키보드(R/P) 외에 화면의 버튼에서도 같은 동작을 호출할 수 있도록 공개한다 —
  // 터치/마우스로만 조작하는 사용자나 스크린 리더 사용자를 위한 접근성 통로.
  restart(): void { this.restartRun(); this.publishSnapshot(); }
  nextLevel(): void { this.advanceLevel(); this.publishSnapshot(); }
  // 디버그 HUD의 "누적 사망 기록 지우기": 모든 레벨의 누적 기록을 지운다(최고 기록·이번 런 표식은 그대로).
  clearDeathLog(): void {
    clearDeathLogs();
    this.deathLogs = this.levels.map(() => EMPTY_DEATH_LOG);
    this.syncDeathLog();
    this.publishSnapshot();
  }
  // 디버그 HUD의 "기록 내보내기": 모든 레벨의 누적 사망 기록과 구간 최고(이 탭이 가진 것 — 다른 탭의 변경은 storage 이벤트로 이미 합침).
  exportRecords(at: Date = new Date()): RecordExport { return buildRecordExport(this.levels, this.deathLogs, this.splitBests, at); }
  // 일시정지 창의 "고스트 켜기/끄기". 설정은 브라우저에 저장한다.
  toggleGhost(): void { this.ghostEnabled = !this.ghostEnabled; saveGhostEnabled(this.ghostEnabled); this.publishSnapshot(); }
  private startRun(): void {
    this.ghostFrames = [];
    this.reached = Array.from({ length: segmentCount(this.levels[this.levelIndex]) }, (_, k) => (k === 0 ? 0 : null));
    this.lastSplit = null;
    this.splitSummary = null;
  }
  // 이번 런을 런 시간 2스텝마다 한 프레임씩 기록한다. 사망은 런을 끊지 않으므로 이어서 기록한다(고스트도 같은 자리에서 죽고
  // 체크포인트로 돌아간다). 클리어 뒤에는 런 시간이 멈춰 더 쌓이지 않는다.
  private recordGhostFrame(): void {
    const t = this.world.runTime;
    const step = Math.round(t * 60);
    if (step === 0) return;
    const pose = encodePose(this.world.player);
    while (this.ghostFrames.length / 3 <= Math.floor(step / 2) && this.ghostFrames.length < MAX_GHOST_FRAMES * 3) this.ghostFrames.push(...pose);
  }
  // 체크포인트에 이번 런에서 처음 닿으면 그 체크포인트에서 끝나는 구간을 잰다. 되돌아가 다시 닿은 체크포인트와 클리어한 뒤는 세지 않는다.
  private recordSplit(): void {
    const cp = this.world.activeCheckpoint;
    if (!cp || this.world.cleared) return;
    const k = this.levels[this.levelIndex].checkpoints.findIndex((c) => c.respawnX === cp.x && c.respawnY === cp.y);
    if (k < 0 || this.reached[k + 1] !== null) return;
    const t = this.world.runTime;
    this.reached[k + 1] = t;
    const start = this.reached[k];
    if (start === null) return; // 앞 체크포인트를 건너뛰었다 — 이 구간은 잴 수 없다
    const time = roundSplit(t - start);
    const best = this.splitBests[this.levelIndex][k];
    this.lastSplit = { segment: k + 1, time, delta: best === null ? null : roundSplit(time - best), at: t };
  }
  // 이번 런으로 클리어하면 될 구간 기록(저장소를 다시 읽어 합친 뒤 비교 — previewClear와 같은 이유).
  private splitTable(): NonNullable<HudSnapshot['splitTable']> {
    const best = this.splitBests[this.levelIndex];
    const run = segmentTimes(this.reached, null);
    const rows = run.map((t, k) => ({ segment: k + 1, run: t, best: best[k] ?? null })).filter((row) => row.run !== null || row.best !== null);
    return { rows, sumOfBest: sumOfBest(best) };
  }
  private knownSplits(): Splits {
    const i = this.levelIndex;
    return mergeSplits(this.splitBests[i], loadSplits(this.levels[i], i)).best;
  }
  private previewSplits(): { best: Splits; summary: NonNullable<HudSnapshot['splitSummary']> } {
    const { best, improved } = mergeSplits(this.knownSplits(), segmentTimes(this.reached, this.world.runTime));
    return { best, summary: { improved, sumOfBest: sumOfBest(best) } };
  }
  // 가짜 클리어(#14)의 요약: 진짜 클리어처럼 보이게, 마지막으로 닿은 체크포인트 → 가짜 깃발을 마지막 구간으로 본다(그 구간은 저장된
  // 최고가 없어 늘 새 기록). 저장하지 않는다.
  private previewFakeSplits(): NonNullable<HudSnapshot['splitSummary']> {
    const last = this.reached.reduce<number>((j, t, k) => (t === null ? j : k), 0);
    const run = segmentTimes(this.reached.slice(0, last + 1), this.world.runTime);
    const { best, improved } = mergeSplits(this.knownSplits().slice(0, last), run.slice(0, last));
    const final = run[last];
    return { improved: improved + (final === null ? 0 : 1), sumOfBest: final === null ? null : sumOfBest([...best, final]) };
  }
  private syncDeathLog(): void { this.renderer.loggedDeaths = this.deathLogs[this.levelIndex].marks; }
  private debugDeaths(): { total: number; kinds: Partial<Record<DeathStatKind, number>> } {
    const { kinds } = this.deathLogs[this.levelIndex];
    return { total: Object.values(kinds).reduce((sum, n) => sum + n, 0), kinds };
  }
  private restartRun(): void { this.world.reset(); this.newRecord = false; this.startRun(); }
  // 이번 런으로 클리어하면 될 기록. 다른 탭이 그사이 더 좋은 기록을 저장했을 수 있다 — 시작 시 읽은 기록만 믿으면 더 나쁜
  // 기록으로 덮어쓰고 NEW RECORD!까지 띄운다. 비교·저장 직전에 저장소를 다시 읽어 합친다.
  private previewClear(): { best: BestRecord; improved: boolean } {
    const snap = this.world.snapshot();
    const i = this.levelIndex;
    const stored = loadBest(i);
    const known = stored ? mergeBest(this.bests[i], stored).best : this.bests[i];
    return mergeBest(known, { time: snap.time, deaths: snap.runDeaths });
  }
  private recordClear(): void {
    const i = this.levelIndex;
    const { best, improved } = this.previewClear();
    this.bests = this.bests.map((b, j) => (j === i ? best : b));
    this.newRecord = improved;
    if (improved) saveBest(i, best);
    // 고스트는 이 브라우저에 저장된 고스트보다 빠를 때만 바꾼다(최고 기록과 따로 — 다른 탭의 기록은 고스트가 없을 수 있다).
    const run: Ghost = { time: this.world.snapshot().time, frames: [...this.ghostFrames] };
    if (run.frames.length > 0) this.ghosts[i] = saveGhostIfFaster(this.levels[i], i, run);
    const splits = this.previewSplits();
    this.splitSummary = splits.summary;
    this.splitBests = this.splitBests.map((b, j) => (j === i ? splits.best : b));
    if (splits.summary.improved > 0) saveSplits(this.levels[i], i, splits.best);
  }
  // 클리어한 레벨에서만 다음 레벨로 넘어간다(버튼·N 키 공통). 마지막 레벨 뒤에는 레벨 1로 돌아가 처음부터 한다.
  // 새 레벨은 새 World로 시작하므로 시간·사망 수·체크포인트도 새로 센다. 다음 레벨 요청은 "이제 플레이하겠다"는
  // 명시적인 행동이므로, 클리어 후 정지해 둔 상태를 새 레벨로 물려주지 않고 재개한다.
  // 가짜 클리어(#14) 중이면 넘어가는 대신 깃발 아래 바닥이 꺼진다 — 진짜처럼 정지도 풀어 그대로 떨어지게 한다.
  private advanceLevel(): void {
    if (this.world.collapseFakeFloor()) { this.paused = false; this.renderer.shakeScreen(); return; }
    if (!this.world.cleared) return;
    this.levelDeaths[this.levelIndex] = this.world.snapshot().runDeathsByKind;
    this.levelIndex = (this.levelIndex + 1) % this.levels.length;
    if (this.levelIndex === 0) this.levelDeaths = this.levels.map(() => null); // 완료 화면에서 레벨 1로 돌아가면 새 판
    this.world = new World(this.levels[this.levelIndex]);
    this.startRun();
    this.syncDeathLog();
    this.newRecord = false;
    this.paused = false;
  }
  togglePause(): void { this.paused = !this.paused; this.publishSnapshot(); }
  setTouch(action: TouchAction, pressed: boolean): void { this.input.setTouch(action, pressed); }
  toggleMute(): void { this.setMuted(!this.sound.muted); this.publishSnapshot(); }
  setVolume(volume: number): void { this.sound.volume = volume; saveVolume(this.sound.volume); this.publishSnapshot(); }
  private setMuted(muted: boolean): void { this.sound.muted = muted; saveMuted(muted); }
  start(): void { this.publishSnapshot(); this.loop.start(); }
  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.sound.dispose();
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('storage', this.onStorage);
  }
}
