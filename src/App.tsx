import { useCallback, useEffect, useRef, useState } from 'react';
import { GameCanvas, type GameHandle } from './components/GameCanvas';
import { TouchControls } from './components/TouchControls';
import { MEDAL_NAMES, MedalBadge } from './components/Medal';
import { MEDAL_TIMES, medalFor } from './game/world/medals';
import { ClockIcon, FlagIcon, PauseIcon, PlayIcon, RestartIcon, SkullIcon, SoundIcon, TrophyIcon } from './components/Icons';
import type { HudSnapshot } from './game/core/GameController';
import { recordExportFileName, type RecordExport } from './game/core/recordExport';
import { rankDeaths, repeatLine, TAUNTS } from './game/rendering/taunts';
import './style.css';

// 완료 화면: 이번 판에서 그 레벨에 가장 많이 당한 함정.
function topKiller(byKind: Parameters<typeof rankDeaths>[0]): string {
  const top = rankDeaths(byKind)[0];
  return top ? `가장 많이 당한 함정 ${top.name} ×${top.count}` : '당한 함정 없음';
}

// 클리어 창의 이번 런 메달과 목표 기록(가짜 클리어 #14도 같은 스냅샷으로 똑같이 그린다).
function RunMedal({ levelIndex, time, deaths }: { levelIndex: number; time: number; deaths: number }) {
  const medal = medalFor(levelIndex, { time, deaths });
  const goal = MEDAL_TIMES[levelIndex];
  return (
    <div className="medal-row">
      <MedalBadge medal={medal} large />
      <div className="medal-text">
        <b>{MEDAL_NAMES[medal.tier]}</b>{medal.flawless && <span className="flawless">★ 노데스</span>}
        {goal && <span className="medal-goal">금 {goal.gold}초 · 은 {goal.silver}초</span>}
      </div>
    </div>
  );
}

// 체크포인트 구간 기록(docs/game-design.md "기록"): 구간 시간과 저장된 그 구간 최고와의 차이. 차이가 0이면 같은 기록(갱신 아님).
const formatDelta = (delta: number): string => `${delta < 0 ? '−' : '+'}${Math.abs(delta).toFixed(1)}`;
// 디버그 패널의 "기록 내보내기": 누적 사망 기록·구간 최고 JSON을 파일로 내려받는다(플레이테스트 기록표용 — recordExport.ts).
function downloadRecords(records: RecordExport | null): void {
  if (!records) return;
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(records, null, 2)}\n`], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = recordExportFileName(new Date(records.exportedAt));
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0); // 클릭이 내려받기를 시작한 뒤에 푼다
}

function SplitToast({ split }: { split: NonNullable<HudSnapshot['split']> }) {
  const faster = split.delta === null || split.delta < 0;
  return (
    <p className={`split-toast${faster ? ' is-faster' : ' is-slower'}`}>
      <span>구간 {split.segment}</span> <b>{split.time.toFixed(1)}s</b>{' '}
      <span className="split-delta">{split.delta === null ? '첫 기록' : formatDelta(split.delta)}</span>
    </p>
  );
}
function SplitSummary({ summary }: { summary: NonNullable<HudSnapshot['splitSummary']> }) {
  return (
    <p className="split-summary">
      구간 최고 {summary.improved}개 갱신{summary.sumOfBest !== null && <> · 구간 최고 합 <b>{summary.sumOfBest.toFixed(1)}s</b></>}
    </p>
  );
}

// 일시정지 창의 구간 기록 표: 이번 런의 구간 시간과 저장된 구간 최고(기록이 있는 구간만 — GameController의 splitTable).
function SplitTable({ table }: { table: NonNullable<HudSnapshot['splitTable']> }) {
  return (
    <section className="split-table" aria-label="구간 기록">
      <h3>구간 기록</h3>
      {table.rows.length === 0 ? (
        <p>아직 기록이 없어요. 체크포인트를 지나면 구간 시간이 쌓여요.</p>
      ) : (
        <table>
          <thead><tr><th scope="col">구간</th><th scope="col">이번 런</th><th scope="col">최고</th></tr></thead>
          <tbody>
            {table.rows.map((row) => {
              const delta = row.run !== null && row.best !== null ? row.run - row.best : null;
              return (
                <tr key={row.segment}>
                  <th scope="row">{row.segment}</th>
                  <td>
                    {row.run === null ? '—' : `${row.run.toFixed(1)}s`}
                    {delta !== null && <span className={`split-delta ${delta < 0 ? 'is-faster' : 'is-slower'}`}> {formatDelta(delta)}</span>}
                  </td>
                  <td>{row.best === null ? '—' : `${row.best.toFixed(1)}s`}</td>
                </tr>
              );
            })}
          </tbody>
          {table.sumOfBest !== null && <tfoot><tr><th scope="row" colSpan={2}>구간 최고 합</th><td>{table.sumOfBest.toFixed(1)}s</td></tr></tfoot>}
        </table>
      )}
    </section>
  );
}

// 클리어·완료 창의 "이번 런에서 당한 함정". 많이 당한 순서.
function DeathRanking({ ranking }: { ranking: ReturnType<typeof rankDeaths> }) {
  return (
    <section className="death-stats" aria-label="이번 런에서 당한 함정">
      <h3>이번 런에서 당한 함정</h3>
      {ranking.length === 0 ? (
        <p>한 번도 안 당했어요!</p>
      ) : (
        <ol>
          {ranking.map((d) => <li key={d.kind}>{d.name} <b>×{d.count}</b></li>)}
        </ol>
      )}
    </section>
  );
}

export default function App() {
  const [snapshot, setSnapshot] = useState<HudSnapshot>({
    debugPlayer: null, debugDeaths: null, ghostEnabled: false, ghostAvailable: false, deaths: 0, cleared: false, checkpoint: false, time: 0, runDeaths: 0, deathKind: null, deathRepeat: 0, runDeathsByKind: {},
    paused: false, muted: false, volume: 0.8, level: 1, levelCount: 1, best: null, bests: [], newRecord: false, levelDeaths: [], split: null, splitSummary: null, splitTable: null,
  });
  const [announcement, setAnnouncement] = useState('');
  const game = useRef<GameHandle>(null);
  const prevDeaths = useRef(snapshot.deaths);
  const prevPaused = useRef(snapshot.paused);
  const prevLevel = useRef(snapshot.level);
  const prevCleared = useRef(snapshot.cleared);
  const allCleared = snapshot.cleared && snapshot.level === snapshot.levelCount;
  const deathRanking = rankDeaths(snapshot.runDeathsByKind);
  const onSnapshot = useCallback((next: HudSnapshot) => setSnapshot(next), []);

  // 스크린 리더 사용자에게도 사망/클리어 같은 중요한 전환을 알린다 — HUD는 시각적으로만
  // 갱신되고 캔버스 안의 상태 변화는 스크린 리더가 감지할 수 없다.
  useEffect(() => {
    // 레벨이 바뀌면 새 World라 사망 수가 0부터 다시 센다 — 사망 알림으로 오인하지 않게 기준값을 맞추고 레벨 시작을 알린다.
    if (snapshot.level !== prevLevel.current) {
      prevLevel.current = snapshot.level;
      prevDeaths.current = snapshot.deaths;
      prevCleared.current = snapshot.cleared;
      setAnnouncement(`레벨 ${snapshot.level} 시작`);
      return;
    }
    // 클리어 알림은 클리어되는 순간 한 번만 낸다. 클리어 뒤에도 플레이어가 움직여 스냅샷이 계속 오는데(runDeathsByKind는 매번 새 객체라
    // 이 effect도 매번 돈다), 다시 내면 사이에 온 일시정지·재개 알림을 덮어써 같은 클리어 문장이 또 읽힌다.
    if (snapshot.cleared) {
      if (prevCleared.current) return;
      prevCleared.current = true;
      const record = snapshot.newRecord ? ' — 최고 기록 갱신!' : '';
      const next = snapshot.level === snapshot.levelCount ? ' 모든 레벨을 클리어했습니다.' : ' 다음 레벨 버튼이나 N 키로 계속합니다.';
      const top = rankDeaths(snapshot.runDeathsByKind)[0];
      const killer = top ? ` 가장 많이 당한 함정: ${top.name} ${top.count}회.` : '';
      setAnnouncement(`레벨 ${snapshot.level} 클리어! 기록 ${snapshot.time.toFixed(1)}초, 사망 ${snapshot.runDeaths}회${record}${killer}${next}`);
      return;
    }
    if (snapshot.deaths !== prevDeaths.current) {
      prevDeaths.current = snapshot.deaths;
      // 함정에 당했으면 캔버스와 같은 놀리는 문구를 덧붙인다(docs/game-design.md "놀리는 사망 메시지").
      const again = snapshot.deathKind ? repeatLine(snapshot.deathRepeat) : null;
      const taunt = snapshot.deathKind ? ` ${TAUNTS[snapshot.deathKind]}${again ? ` ${again}` : ''}` : '';
      setAnnouncement(`사망 ${snapshot.deaths}번째 — ${snapshot.checkpoint ? '체크포인트에서' : '처음부터'} 다시 시작합니다.${taunt}`);
      prevCleared.current = false;
      return;
    }
    // 클리어 표시가 사망·레벨 전환 없이 풀리면(가짜 클리어 #14에서 멀어짐·바닥 꺼짐, 클리어 후 재시작) 화면 변화와 같이 알린다.
    if (prevCleared.current) {
      prevCleared.current = false;
      setAnnouncement('다시 진행 중');
    }
  }, [snapshot.level, snapshot.levelCount, snapshot.cleared, snapshot.deaths, snapshot.checkpoint, snapshot.time, snapshot.runDeaths, snapshot.newRecord, snapshot.deathKind, snapshot.deathRepeat, snapshot.runDeathsByKind]);

  // 탭 전환으로 자동 정지될 때도 캔버스 오버레이만으로는 스크린 리더가 알 수 없다.
  useEffect(() => {
    if (snapshot.paused === prevPaused.current) return;
    prevPaused.current = snapshot.paused;
    setAnnouncement(snapshot.paused ? '일시정지됨 — P 또는 버튼으로 재개' : '게임 재개');
  }, [snapshot.paused]);

  return (
    <main className="app">
      {/* 게임 화면이 창을 채우도록 머리글은 한 줄로 줄였다(2026-11-24 — UI 개편 2단계). 제목은 여전히 이 페이지의 h1이다. */}
      <header className="topbar">
        <h1>TRAP RUNNER</h1>
        <p>보이는 대로 믿으면 떨어지는 2D 함정 플랫포머 — 함정 37종, 레벨 4개</p>
      </header>
      <div className="game-shell">
        <GameCanvas ref={game} onSnapshot={onSnapshot} />
        {/* 게임 화면 위에 겹치는 HUD와 창(2026-11-24 프로젝트 오너 결정 — 웹 페이지가 아니라 게임처럼 보이게). 글자 라벨은
            스크린 리더용으로 남겨 두고, 화면에는 아이콘과 값만 보인다. */}
        <div className="game-ui">
          <section className="hud" aria-label="게임 상태">
            <div className="hud-group">
              <span className="hud-stat hud-level"><span className="hud-label">LEVEL </span><b>{snapshot.level} / {snapshot.levelCount}</b></span>
              <span className="hud-stat" title="떨어진 횟수"><SkullIcon /><span className="visually-hidden">FALLS </span><b>{snapshot.deaths}</b></span>
              <span className={`hud-stat hud-icon-only${snapshot.checkpoint ? ' is-on' : ''}`} title={snapshot.checkpoint ? '체크포인트 저장됨' : '체크포인트 없음'}><FlagIcon /><span className="visually-hidden">CHECKPOINT {snapshot.checkpoint ? 'SAVED' : 'NONE'}</span></span>
              {snapshot.debugPlayer && (
                <>
                  <span className="hud-stat hud-debug">POSITION <b>{snapshot.debugPlayer.x}, {snapshot.debugPlayer.y}</b></span>
                  <span className="hud-stat hud-debug">GROUNDED <b>{snapshot.debugPlayer.grounded ? 'YES' : 'NO'}</b></span>
                </>
              )}
            </div>
            <div className="hud-group">
              <span className="hud-stat" title="이번 런 시간"><ClockIcon /><span className="visually-hidden">TIME </span><b>{snapshot.time.toFixed(1)}s</b></span>
              <span className="hud-stat hud-best" title="최고 기록"><TrophyIcon /><span className="visually-hidden">BEST </span><b>{snapshot.best ? `${snapshot.best.time.toFixed(1)}s / ${snapshot.best.deaths} FALLS` : '—'}</b>{snapshot.best && <MedalBadge medal={medalFor(snapshot.level - 1, snapshot.best)} />}</span>
              <button type="button" className="hud-button" aria-label="일시정지/재개 (P)" aria-pressed={snapshot.paused} title="일시정지 (P)" onClick={() => game.current?.togglePause()}>
                {snapshot.paused ? <PlayIcon /> : <PauseIcon />}
              </button>
              <button type="button" className="hud-button hud-restart" aria-label="재시작 (R)" title="재시작 (R)" onClick={() => game.current?.restart()}><RestartIcon /></button>
              <button type="button" className="hud-button" aria-label="음소거 (M)" aria-pressed={snapshot.muted} title="음소거 (M)" onClick={() => game.current?.toggleMute()}>
                <SoundIcon muted={snapshot.muted} />
              </button>
            </div>
          </section>
          {snapshot.split && !snapshot.cleared && <SplitToast split={snapshot.split} />}
          {/* 일시정지 창: 클리어 화면이 떠 있으면 그 창이 우선이다(정지 중 클리어 창은 그대로 보인다). */}
          {snapshot.paused && !snapshot.cleared && (
            <div className="overlay">
              <section className="panel" role="dialog" aria-label="일시정지">
                <h2>일시정지</h2>
                <div className="panel-actions">
                  {/* 창이 열리면 키보드 포커스를 "계속하기"로 옮긴다(Space·Enter로 재개, 2026-11-28 리뷰). 클리어 창에는 하지 않는다 — 포커스된
                      "다음 레벨" 버튼은 Space(점프)로 눌려, 가짜 클리어(#14)에서 그대로 바닥이 꺼진다. */}
                  <button type="button" className="primary" autoFocus onClick={() => game.current?.togglePause()}>계속하기 (P)</button>
                  <button type="button" onClick={() => game.current?.restart()}>처음부터 다시 (R)</button>
                  <button type="button" onClick={() => game.current?.toggleMute()}>{snapshot.muted ? '소리 켜기 (M)' : '소리 끄기 (M)'}</button>
                  {/* 고스트: 이 레벨의 가장 빠른 클리어 런을 반투명 흰 실루엣으로(기본 꺼짐). 기록이 없으면 켜도 아직 보이지 않는다. */}
                  <button type="button" aria-pressed={snapshot.ghostEnabled} onClick={() => game.current?.toggleGhost()}>
                    {snapshot.ghostEnabled ? '고스트 끄기' : '고스트 켜기'}{!snapshot.ghostAvailable && <span className="button-note"> · 이 레벨 기록 없음</span>}
                  </button>
                </div>
                <label className="volume">
                  음량 {Math.round(snapshot.volume * 100)}%
                  {/* 마우스·터치로 조절한 뒤 포커스가 남으면 방향키가 슬라이더로 가서 이동이 막힌다 — 손을 떼면 포커스를 놓는다.
                      키보드로 탭해 들어온 경우엔 방향키 조절을 그대로 쓸 수 있다. */}
                  <input
                    type="range" min={0} max={100} step={5}
                    value={Math.round(snapshot.volume * 100)}
                    onChange={(event) => game.current?.setVolume(Number(event.currentTarget.value) / 100)}
                    onPointerUp={(event) => event.currentTarget.blur()}
                  />
                </label>
                {snapshot.splitTable && <SplitTable table={snapshot.splitTable} />}
              </section>
            </div>
          )}
          {/* 클리어 창: 진짜·가짜 클리어(#14) 모두 같은 스냅샷으로 그린다 — 가짜 클리어가 구분되면 안 된다. */}
          {snapshot.cleared && !allCleared && (
            <div className="overlay">
              <section className="panel" role="dialog" aria-label="레벨 클리어">
                <p className="panel-kicker">LEVEL {snapshot.level}</p>
                <h2>{snapshot.newRecord ? 'NEW RECORD!' : 'CLEAR!'}</h2>
                <RunMedal levelIndex={snapshot.level - 1} time={snapshot.time} deaths={snapshot.runDeaths} />
                <dl className="result">
                  <div><dt><ClockIcon />시간</dt><dd>{snapshot.time.toFixed(1)}s</dd></div>
                  <div><dt><SkullIcon />떨어짐</dt><dd>{snapshot.runDeaths}</dd></div>
                  <div><dt><TrophyIcon />최고</dt><dd>{snapshot.best ? `${snapshot.best.time.toFixed(1)}s / ${snapshot.best.deaths}` : '—'}</dd></div>
                </dl>
                {snapshot.splitSummary && <SplitSummary summary={snapshot.splitSummary} />}
                <DeathRanking ranking={deathRanking} />
                <div className="panel-actions">
                  <button type="button" className="primary" onClick={() => game.current?.nextLevel()}>다음 레벨 (N)</button>
                </div>
              </section>
            </div>
          )}
          {allCleared && (
            <div className="overlay">
              <section className="panel panel-wide" role="dialog" aria-label="모든 레벨 클리어">
                <p className="panel-kicker">ALL CLEAR</p>
                <h2>모든 레벨 클리어!</h2>
                <ul className="level-records">
                  {snapshot.bests.map((best, i) => (
                    <li key={i}>
                      <span>{best && <MedalBadge medal={medalFor(i, best)} />}레벨 {i + 1}</span>
                      <b>{best ? `${best.time.toFixed(1)}s / ${best.deaths} FALLS` : '—'}</b>
                      {snapshot.levelDeaths[i] && <span className="level-killer">{topKiller(snapshot.levelDeaths[i])}</span>}
                    </li>
                  ))}
                </ul>
                <DeathRanking ranking={deathRanking} />
                <div className="panel-actions">
                  <button type="button" className="primary" onClick={() => game.current?.nextLevel()}>레벨 1부터 다시 (N)</button>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
      <TouchControls onTouch={(action, pressed) => game.current?.setTouch(action, pressed)} />
      {/* 누적 사망 기록(B를 켰을 때만): 새로고침·새 런에도 남는, 이 레벨의 원인별 사망 수 — 배치 판단용(docs/game-design.md "기록") */}
      {snapshot.debugDeaths && (
        <section className="death-stats debug-deaths" aria-label="누적 사망 기록">
          <h2>누적 사망 기록 — 레벨 {snapshot.level}, {snapshot.debugDeaths.total}회</h2>
          {snapshot.debugDeaths.total === 0 ? (
            <p>아직 기록이 없어요.</p>
          ) : (
            <ol>
              {rankDeaths(snapshot.debugDeaths.kinds).map((d) => <li key={d.kind}>{d.name} <b>×{d.count}</b></li>)}
            </ol>
          )}
          <button type="button" onClick={() => downloadRecords(game.current?.exportRecords() ?? null)}>기록 내보내기 (JSON, 모든 레벨)</button>
          <button type="button" onClick={() => game.current?.clearDeathLog()}>누적 사망 기록 지우기 (모든 레벨)</button>
        </section>
      )}
      <div className="info">
        <section className="card" aria-label="조작법">
          <h2>조작법</h2>
          {/* 입력 방식에 맞는 안내만 보인다(style.css의 pointer: coarse 미디어 쿼리) */}
          <ul className="keys help-keys">
            <li><span className="key-set"><kbd>←</kbd> <kbd>→</kbd> / <kbd>A</kbd> <kbd>D</kbd></span> 이동</li>
            <li><span className="key-set"><kbd>Space</kbd> / <kbd>↑</kbd> / <kbd>W</kbd></span> 점프</li>
            <li><span className="key-set"><kbd>R</kbd></span> 재시작</li>
            <li><span className="key-set"><kbd>P</kbd></span> 일시정지</li>
            <li><span className="key-set"><kbd>M</kbd></span> 음소거</li>
            <li><span className="key-set"><kbd>N</kbd></span> 다음 레벨(클리어 후)</li>
            <li><span className="key-set"><kbd>B</kbd></span> 충돌 박스 표시</li>
          </ul>
          <p className="help help-keys">게임패드: 방향 패드 / 왼쪽 스틱 이동 · A / ↑ 점프 · Start 일시정지 · Select(Back) 재시작 · Y 다음 레벨(클리어 후)</p>
          <p className="help help-touch">◀ ▶ 버튼을 누르고 있는 동안 이동 · ▲ 점프 · 일시정지·재시작·음소거·다음 레벨은 화면의 버튼으로</p>
        </section>
        <section className="card about" aria-label="게임 소개">
          <h2>게임 소개</h2>
          <p>
            Trap Runner는 설치 없이 브라우저에서 바로 하는 횡스크롤 함정 플랫포머입니다. 사라지는 땅, 투명 블록, 가짜 클리어 깃발,
            뒤를 따라오는 그림자처럼 처음 보면 당할 수밖에 없는 함정 37종이 레벨 4개에 숨어 있습니다. 죽으면 무엇에 당했는지 화면에
            표시되니, 다음 시도에서 피해 보세요. 체크포인트에서 다시 시작하고, 레벨마다 최고 기록(시간·떨어진 횟수)이 브라우저에 저장됩니다.
          </p>
        </section>
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">{announcement}</p>
    </main>
  );
}
