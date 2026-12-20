#!/usr/bin/env bash
# Venoxal Flow one-click setup for Mac and Linux.
#   bash setup.sh          set everything up, make the demo video, start the app
#   bash setup.sh --start  just start the app (what Start-Mac.command does)
# Everything it installs is free and goes inside this folder (.venoxal-tools/),
# so it needs no password and changes nothing else on the computer.
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(pwd)"
NODE_MAJOR=22
TOOLS="$ROOT/.venoxal-tools"

say() { printf '\n== %s\n' "$1"; }
die() { printf '\nSetup stopped: %s\n' "$1"; printf 'Press Enter to close.'; read -r _ || true; exit 1; }

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  local major
  major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  [ "$major" -ge "$NODE_MAJOR" ]
}

download() { # url file
  if command -v curl >/dev/null 2>&1; then curl -fL --retry 3 --progress-bar -o "$2" "$1"; else wget -O "$2" "$1"; fi
}

install_node() {
  local os arch base file sums
  case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) die "this computer is not a Mac or Linux; on Windows double-click setup.bat" ;; esac
  case "$(uname -m)" in arm64 | aarch64) arch=arm64 ;; x86_64 | amd64) arch=x64 ;; *) die "unknown processor $(uname -m)" ;; esac
  base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
  mkdir -p "$TOOLS"
  sums="$TOOLS/SHASUMS256.txt"
  download "$base/SHASUMS256.txt" "$sums" || die "could not reach nodejs.org. Check the internet and try again."
  file="$(grep -o "node-v[0-9.]*-${os}-${arch}\.tar\.gz" "$sums" | head -n 1)"
  [ -n "$file" ] || die "no Node.js download found for ${os}-${arch}"
  echo "  Downloading $file (free, about 50 MB, once)..."
  download "$base/$file" "$TOOLS/$file" || die "Node.js download failed"
  local want got
  want="$(grep " $file\$" "$sums" | cut -d' ' -f1)"
  if command -v shasum >/dev/null 2>&1; then got="$(shasum -a 256 "$TOOLS/$file" | cut -d' ' -f1)"; else got="$(sha256sum "$TOOLS/$file" | cut -d' ' -f1)"; fi
  [ "$want" = "$got" ] || die "the Node.js download is damaged; run setup again"
  rm -rf "$TOOLS/node"
  mkdir -p "$TOOLS/node"
  tar -xzf "$TOOLS/$file" -C "$TOOLS/node" --strip-components 1
  rm -f "$TOOLS/$file" "$sums"
}

say "Venoxal Flow setup"
# A Node.js that setup downloaded earlier comes first.
if [ -x "$TOOLS/node/bin/node" ]; then export PATH="$TOOLS/node/bin:$PATH"; fi
if node_ok; then
  echo "  [ok] Node.js $(node -v)"
else
  say "Installing Node.js $NODE_MAJOR (inside this folder)"
  install_node
  export PATH="$TOOLS/node/bin:$PATH"
  node_ok || die "Node.js did not install correctly"
  echo "  [ok] Node.js $(node -v)"
fi

if [ "${1:-}" != "--start" ] || [ ! -d node_modules/tsx ]; then
  say "Installing the app's packages (first time takes a few minutes)"
  npm install --no-audit --no-fund --loglevel=error || die "npm install failed. Check the internet and run setup again."
  [ -f node_modules/tsx/dist/cli.mjs ] || die "the packages did not install. Run setup again."
fi

exec node node_modules/tsx/dist/cli.mjs scripts/setup.ts "$@"
