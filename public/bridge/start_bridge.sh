#!/usr/bin/env bash
# Novaa Antenna bridge launcher (macOS / Linux)
# Run: bash start_bridge.sh   (or chmod +x start_bridge.sh && ./start_bridge.sh)
cd "$(dirname "$0")" || exit 1

if [ ! -f aneean_bridge.py ]; then
  echo "Bridge file not found - downloading it from the Novaa Antenna website..."
  curl -fsSL "https://jackreacher007316.github.io/aneean-antenna-ai/bridge/aneean_bridge.py" -o aneean_bridge.py \
    || wget -q "https://jackreacher007316.github.io/aneean-antenna-ai/bridge/aneean_bridge.py" -O aneean_bridge.py
fi

PY=""
if command -v python3 >/dev/null 2>&1; then PY=python3
elif command -v python >/dev/null 2>&1; then PY=python
fi
if [ -z "$PY" ]; then
  echo "Python 3 was not found on this PC. Install Python 3, then run this launcher again."
  exit 1
fi

echo "Checking MATLAB / CST on this PC..."
"$PY" aneean_bridge.py --selftest
echo
echo "============================================================"
echo " Starting Novaa bridge on http://127.0.0.1:8765"
echo " Keep this terminal OPEN while using the website."
echo " Open the website Main Studio tab - MATLAB/CST on THIS PC"
echo " will connect automatically within seconds. Ctrl+C stops it."
echo "============================================================"
exec "$PY" aneean_bridge.py
