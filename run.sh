#!/bin/sh
set -eu
cd -P "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
    printf '%s\n' '[ERROR] Install Node.js and reopen this launcher.' >&2
    exit 1
fi
exec node scripts/run.mjs "$@"
