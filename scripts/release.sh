#!/bin/bash
# Codictate release script
#
# Without --local: bumps version, commits, tags, pushes. CI builds both platforms.
# With --local:    same, plus creates the draft release, builds macOS locally,
#                  and uploads macOS artifacts. CI detects them and only builds Windows.
#
# Usage:
#   bun run release:canary                    → tag + push, CI does everything
#   bun run release:canary --local            → tag + push + build Mac + upload, CI does Windows
#   bun run release:canary -m "my note"      → same, with custom release notes
#   bun run release:stable [--local] [-m "…"]
#   bun run release        [--local] [-m "…"]

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
CONFIG_FILE="${PROJECT_DIR}/electrobun.config.ts"
VERSION_FILE="${PROJECT_DIR}/version.json"
ARTIFACT_DIR="${PROJECT_DIR}/artifacts"

# ── Validate ──────────────────────────────────────────────────────────────────

if [ ! -f "$VERSION_FILE" ]; then
  echo "Error: version.json not found at ${VERSION_FILE}"
  exit 1
fi

# ── Args ──────────────────────────────────────────────────────────────────────

CHANNEL=""
LOCAL=false
MESSAGE=""

while [ $# -gt 0 ]; do
  case "$1" in
    stable|canary|both)
      [ -n "$CHANNEL" ] && { echo "Error: channel specified more than once"; exit 1; }
      CHANNEL="$1"
      shift
      ;;
    --local|-l)
      LOCAL=true
      shift
      ;;
    -m|--message)
      shift
      [ -z "$1" ] && { echo "Error: -m requires a value"; exit 1; }
      MESSAGE="$1"
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [stable|canary|both] [--local] [-m \"message\"]"
      exit 0
      ;;
    *)
      echo "Error: unknown argument: $1"
      exit 1
      ;;
  esac
done

[ -z "$CHANNEL" ] && CHANNEL="both"

if $LOCAL && ! command -v gh &> /dev/null; then
  echo "Error: gh CLI required for --local. Install with: brew install gh"
  exit 1
fi

# ── Helpers ───────────────────────────────────────────────────────────────────

resolve_repo() {
  local url
  url="$(git -C "${PROJECT_DIR}" remote get-url origin 2>/dev/null || true)"
  url="${url#git@github.com:}"
  url="${url#https://github.com/}"
  url="${url%.git}"
  echo "${url}"
}

read_version_field() {
  python3 -c "import json; print(json.load(open('${VERSION_FILE}'))['$1'])"
}

save_version() {
  local base="$1" canary="$2"
  python3 -c "
import json
with open('${VERSION_FILE}', 'w') as f:
    json.dump({'baseVersion': '${base}', 'canaryBuild': ${canary}}, f, indent=2)
    f.write('\n')
"
}

patch_config_version() {
  python3 -c "
import re
content = open('${CONFIG_FILE}').read()
content = re.sub(r'(version: \")[^\"]*\"', r'\g<1>$1\"', content, count=1)
open('${CONFIG_FILE}', 'w').write(content)
"
}

bump_patch() {
  local major minor patch
  IFS='.' read -r major minor patch <<< "$1"
  echo "${major}.${minor}.$((patch + 1))"
}

push_tag() {
  local tag="$1"
  git -C "${PROJECT_DIR}" push --force origin "refs/tags/${tag}"
  echo "Pushed tag: ${tag}"
}

create_draft_release() {
  local tag="$1" ch="$2" full_version="$3" repo="$4"
  local notes="${MESSAGE:-Codictate ${full_version}}"
  local prerelease_flag=""
  [ "$ch" = "canary" ] && prerelease_flag="--prerelease"

  if gh release view "${tag}" --repo "${repo}" > /dev/null 2>&1; then
    echo "Draft release already exists: ${tag}"
    return
  fi

  if $LOCAL; then
    # Tag hasn't been pushed yet — use --target <sha> so GitHub creates a
    # lightweight tag placeholder. We force-push our annotated tag after upload.
    local target_sha
    target_sha=$(git -C "${PROJECT_DIR}" rev-parse HEAD)
    gh release create "${tag}" \
      --repo "${repo}" \
      --title "${tag}" \
      --notes "${notes}" \
      --draft \
      --target "${target_sha}" \
      ${prerelease_flag}
  else
    gh release create "${tag}" \
      --repo "${repo}" \
      --title "${tag}" \
      --notes "${notes}" \
      --draft \
      --verify-tag \
      ${prerelease_flag}
  fi
  echo "Created draft release: ${tag}"
}

upload_local_artifacts() {
  local tag="$1" ch="$2" repo="$3"
  local files=()
  for f in "${ARTIFACT_DIR}/${ch}-"*; do
    [ -f "$f" ] && files+=("$f")
  done
  if [ ${#files[@]} -eq 0 ]; then
    echo "Error: no artifacts found in ${ARTIFACT_DIR}/${ch}-*"
    exit 1
  fi
  # A ~550 MB upload to uploads.github.com stalls now and then and comes back
  # as HTTP 408 "Upload body timed out due to inactivity". --clobber makes a
  # retry safe: files already up are replaced, not duplicated.
  local attempt
  for attempt in 1 2 3 4 5; do
    if gh release upload "${tag}" "${files[@]}" --clobber --repo "${repo}"; then
      echo "Uploaded ${#files[@]} macOS artifact(s) to ${tag}."
      return
    fi
    echo "Upload attempt ${attempt} failed, retrying..."
  done
  echo "Error: upload to ${tag} failed 5 times. Artifacts are still in ${ARTIFACT_DIR}."
  exit 1
}

# ── Per-channel tag (+ optional local build) ──────────────────────────────────

tag_channel() {
  local CH="$1"
  local OVERRIDE_VERSION="${2:-}"
  local BASE_VERSION CANARY_BUILD FULL_VERSION TAG

  cd "$PROJECT_DIR"
  BASE_VERSION=$(read_version_field baseVersion)
  CANARY_BUILD=$(read_version_field canaryBuild)

  if [ -n "$OVERRIDE_VERSION" ]; then
    FULL_VERSION="$OVERRIDE_VERSION"
    if [ "$CH" = "canary" ]; then
      TAG="v${FULL_VERSION}-canary.1"
      save_version "$FULL_VERSION" "1"
    else
      TAG="v${FULL_VERSION}"
    fi
  elif [ "$CH" = "stable" ]; then
    FULL_VERSION="$BASE_VERSION"
    TAG="v${BASE_VERSION}"
  else
    CANARY_BUILD=$((CANARY_BUILD + 1))
    FULL_VERSION="${BASE_VERSION}-canary.${CANARY_BUILD}"
    TAG="v${FULL_VERSION}"
    save_version "$BASE_VERSION" "$CANARY_BUILD"
  fi

  echo ""
  echo "── ${CH} → ${FULL_VERSION} ──────────────────────────────"

  patch_config_version "$FULL_VERSION"

  git add electrobun.config.ts version.json
  if ! git diff --cached --quiet; then
    git commit -m "release: ${TAG}"
  else
    echo "Nothing to commit (version files already at ${FULL_VERSION})"
  fi
  git tag -d "${TAG}" 2>/dev/null || true
  git tag -a "${TAG}" -m "${MESSAGE:-release: ${TAG}}"
  git push origin HEAD

  if $LOCAL; then
    local REPO
    REPO=$(resolve_repo)
    # Create the draft release before building (tag pushed after upload).
    create_draft_release "${TAG}" "${CH}" "${FULL_VERSION}" "${REPO}"
    echo "Building macOS locally..."
    bun run "build:${CH}"
    upload_local_artifacts "${TAG}" "${CH}" "${REPO}"
    # Push the annotated tag last — CI starts only after Mac artifacts are present.
    # GitHub already created a lightweight placeholder tag via --target; force-push
    # replaces it with our annotated one.
    git -C "${PROJECT_DIR}" push --force origin "refs/tags/${TAG}"
    echo "Pushed tag: ${TAG}"
    echo ""
    echo "macOS done. GitHub Actions will build Windows and publish ${TAG} automatically."
  else
    push_tag "${TAG}"
    echo "${TAG} pushed — GitHub Actions will build both platforms and publish."
  fi
}

# ── Main ──────────────────────────────────────────────────────────────────────

cd "$PROJECT_DIR"

if [ "$CHANNEL" = "both" ]; then
  SHARED_VERSION=$(read_version_field baseVersion)
  echo "Tagging v${SHARED_VERSION} for both stable and canary..."
  tag_channel "stable" "$SHARED_VERSION"
  tag_channel "canary" "$SHARED_VERSION"
  NEXT_BASE=$(bump_patch "$SHARED_VERSION")
  save_version "$NEXT_BASE" "0"
  git add version.json
  git commit -m "chore: bump version to v${NEXT_BASE}"
  git push origin HEAD
  echo ""
  echo "Both channels tagged ✓ — next canaries will target v${NEXT_BASE}"

elif [ "$CHANNEL" = "stable" ]; then
  BASE_VERSION=$(read_version_field baseVersion)
  tag_channel "stable"
  NEXT_BASE=$(bump_patch "$BASE_VERSION")
  save_version "$NEXT_BASE" "0"
  git add version.json
  git commit -m "chore: bump version to v${NEXT_BASE}"
  git push origin HEAD
  echo "Next canaries will target v${NEXT_BASE}"

else
  tag_channel "canary"
fi
