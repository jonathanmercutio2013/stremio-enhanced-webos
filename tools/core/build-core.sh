#!/bin/sh
# Container script of tools/build-core.mjs. Stage "build": cargo build with an MVP-leaning baseline. Stage "bindgen": wasm-bindgen on the section-stripped module.
# Runs inside rust:1.95 (= stremio-core's rust-toolchain.toml). /src = stremio-core checkout, /out = outputs.
set -ex
STAGE=${1:-build}
rustup target add wasm32-unknown-unknown
WBG_VER=$(tr -d "\r" < /src/Cargo.lock | grep -A1 "^name = .wasm-bindgen.$" | grep "^version" | head -1 | cut -d\" -f2)
echo "wasm-bindgen $WBG_VER"
export PATH=/cargo-tools/bin:$PATH
if [ "$STAGE" = build ]; then
  cd /src/stremio-core-web
  export CARGO_TARGET_DIR=/cargo-target
  export RUSTFLAGS="${CORE_RUSTFLAGS:--C target-cpu=mvp -C target-feature=+mutable-globals,+sign-ext,+nontrapping-fptoint,+bulk-memory}"
  cargo build --release --target wasm32-unknown-unknown --locked --lib
  cp /cargo-target/wasm32-unknown-unknown/release/stremio_core_web.wasm /out/raw.wasm
else
  (command -v wasm-bindgen && wasm-bindgen --version | grep -q "$WBG_VER") || cargo install --locked --root /cargo-tools wasm-bindgen-cli --version "$WBG_VER"
  rm -rf /out/wasm_build; mkdir -p /out/wasm_build
  wasm-bindgen --target web --no-typescript --out-dir /out/wasm_build --out-name stremio_core_web /out/raw-stripped.wasm
  ls -la /out/wasm_build
fi
