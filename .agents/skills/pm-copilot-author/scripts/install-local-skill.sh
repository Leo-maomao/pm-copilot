#!/bin/sh
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
# 覆盖当前用户的本机 skills 副本；不改业务仓库。Codex 常见从 ~/.codex/skills 或
# ~/.agents/skills 发现用户技能，两处都安装，换机器重跑本脚本即可。
for target in "${CODEX_HOME:-$HOME/.codex}/skills/pm-copilot-author" "$HOME/.agents/skills/pm-copilot-author"; do
  mkdir -p "$target/scripts" "$target/references" "$target/assets/requirement-handoff"
  cp "$root/SKILL.md" "$target/SKILL.md"
  cp "$root/scripts/validate-requirement-handoff.mjs" "$target/scripts/validate-requirement-handoff.mjs"
  cp "$root/scripts/import-requirement.mjs" "$target/scripts/import-requirement.mjs"
  cp "$root/scripts/install-local-skill.sh" "$target/scripts/install-local-skill.sh"
  cp "$root/references/requirement-handoff.md" "$target/references/requirement-handoff.md"
  cp "$root/assets/requirement-handoff/requirement.md" "$root/assets/requirement-handoff/handoff.json" "$target/assets/requirement-handoff/"
  chmod 755 "$target/scripts/validate-requirement-handoff.mjs" "$target/scripts/import-requirement.mjs" "$target/scripts/install-local-skill.sh"
  printf '已安装 %s\n' "$target"
done
