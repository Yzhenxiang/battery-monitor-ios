#!/bin/bash
set -euo pipefail
project_dir="$(cd "$(dirname "$0")/.." && pwd)"
prototype_dir="$(cd "$project_dir/../battery-prototype" && pwd)"
cd "$prototype_dir"
node scripts/check-mobile-runtime.mjs
node node_modules/vite/bin/vite.js build --config "$project_dir/Web/vite.config.mts"
cp "$project_dir/Web/index.html" "$project_dir/Web/host.css" "$project_dir/.build/Web/"
