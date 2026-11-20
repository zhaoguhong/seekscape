#!/usr/bin/env bash
set -euo pipefail
project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
private_script="$project_root/.local/deployment/deploy.sh"
if [[ ! -f "$private_script" ]]; then
  echo '未配置本机部署工具。请按 docs/deployment.md 构建并部署 dist/。' >&2
  exit 2
fi
exec bash "$private_script" "$@"
