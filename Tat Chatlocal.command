#!/bin/bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
PID_FILE="$PROJECT_DIR/data/chatlocal-launcher.pid"
PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin${PATH:+:$PATH}"
export PATH

if [[ ! -f "$PID_FILE" ]]; then
  echo "Không thấy Chatlocal được khởi chạy bằng file bật."
  read -r -p "Nhấn Enter để đóng..."
  exit 0
fi

SERVER_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
if [[ ! "$SERVER_PID" =~ ^[0-9]+$ ]] || ! kill -0 "$SERVER_PID" 2>/dev/null; then
  rm -f "$PID_FILE"
  echo "Chatlocal đã dừng rồi."
  read -r -p "Nhấn Enter để đóng..."
  exit 0
fi

PROCESS_CWD="$(lsof -a -p "$SERVER_PID" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 || true)"
if [[ "$PROCESS_CWD" != "$PROJECT_DIR" ]]; then
  rm -f "$PID_FILE"
  echo "PID đã cũ; mình không dừng tiến trình khác."
  read -r -p "Nhấn Enter để đóng..."
  exit 1
fi

kill -TERM "$SERVER_PID"
for _ in $(seq 1 20); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    rm -f "$PID_FILE"
    echo "Đã dừng Chatlocal."
    read -r -p "Nhấn Enter để đóng..."
    exit 0
  fi
  sleep 0.5
done

echo "Đã gửi yêu cầu dừng Chatlocal; tiến trình vẫn đang thoát."
read -r -p "Nhấn Enter để đóng..."
