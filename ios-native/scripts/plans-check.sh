#!/bin/bash
# Price my plans: builds the UI-free core (GreenCabinets/Plans/Core) with swiftc for the Mac,
# together with PlansCheck/main.swift, and runs the checks against the real plans-engine.js.
#
#   ios-native/scripts/plans-check.sh            offline checks
#   ios-native/scripts/plans-check.sh --live     also asks the real plan-read status and plan-quote table
#
# Prints "PASS n", or the first failure, and exits non-zero on failure.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(mktemp -d "${TMPDIR:-/tmp}/plans-check.XXXXXX")"
trap 'rm -rf "$OUT"' EXIT

swiftc -parse-as-library -swift-version 5 -target "$(uname -m)-apple-macos14" \
  "$ROOT"/GreenCabinets/Plans/Core/*.swift "$ROOT/PlansCheck/main.swift" \
  -o "$OUT/plans-check"

"$OUT/plans-check" "$ROOT/GreenCabinets/Resources/Plans/plans-engine.js" "$@"
