#!/usr/bin/env bash
# 実機用 QR コードを表示する (WSL 側で実行)。コンテナからはホストの LAN IP が見えないので、ここで調べて渡す。
# 例: scripts/qr.sh                    → http://<LAN IP>:5180
#     scripts/qr.sh --path '/?mock=35.6812,139.7671'
set -euo pipefail
cd "$(dirname "$0")/.."
ip=$(scripts/lan-ip.sh)
echo "Dev server URL: http://$ip:5180"
[[ " $* " == *" --path "* ]] || set -- --path / "$@"
docker compose exec dev npx evenhub qr --http --ip "$ip" --port 5180 "$@"
