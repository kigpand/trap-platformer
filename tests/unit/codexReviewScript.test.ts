import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// scripts/codex-review.sh(.claude/skills/codex-review): 가짜 codex로 실패·성공을 흉내 내, 결과·로그 파일 이름 고르기를 확인한다.
const script = resolve('scripts/codex-review.sh');
const dirs: string[] = [];

function setup(fakeCodex: string, branch = 'feature/x'): { repo: string; run: () => { ok: boolean; out: string; code: number } } {
  const dir = mkdtempSync(join(tmpdir(), 'codex-review-'));
  dirs.push(dir);
  const bin = join(dir, 'bin');
  const repo = join(dir, 'repo');
  mkdirSync(bin);
  mkdirSync(join(repo, '.codex', 'requests'), { recursive: true });
  writeFileSync(join(bin, 'codex'), `#!/bin/sh\n${fakeCodex}\n`);
  chmodSync(join(bin, 'codex'), 0o755);
  execFileSync('git', ['init', '-q', '-b', branch], { cwd: repo });
  writeFileSync(join(repo, '.codex', 'requests', 'x.md'), '# 요청\n');
  const run = (): { ok: boolean; out: string; code: number } => {
    try {
      const out = execFileSync(script, ['.codex/requests/x.md'], { cwd: repo, env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }, stdio: 'pipe' });
      return { ok: true, out: out.toString().trim(), code: 0 };
    } catch (error) {
      const status = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : -1;
      return { ok: false, out: '', code: status };
    }
  };
  return { repo, run };
}

describe('codex review script', () => {
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  it('keeps the log of a failed run when the same request is run again', () => {
    const { repo, run } = setup('echo "attempt $$" >&2; exit 1');
    expect(run().ok).toBe(false);
    const first = readFileSync(join(repo, '.codex/reviews/x.log'), 'utf8');
    expect(run().ok).toBe(false);
    expect(readFileSync(join(repo, '.codex/reviews/x.log'), 'utf8')).toBe(first); // 첫 실패 기록이 남는다
    expect(existsSync(join(repo, '.codex/reviews/x-2.log'))).toBe(true);
  });

  it('writes the review to a new numbered file on a re-review, and fails on an empty review', () => {
    // 가짜 codex: -o 다음 인자에 리뷰를 쓴다.
    const { repo, run } = setup('while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then echo "## 리뷰" > "$2"; fi; shift; done');
    expect(run()).toEqual({ ok: true, out: '.codex/reviews/x.md', code: 0 });
    expect(run()).toEqual({ ok: true, out: '.codex/reviews/x-2.md', code: 0 });
    expect(readFileSync(join(repo, '.codex/reviews/x-2.md'), 'utf8')).toContain('리뷰');
    const empty = setup('while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then : > "$2"; fi; shift; done');
    expect(empty.run().ok).toBe(false);
  });

  // 가짜 codex 세 가지: -o 파일에 리뷰를 씀 / 결과 없이 실패 / 빈 결과.
  const writes = 'while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then echo "## 리뷰" > "$2"; fi; shift; done';

  it('allows at most two successful reviews per branch, counting only successes, across reruns', () => {
    const { repo, run } = setup(`if [ -f "$FAIL_ONCE" ]; then rm "$FAIL_ONCE"; exit 1; fi; ${writes}`);
    const failOnce = join(repo, 'fail-once');
    process.env.FAIL_ONCE = failOnce;
    try {
      writeFileSync(failOnce, '');
      expect(run().ok).toBe(false); // 결과 없이 실패 — 세지 않는다
      expect(run()).toMatchObject({ ok: true, out: '.codex/reviews/x-2.md' }); // 재시도 성공(-2) — 1회
      expect(run().ok).toBe(true); // 2회
      expect(run()).toMatchObject({ ok: false, code: 3 }); // 세 번째는 거부
      expect(readFileSync(join(repo, '.codex/reviews/ledger.tsv'), 'utf8').trim().split('\n')).toHaveLength(2);
    } finally { delete process.env.FAIL_ONCE; }
  });

  it('does not count an empty review, and compares branch names literally', () => {
    const empty = setup('while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then : > "$2"; fi; shift; done', 'feature/a.b');
    expect(empty.run().ok).toBe(false);
    expect(existsSync(join(empty.repo, '.codex/reviews/ledger.tsv'))).toBe(false);
    const { repo, run } = setup(writes, 'feature/a.b');
    mkdirSync(join(repo, '.codex/reviews'), { recursive: true });
    writeFileSync(join(repo, '.codex/reviews/ledger.tsv'), 'feature/axb\tabc\t.codex/reviews/o.md\nfeature/axb\tdef\t.codex/reviews/p.md\n'); // 다른 브랜치가 2번
    expect(run().ok).toBe(true); // feature/a.b는 0번이라 실행된다
  });

  it('pins the review model, skips the user config, and closes stdin', () => {
    // 가짜 codex: 받은 인자와 stdin 종류를 기록하고 리뷰를 쓴다. 시험 러너의 stdin은 소켓이라, /dev/null(문자 장치)로 바뀌었는지 본다.
    const { repo, run } = setup(`echo "$@" > args.txt; if [ -c /dev/stdin ]; then echo devnull; else echo inherited; fi > stdin.txt; ${writes}`);
    expect(run().ok).toBe(true);
    const args = readFileSync(join(repo, 'args.txt'), 'utf8');
    expect(args).toContain('-m gpt-6.2-sol');
    expect(args).toContain('--ignore-user-config');
    expect(args).toContain('--sandbox read-only');
    expect(readFileSync(join(repo, 'stdin.txt'), 'utf8').trim()).toBe('devnull');
  });
});
