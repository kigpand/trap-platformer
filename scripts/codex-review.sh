#!/usr/bin/env bash
# Codex에 리뷰를 요청하고 결과를 파일로 받는다(.claude/skills/codex-review).
# 사용: scripts/codex-review.sh .codex/requests/<요청 파일>.md
# Codex는 읽기 전용 샌드박스로 돌아 파일을 고치지 못한다. 마지막 답(리뷰)은 .codex/reviews/<요청 파일 이름>.md,
# 진행 기록은 같은 이름의 .log에 남는다. 같은 요청을 다시 돌리면(재리뷰·재시도) 이름 끝에 -2, -3…을 붙인다.
set -euo pipefail

request="${1:?요청 파일 경로를 주세요 (.codex/requests/<이름>.md)}"
root="$(git rev-parse --show-toplevel)"
cd "$root"
[ -f "$request" ] || { echo "요청 파일이 없습니다: $request" >&2; exit 1; }
command -v codex >/dev/null || { echo "codex CLI가 없습니다 (npm i -g @openai/codex)" >&2; exit 1; }

mkdir -p .codex/reviews
name="$(basename "$request" .md)"
# 결과(.md)나 로그(.log) 중 하나라도 있는 이름은 건너뛴다 — 결과 없이 실패한 실행의 로그를 다시 실행이 덮어쓰지 않게(Codex 리뷰).
base=".codex/reviews/$name"
n=2
while [ -e "$base.md" ] || [ -e "$base.log" ]; do base=".codex/reviews/$name-$n"; n=$((n + 1)); done
out="$base.md"
log="$base.log"

prompt="AGENTS.md, .codex/review.md, $request 을 읽고 요청대로 리뷰해 주세요. 파일은 고치지 마세요. 최종 답에는 리뷰 결과만 쓰세요."
codex exec --sandbox read-only --color never -C "$root" -o "$out" "$prompt" >"$log" 2>&1 || {
  echo "codex exec 실패 — $log 를 보세요" >&2
  exit 1
}
[ -s "$out" ] || { echo "리뷰 결과가 비었습니다 — $log 를 보세요" >&2; exit 1; }
echo "$out"
