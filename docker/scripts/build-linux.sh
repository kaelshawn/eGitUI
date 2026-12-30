#!/usr/bin/env bash
set -euo pipefail
cd /workspace

ARCH="${LINUX_ARCH:-x64}"
TARGETS="${LINUX_TARGETS:-AppImage,deb}"
OUTPUT_DIR="${OUTPUT_DIR:-dist-linux}"
ELECTRON_VERSION="${ELECTRON_VERSION:-39.8.10}"

mkdir -p resources/addons

echo "==> [linux] installing npm dependencies (ignore-scripts to avoid host postinstall)"
if [ ! -x node_modules/.bin/electron-vite ]; then
  npm install --no-audit --no-fund --ignore-scripts
fi

echo "==> [linux] building renderer / main process"
npm run build

echo "==> [linux] resolving libgit2 via Conan (static)"
conan profile detect --force
if [ -n "${HTTPS_PROXY:-${https_proxy:-}}" ]; then
  PROXY_URL="${HTTPS_PROXY:-${https_proxy}}"
  HTTP_URL="${HTTP_PROXY:-${http_proxy:-${PROXY_URL}}}"
  mkdir -p "${CONAN_HOME:-/root/.conan2}"
  cat > "${CONAN_HOME:-/root/.conan2}/global.conf" <<EOF
core.net.http:proxies={"http": "${HTTP_URL}", "https": "${PROXY_URL}"}
core.net.http:timeout=120
core.net.http:max_retries=5
EOF
fi
conan install . \
  -of build/conan \
  -s build_type=Release \
  -o "libgit2/*:shared=False" \
  -o "libgit2/*:with_https=openssl" \
  -o "libgit2/*:with_libssh2=True" \
  --build=missing

TOOLCHAIN="/workspace/build/conan/build/Release/generators/conan_toolchain.cmake"
if [ ! -f "${TOOLCHAIN}" ]; then
  echo "ERROR: Conan toolchain not found at ${TOOLCHAIN}" >&2
  find build/conan -name 'conan_toolchain.cmake' -print >&2 || true
  exit 1
fi

echo "==> [linux] compiling git-helper.node (cmake-js + Conan toolchain)"
# addons is a named-volume mount point: clear contents, not the mount itself
find addons -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
ELECTRON_MIRROR="${CMAKE_JS_ELECTRON_MIRROR:-https://artifacts.electronjs.org/headers/dist}" \
npx cmake-js compile \
  --runtime=electron \
  --runtime-version="${ELECTRON_VERSION}" \
  --arch="${ARCH}" \
  --out=./addons \
  --CDCMAKE_TOOLCHAIN_FILE="${TOOLCHAIN}" \
  --CDCMAKE_BUILD_TYPE=Release

if [ ! -f resources/addons/git-helper.node ]; then
  echo "ERROR: resources/addons/git-helper.node was not produced" >&2
  find addons -maxdepth 4 -name 'git-helper.node' -print >&2 || true
  exit 1
fi
echo "==> [linux] native addon ready:"
file resources/addons/git-helper.node
ldd resources/addons/git-helper.node || true

IFS=',' read -r -a TARGET_LIST <<< "${TARGETS}"
echo "==> [linux] packaging: electron-builder --linux ${TARGET_LIST[*]} --${ARCH} -> ${OUTPUT_DIR}"
npx electron-builder --linux "${TARGET_LIST[@]}" --"${ARCH}" --publish never \
  --config.directories.output="${OUTPUT_DIR}"

echo "==> [linux] artifacts in ${OUTPUT_DIR}/"
ls -lh "${OUTPUT_DIR}/"
