#!/bin/sh
# fetch-node-sidecar.sh — fetch the pinned Node binary for the Tauri shell.
#
# Downloads the official Node distribution for the host platform, verifies
# its SHA-256 against SHASUMS256.txt, and installs the binary as
# src-tauri/binaries/story-studio-node-<target-triple> (Tauri externalBin).
# Run on the build host before `tauri build`. Host only: no cross-fetch.
#
# Pinned: v22.24.0. The v26.15.1 binary measured 141 MB, over the 120 MB
# spike limit; v22.24.0 is 108 MB. Do not strip the binary — stripped
# copies were SIGKILLed on startup in the spike.
set -eu

NODE_VERSION=v22.24.0
REPO_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
DEST_DIR="$REPO_ROOT/src-tauri/binaries"

case "$(uname -s)/$(uname -m)" in
  Darwin/arm64)  PLATFORM=darwin-arm64; TRIPLE=aarch64-apple-darwin; EXT=tar.xz ;;
  Darwin/x86_64) PLATFORM=darwin-x64;   TRIPLE=x86_64-apple-darwin;  EXT=tar.xz ;;
  Linux/x86_64)  PLATFORM=linux-x64;    TRIPLE=x86_64-unknown-linux-gnu; EXT=tar.xz ;;
  Linux/aarch64) PLATFORM=linux-arm64;  TRIPLE=aarch64-unknown-linux-gnu; EXT=tar.xz ;;
  MINGW*|MSYS*)  PLATFORM=win-x64;      TRIPLE=x86_64-pc-windows-msvc; EXT=zip ;;
  *) echo "fetch-node-sidecar: unsupported host: $(uname -s)/$(uname -m)" >&2; exit 1 ;;
esac

ARCHIVE="node-$NODE_VERSION-$PLATFORM.$EXT"
DEST="$DEST_DIR/story-studio-node-$TRIPLE"
if [ "$EXT" = zip ]; then DEST="$DEST.exe"; fi
BASE="https://nodejs.org/dist/$NODE_VERSION"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT INT TERM

echo "fetch-node-sidecar: $NODE_VERSION $PLATFORM -> $DEST"
curl -fsSL --max-time 300 -o "$TMP/$ARCHIVE" "$BASE/$ARCHIVE"
curl -fsSL --max-time 60 -o "$TMP/SHASUMS256.txt" "$BASE/SHASUMS256.txt"
if command -v sha256sum >/dev/null 2>&1; then
  (cd "$TMP" && sha256sum -c --ignore-missing SHASUMS256.txt >/dev/null)
elif command -v shasum >/dev/null 2>&1; then
  (cd "$TMP" && grep " $ARCHIVE\$" SHASUMS256.txt | shasum -a 256 -c - >/dev/null)
else
  echo "fetch-node-sidecar: no sha256sum or shasum found" >&2; exit 1
fi

mkdir -p "$DEST_DIR" "$TMP/extract"
if [ "$EXT" = tar.xz ]; then
  tar -xJf "$TMP/$ARCHIVE" -C "$TMP/extract" --strip-components=1 "node-$NODE_VERSION-$PLATFORM/bin/node"
  SRC="$TMP/extract/bin/node"
else
  unzip -q -o "$TMP/$ARCHIVE" -d "$TMP/extract" "node-$NODE_VERSION-$PLATFORM/node.exe"
  SRC="$TMP/extract/node-$NODE_VERSION-$PLATFORM/node.exe"
fi
install -m 755 "$SRC" "$DEST"
echo "fetch-node-sidecar: installed $DEST ($(wc -c < "$DEST" | tr -d ' ') bytes)"
