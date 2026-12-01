#!/usr/bin/env bash
# Codex에 리뷰를 요청하고 결과를 파일로 받는다(.claude/skills/codex-review).
# 사용: scripts/codex-review.sh .codex/requests/<요청 파일>.md
# Codex는 읽기 전용 샌드박스로 돌아 파일을 고치지 못한다. 마지막 답(리뷰)은 .codex/reviews/<요청 파일 이름>.md,
# 진행 기록은 같은 이름의 .log에 남는다. 같은 요청을 다시 돌리면(재리뷰·재시도) 이름 끝에 -2, -3…을 붙인다.
# 성공한 리뷰는 .codex/reviews/ledger.tsv에 "브랜치<탭>커밋<탭>결과 파일"로 남기고, 지금 브랜치에 성공한 리뷰가 이미
# MAX_REVIEWS번이면 실행하지 않는다(브랜치당 최대 2회 — 세션·재시도와 관계없이 성공한 리뷰만 센다, Codex 리뷰).
set -euo pipefail

request="${1:?요청 파일 경로를 주세요 (.codex/requests/<이름>.md)}"
root="$(git rev-parse --show-toplevel)"
cd "$root"
[ -f "$request" ] || { echo "요청 파일이 없습니다: $request" >&2; exit 1; }
command -v codex >/dev/null || { echo "codex CLI가 없습니다 (npm i -g @openai/codex)" >&2; exit 1; }

MAX_REVIEWS=2
ledger=".codex/reviews/ledger.tsv"
branch="$(git branch --show-current)"
[ -n "$branch" ] || { echo "브랜치에 있지 않습니다(detached HEAD)" >&2; exit 1; }
mkdir -p .codex/reviews
done_count=0
[ -f "$ledger" ] && done_count="$(awk -F '\t' -v b="$branch" '$1 == b' "$ledger" | wc -l | tr -d ' ')"
if [ "$done_count" -ge "$MAX_REVIEWS" ]; then
  echo "브랜치 $branch 는 이미 Codex 리뷰를 ${done_count}번 받았습니다(최대 ${MAX_REVIEWS}번) — 오너에게 맡기세요" >&2
  exit 3
fi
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
printf '%s\t%s\t%s\n' "$branch" "$(git rev-parse HEAD)" "$out" >>"$ledger"
echo "$out"
