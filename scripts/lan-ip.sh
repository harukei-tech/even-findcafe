#!/usr/bin/env bash
# Windows ホストの LAN 側 IPv4 アドレス (デフォルトゲートウェイを持つ稼働中のアダプタ) を出力する。
# スマホから開発サーバーに届くのはこのアドレス。環境変数 LAN_IP があればそれを優先。
set -euo pipefail
if [[ -n "${LAN_IP:-}" ]]; then echo "$LAN_IP"; exit 0; fi
ip=$(powershell.exe -NoProfile -Command \
  "(Get-NetIPConfiguration | Where-Object { \$_.IPv4DefaultGateway -ne \$null -and \$_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1).IPv4Address.IPAddress" \
  2>/dev/null | tr -d '\r\n')
if [[ -z "$ip" ]]; then
  echo "Windows の LAN IP を取得できませんでした。LAN_IP=192.168.x.x を指定してください" >&2
  exit 1
fi
echo "$ip"
