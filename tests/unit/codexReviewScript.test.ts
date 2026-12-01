import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// scripts/codex-review.sh(.claude/skills/codex-review): 가짜 codex로 실패·성공을 흉내 내, 결과·로그 파일 이름 고르기를 확인한다.
const script = resolve('scripts/codex-review.sh');
const dirs: string[] = [];

function setup(fakeCodex: string): { repo: string; run: () => { ok: boolean; out: string } } {
  const dir = mkdtempSync(join(tmpdir(), 'codex-review-'));
  dirs.push(dir);
  const bin = join(dir, 'bin');
  const repo = join(dir, 'repo');
  mkdirSync(bin);
  mkdirSync(join(repo, '.codex', 'requests'), { recursive: true });
  writeFileSync(join(bin, 'codex'), `#!/bin/sh\n${fakeCodex}\n`);
  chmodSync(join(bin, 'codex'), 0o755);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  writeFileSync(join(repo, '.codex', 'requests', 'x.md'), '# 요청\n');
  const run = (): { ok: boolean; out: string } => {
    try {
      const out = execFileSync(script, ['.codex/requests/x.md'], { cwd: repo, env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }, stdio: 'pipe' });
      return { ok: true, out: out.toString().trim() };
    } catch { return { ok: false, out: '' }; }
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
    expect(run()).toEqual({ ok: true, out: '.codex/reviews/x.md' });
    expect(run()).toEqual({ ok: true, out: '.codex/reviews/x-2.md' });
    expect(readFileSync(join(repo, '.codex/reviews/x-2.md'), 'utf8')).toContain('리뷰');
    const empty = setup('while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then : > "$2"; fi; shift; done');
    expect(empty.run().ok).toBe(false);
  });
});
