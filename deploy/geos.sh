#!/usr/bin/env bash
# Launch the explore site on geos: build locally, copy code, site and snapshots, (re)start the server.
#
#   deploy/geos.sh            # everything
#   deploy/geos.sh --no-data  # code and site only
#
# geos has no Node, so the site is built here. The server (explore/server.py) is stdlib only and
# runs in a tmux session `explore` on geos, at http://10.9.7.15:$PORT (university network or VPN).
# Snapshots go to /mnt/data/3dtrees/explore/snapshots; shared views live in .../explore/views.
set -euo pipefail

HOST=${EXPLORE_HOST:-geos}
PORT=${EXPLORE_PORT:-23310}
CODE=${EXPLORE_CODE:-'~/3dtrees-descriptors'}
DATA=${EXPLORE_DATA:-/mnt/data/3dtrees/explore}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

echo "== build the site"
(cd site && npm run build)

echo "== copy code and the built site to $HOST:$CODE"
# Tracked files only; --delete is not used, so the .venv on geos stays.
git ls-files -z | rsync -az --from0 --files-from=- ./ "$HOST:$CODE/"
rsync -az --delete site/dist/ "$HOST:$CODE/site/dist/"

if [[ "${1:-}" != "--no-data" ]]; then
  echo "== copy snapshots missing on $HOST"
  # Snapshots are frozen, so existing ones are skipped; then point current at ours.
  for s in data/snapshots/????-??-??-????; do
    rsync -az --ignore-existing "$s" "$HOST:$DATA/snapshots/"
  done
  current=$(readlink data/snapshots/current)
  ssh "$HOST" "ln -sfn $current $DATA/snapshots/current"
fi

echo "== (re)start the server"
ssh "$HOST" "tmux kill-session -t explore 2>/dev/null; cd $CODE && tmux new-session -d -s explore \
  'nice -n 10 python3 -u explore/server.py --data $DATA --site site/dist --host 0.0.0.0 --port $PORT 2>&1 | tee -a $DATA/server.log'"
sleep 2
ssh "$HOST" "curl -sf http://127.0.0.1:$PORT/api/snapshots | head -c 200" && echo
echo "== live at http://10.9.7.15:$PORT (or: ssh -L $PORT:127.0.0.1:$PORT $HOST, then http://localhost:$PORT)"
