#!/bin/bash
set -euo pipefail
umask 077

OPEN_BROWSER=true
if [[ "${1:-}" == "--no-browser" ]]; then OPEN_BROWSER=false; fi

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
APP_URL="http://127.0.0.1:3040"
PID_FILE="$PROJECT_DIR/data/chatlocal-launcher.pid"
PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin${PATH:+:$PATH}"
export PATH

cd "$PROJECT_DIR" || {
  echo "Không tìm thấy thư mục: $PROJECT_DIR"
  read -r -p "Nhấn Enter để đóng..."
  exit 1
}

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Cần cài Node.js 20 trở lên để chạy Chatlocal."
  read -r -p "Nhấn Enter để đóng..."
  exit 1
fi

mkdir -p "$PROJECT_DIR/data"

if [[ ! -f "$PROJECT_DIR/.env" ]]; then
  cp "$PROJECT_DIR/.env.example" "$PROJECT_DIR/.env"
fi

if [[ ! -x "$PROJECT_DIR/node_modules/.bin/tsx" ]]; then
  echo "Đang cài thư viện lần đầu..."
  npm install || {
    echo "Cài thư viện thất bại. Xem lỗi phía trên rồi thử mở lại file này."
    read -r -p "Nhấn Enter để đóng..."
    exit 1
  }
fi

if [[ -f "$PID_FILE" ]]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [[ "$OLD_PID" =~ ^[0-9]+$ ]] && kill -0 "$OLD_PID" 2>/dev/null; then
    OLD_CWD="$(lsof -a -p "$OLD_PID" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 || true)"
    if [[ "$OLD_CWD" == "$PROJECT_DIR" ]]; then
      echo "Chatlocal đang chạy: $APP_URL"
      if $OPEN_BROWSER; then open "$APP_URL"; fi
      exit 0
    fi
  fi
  rm -f "$PID_FILE"
fi

if lsof -nP -iTCP:3040 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Cổng 3040 đang được ứng dụng khác sử dụng. Đóng ứng dụng đó rồi thử lại."
  read -r -p "Nhấn Enter để đóng..."
  exit 1
fi

npm run dev &
SERVER_PID=$!
printf '%s\n' "$SERVER_PID" > "$PID_FILE"

cleanup() {
  trap - EXIT INT TERM
  if kill -0 "$SERVER_PID" 2>/dev/null; then
    kill -TERM "$SERVER_PID" 2>/dev/null || true
  fi
  rm -f "$PID_FILE"
}
trap cleanup EXIT INT TERM

echo "Đang khởi động Chatlocal..."
READY=0
for _ in $(seq 1 45); do
  if curl -fsS --max-time 1 "$APP_URL" >/dev/null 2>&1; then
    READY=1
    break
  fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    break
  fi
  sleep 1
done

if [[ "$READY" -ne 1 ]]; then
  echo "Chatlocal chưa khởi động được. Xem lỗi phía trên."
  wait "$SERVER_PID" || true
  exit 1
fi

echo "Chatlocal đang chạy tại $APP_URL"
if $OPEN_BROWSER; then open "$APP_URL"; fi
echo "Giữ cửa sổ này mở. Dùng file 'Tat Chatlocal.command' để dừng."
wait "$SERVER_PID"
