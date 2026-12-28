#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
if ! node --version >/dev/null 2>&1 && [ -x "$HOME/.nvm/versions/node/v24.14.0/bin/node" ]; then
    export PATH="$HOME/.nvm/versions/node/v24.14.0/bin:$PATH"
fi
[ -d node_modules/web3 ] || npm ci
exec npm start
