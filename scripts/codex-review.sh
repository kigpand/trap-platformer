#!/usr/bin/env bash
# Codex에 리뷰를 요청하고 결과를 파일로 받는다(.claude/skills/codex-review).
# 사용: scripts/codex-review.sh .codex/requests/<요청 파일>.md
# Codex는 읽기 전용 샌드박스로 돌아 파일을 고치지 못한다. 마지막 답(리뷰)은 .codex/reviews/<요청 파일 이름>.md,
# 진행 기록은 같은 이름의 .log에 남는다. 같은 요청을 다시 돌리면(재리뷰) 이름 끝에 -2, -3…을 붙인다.
set -euo pipefail

request="${1:?요청 파일 경로를 주세요 (.codex/requests/<이름>.md)}"
root="$(git rev-parse --show-toplevel)"
cd "$root"
[ -f "$request" ] || { echo "요청 파일이 없습니다: $request" >&2; exit 1; }
command -v codex >/dev/null || { echo "codex CLI가 없습니다 (npm i -g @openai/codex)" >&2; exit 1; }

mkdir -p .codex/reviews
name="$(basename "$request" .md)"
out=".codex/reviews/$name.md"
n=2
while [ -e "$out" ]; do out=".codex/reviews/$name-$n.md"; n=$((n + 1)); done
log="${out%.md}.log"

prompt="AGENTS.md, .codex/review.md, $request 을 읽고 요청대로 리뷰해 주세요. 파일은 고치지 마세요. 최종 답에는 리뷰 결과만 쓰세요."
codex exec --sandbox read-only --color never -C "$root" -o "$out" "$prompt" >"$log" 2>&1 || {
  echo "codex exec 실패 — $log 를 보세요" >&2
  exit 1
}
[ -s "$out" ] || { echo "리뷰 결과가 비었습니다 — $log 를 보세요" >&2; exit 1; }
echo "$out"
