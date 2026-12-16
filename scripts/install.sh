#!/bin/sh
set -eu

script_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)

if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' 'Install Node.js 22.12 or later and add it to PATH first.' >&2
  exit 1
fi

exec node "$script_dir/install.mjs" "$@"
