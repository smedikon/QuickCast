#!/usr/bin/env bash
set -euo pipefail

REPO="smedikon/QuickCast"
APP_NAME="QuickCast.app"
DEST_APP="/Applications/$APP_NAME"
API_URL="https://api.github.com/repos/$REPO/releases/latest"

log() {
  printf '[QuickCast] %s\n' "$1"
}

fail() {
  printf '[QuickCast] Error: %s\n' "$1" >&2
  exit 1
}

if [[ "$(uname -s)" != "Darwin" ]]; then
  fail "This install script is for macOS (Darwin required). For Windows, download QuickCast-Setup-*.exe from https://github.com/smedikon/QuickCast/releases/latest."
fi

MACOS_MAJOR="$(sw_vers -productVersion | awk -F. '{print $1}')"
if [[ -z "$MACOS_MAJOR" ]] || (( MACOS_MAJOR < 13 )); then
  fail "macOS 13 Ventura or later is required (detected $(sw_vers -productVersion))."
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/quickcast-install.XXXXXX")"
MOUNT_DIR="$TMP_DIR/mnt"
RELEASE_JSON="$TMP_DIR/release.json"

cleanup() {
  if [[ -d "$MOUNT_DIR" ]] && mount | grep -qF "$MOUNT_DIR"; then
    hdiutil detach "$MOUNT_DIR" -quiet >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

log "Fetching latest release metadata from GitHub..."
curl -fsSL --retry 3 --retry-delay 2 -H "Accept: application/vnd.github+json" "$API_URL" -o "$RELEASE_JSON"

META_OUT="$(/usr/bin/osascript -l JavaScript - "$RELEASE_JSON" <<'JXA'
function run(argv) {
  const fm = $.NSFileManager.defaultManager;
  const data = fm.contentsAtPath(argv[0]);
  const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
  const rel = JSON.parse(text);
  const assets = rel.assets || [];
  const dmg = assets.find(a => a.name && a.name.endsWith("-universal.dmg"));
  const sums = assets.find(a => a.name === "SHA256SUMS.txt");
  if (!dmg || !dmg.browser_download_url) {
    throw new Error("Could not find universal .dmg asset in latest GitHub release.");
  }
  const sha = dmg.digest ? String(dmg.digest).replace(/^sha256:/, "") : "";
  return [
    rel.tag_name || "",
    dmg.name || "",
    dmg.browser_download_url || "",
    sha,
    sums ? sums.browser_download_url : ""
  ].join("\n");
}
JXA
)"

TAG_NAME="$(printf '%s\n' "$META_OUT" | sed -n '1p')"
ASSET_NAME="$(printf '%s\n' "$META_OUT" | sed -n '2p')"
DMG_URL="$(printf '%s\n' "$META_OUT" | sed -n '3p')"
EXPECTED_SHA="$(printf '%s\n' "$META_OUT" | sed -n '4p')"
SUMS_URL="$(printf '%s\n' "$META_OUT" | sed -n '5p')"

if [[ -z "$EXPECTED_SHA" && -n "$SUMS_URL" ]]; then
  EXPECTED_SHA="$(curl -fsSL --retry 3 --retry-delay 2 "$SUMS_URL" | awk -v f="$ASSET_NAME" '$2 == f || $2 == ("*" f) {print $1; exit}')"
fi

if [[ "${QUICKCAST_DRY_RUN:-0}" == "1" ]]; then
  log "Dry run resolved tag=$TAG_NAME asset=$ASSET_NAME sha256=${EXPECTED_SHA:-none}"
  exit 0
fi

DMG_PATH="$TMP_DIR/$ASSET_NAME"
log "Downloading $ASSET_NAME ($TAG_NAME)..."
curl -fL --retry 3 --retry-delay 2 --progress-bar "$DMG_URL" -o "$DMG_PATH"

if [[ -n "$EXPECTED_SHA" ]]; then
  ACTUAL_SHA="$(shasum -a 256 "$DMG_PATH" | awk '{print $1}')"
  if [[ "$ACTUAL_SHA" != "$EXPECTED_SHA" ]]; then
    fail "SHA-256 checksum mismatch! Expected $EXPECTED_SHA, got $ACTUAL_SHA."
  fi
  log "SHA-256 verified ($ACTUAL_SHA)."
else
  log "Warning: No SHA-256 digest metadata found on release; continuing."
fi

if pgrep -x "QuickCast" >/dev/null 2>&1; then
  log "Stopping running QuickCast instance before updating..."
  pkill -TERM -x "QuickCast" >/dev/null 2>&1 || true
  for _ in $(seq 1 25); do
    pgrep -x "QuickCast" >/dev/null 2>&1 || break
    sleep 0.2
  done
fi

log "Mounting $ASSET_NAME..."
mkdir -p "$MOUNT_DIR"
hdiutil attach "$DMG_PATH" -nobrowse -readonly -mountpoint "$MOUNT_DIR" -quiet

if [[ ! -d "$MOUNT_DIR/$APP_NAME" ]]; then
  fail "$APP_NAME not found inside mounted disk image."
fi

log "Installing $APP_NAME to /Applications..."
BACKUP_APP="${DEST_APP}.backup.$$"
install_app() {
  local use_sudo="$1"
  local prefix=()
  if [[ "$use_sudo" == "1" ]]; then
    prefix=(sudo)
  fi
  if [[ -d "$DEST_APP" ]]; then
    "${prefix[@]}" mv "$DEST_APP" "$BACKUP_APP"
  fi
  if "${prefix[@]}" ditto "$MOUNT_DIR/$APP_NAME" "$DEST_APP"; then
    "${prefix[@]}" xattr -dr com.apple.quarantine "$DEST_APP" >/dev/null 2>&1 || true
    "${prefix[@]}" rm -rf "$BACKUP_APP" >/dev/null 2>&1 || true
  else
    if [[ -d "$BACKUP_APP" ]]; then
      "${prefix[@]}" rm -rf "$DEST_APP" >/dev/null 2>&1 || true
      "${prefix[@]}" mv "$BACKUP_APP" "$DEST_APP" >/dev/null 2>&1 || true
    fi
    fail "Failed to copy $APP_NAME into /Applications."
  fi
}

if [[ -w "/Applications" && ( ! -e "$DEST_APP" || -w "$DEST_APP" ) ]]; then
  install_app 0
else
  log "Administrator privileges required to write to /Applications..."
  install_app 1
fi

hdiutil detach "$MOUNT_DIR" -quiet >/dev/null 2>&1 || true
log "QuickCast $TAG_NAME installed at $DEST_APP."

if [[ "${QUICKCAST_SKIP_TCC_RESET:-0}" != "1" ]] && /usr/bin/codesign -dv "$DEST_APP" 2>&1 | grep -q "Signature=adhoc"; then
  log "Clearing stale macOS Screen Recording entry for ad-hoc build..."
  /usr/bin/tccutil reset ScreenCapture com.quickcast.mac >/dev/null 2>&1 || true
fi

if [[ "${QUICKCAST_NO_OPEN:-0}" != "1" ]]; then
  log "Launching QuickCast..."
  open -a "$DEST_APP"
fi
