#!/usr/bin/env bash
set -euo pipefail
cd /workspace

ARCH="${MAC_ARCH:-x64}"                 # x64 | arm64
TARGETS="${MAC_TARGETS:-dmg,zip}"       # dmg | zip | dmg,zip
BUILD_ADDON="${MAC_BUILD_ADDON:-0}"     # 1 = osxcross cross-compile, 0 = use prebuilt addon
OUTPUT_DIR="${OUTPUT_DIR:-dist-mac}"
ELECTRON_VERSION="${ELECTRON_VERSION:-39.8.10}"
SDK_VERSION="${MAC_SDK_VERSION:-11.3}"
SDK_FILE="${MAC_SDK_FILE:-/opt/sdk/MacOSX${SDK_VERSION}.sdk.tar.xz}"
OSXCROSS_BIN="${OSXCROSS_ROOT}/target/bin"

mkdir -p resources/addons

echo "==> [mac] installing npm dependencies (ignore-scripts to avoid host postinstall)"
if [ ! -x node_modules/.bin/electron-vite ]; then
  npm install --no-audit --no-fund --ignore-scripts
fi

echo "==> [mac] building renderer / main process"
npm run build

if [ "${BUILD_ADDON}" = "1" ]; then
  if [ ! -f "${SDK_FILE}" ]; then
    echo "ERROR: macOS SDK not found at ${SDK_FILE}" >&2
    echo "Place MacOSX${SDK_VERSION}.sdk.tar.xz in docker/sdk/ (extracts to MacOSX${SDK_VERSION}.sdk)," >&2
    echo "or set MAC_SDK_FILE / MAC_SDK_VERSION. Apple's SDK is not redistributed in this repo." >&2
    exit 1
  fi

  if [ ! -x "${OSXCROSS_BIN}/clang" ]; then
    echo "==> [mac] installing osxcross (first run only, cached in named volume)"
    if [ ! -d "${OSXCROSS_ROOT}/.git" ]; then
      rm -rf "${OSXCROSS_ROOT}"
      git clone --depth 1 https://github.com/tpoechtrager/osxcross.git "${OSXCROSS_ROOT}"
    fi
    mkdir -p "${OSXCROSS_ROOT}/tarballs"
    cp "${SDK_FILE}" "${OSXCROSS_ROOT}/tarballs/MacOSX${SDK_VERSION}.sdk.tar.xz"
    (cd "${OSXCROSS_ROOT}" && UNATTENDED=1 SDK_VERSION="${SDK_VERSION}" ./build.sh)
  fi

  HOST_PREFIX="x86_64-apple-darwin"
  MAC_OSX_ARCH="x86_64"
  if [ "${ARCH}" = "arm64" ]; then
    HOST_PREFIX="aarch64-apple-darwin"
    MAC_OSX_ARCH="arm64"
  fi
  OSXCROSS_HOST="$(basename "$(ls "${OSXCROSS_BIN}"/${HOST_PREFIX}*-clang++ | head -1)" -clang++)"
  OSXCROSS_SDK="$(find "${OSXCROSS_ROOT}/target/SDK" -maxdepth 1 -type d -name 'MacOSX*.sdk' | head -1)"

  if [ -z "${OSXCROSS_HOST}" ] || [ -z "${OSXCROSS_SDK}" ]; then
    echo "ERROR: failed to detect osxcross host/SDK (${OSXCROSS_HOST}, ${OSXCROSS_SDK})" >&2
    exit 1
  fi

  export OSXCROSS_HOST OSXCROSS_SDK OSXCROSS_TARGET_DIR="${OSXCROSS_ROOT}/target"
  export OSXCROSS_OSX_VERSION_MIN="${SDK_VERSION}"
  export MAC_OSX_ARCH MAC_OSX_VERSION="${SDK_VERSION}"
  export PATH="${OSXCROSS_BIN}:${PATH}"

  echo "==> [mac] resolving libgit2 for darwin-${ARCH} via Conan"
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
    -pr:b=default \
    -pr:h="/workspace/docker/conan-profile-macos-${ARCH}" \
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

  echo "==> [mac] cross-compiling git-helper.node (${OSXCROSS_HOST})"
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
else
  echo "==> [mac] using prebuilt darwin native addon from native/darwin-${ARCH}/"
  if [ ! -f resources/addons/git-helper.node ]; then
    echo "ERROR: resources/addons/git-helper.node not found" >&2
    echo "Place a macOS-compiled git-helper.node (Electron ${ELECTRON_VERSION}, darwin-${ARCH})" >&2
    echo "in native/darwin-${ARCH}/, or run with MAC_BUILD_ADDON=1 and an SDK in docker/sdk/." >&2
    exit 1
  fi
fi

if [ ! -f resources/addons/git-helper.node ]; then
  echo "ERROR: resources/addons/git-helper.node was not produced" >&2
  find addons -maxdepth 4 -name 'git-helper.node' -print >&2 || true
  exit 1
fi
echo "==> [mac] native addon ready:"
file resources/addons/git-helper.node

IFS=',' read -r -a TARGET_LIST <<< "${TARGETS}"
echo "==> [mac] packaging: electron-builder --mac ${TARGET_LIST[*]} --${ARCH} -> ${OUTPUT_DIR} (unsigned)"
CSC_IDENTITY_AUTO_DISCOVERY=false \
npx electron-builder --mac "${TARGET_LIST[@]}" --"${ARCH}" --publish never \
  --config.directories.output="${OUTPUT_DIR}"

echo "==> [mac] artifacts in ${OUTPUT_DIR}/"
ls -lh "${OUTPUT_DIR}/"
