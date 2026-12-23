#!/usr/bin/env bash
# Build the web bundle, fetch the Node sidecar, and package the Tauri app.
# Usage: scripts/tauri-build.sh <bundle types>   (for example: app, nsis, appimage,deb)
#
# Rust stores source paths in the binary. The remap keeps the builder's home
# folder out of a public release.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
./scripts/fetch-node-sidecar.sh
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=${USERPROFILE:-$HOME}=~"
npx tauri build --bundles "$1"
