#!/usr/bin/env bash
# Local CI for arta-aramnet-sim: runs on this Mac exactly what GitHub Actions runs on a push,
# for when the GitHub runner cannot reach the Kubit registry.
#
# Usage: bash .github/scripts/local-ci.sh <dev> [--dry-run]
# Asks for every credential (GitHub token, Docker Hub, Kubit, ...); nothing is saved.
# Runbook: arta.infra/skills/local-ci.md
#
# The settings below are copied from this repo's workflows. When a workflow changes
# (URL, overlay, branch, build variable), change the same value here in the same commit.
set -euo pipefail

SERVICE_NAME="arta-aramnet-sim"
DOCKER_USERNAME="zarrafe"   # image namespace on Docker Hub (workflow env)
GITHUB_REPO="mhmdvnd/arta.aramnet.sim"
INFRA_REPO="mhmdvnd/arta.infra"
NODE_VERSION="26.13.1"
ENVS="dev"

# Mirrors .github/workflows/build-aramnet-sim-dev.yml
profile_dev() {
  ENVIRONMENT="development"
  BRANCH="main"
  TAG_MODE="dev"
  KUBIT_REGISTRY="vanda-dev-docker-bucket.r1.kubit.dev"
  KUBIT_USER_FIXED=""
  KUBIT_USER_DEFAULT="vanda-dev-docker-bucket"
  INFRA_BRANCH="develop"
  OVERLAYS="apps/arta-aramnet-sim/overlays/dev"
  NEEDS_FIREBASE=false
  RUN_TESTS=false
  set_build_env() {
    :  # no build variables in this workflow
  }
  commit_message() { echo "deploy($ENVIRONMENT): $SERVICE_NAME:$VERSION"; }
}

# ─────────────────────────────────────────────────────────────────────────────
# Shared body — identical in every repo. Edit the settings above, not this part.
# Mirrors .github/workflows/build-*-{dev,prod}.yml step by step:
#   checkout pushed commit → version (dev-<sha8> | next v-tag) → [tests] →
#   [tag + push tag] → build-and-push.sh → mirror-to-kubit.sh → arta.infra overlay bump
# ─────────────────────────────────────────────────────────────────────────────

usage() {
  echo "Usage: bash .github/scripts/local-ci.sh <$(echo $ENVS | tr ' ' '|')> [--dry-run]"
  echo "  --dry-run  run every step, but push nothing (no tag, no image, no arta.infra commit)"
}

red()   { printf '\033[0;31m%s\033[0m\n' "$*"; }
green() { printf '\033[0;32m%s\033[0m\n' "$*"; }
blue()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
step()  { echo; blue "══ $* ══"; }
die()   { red "Error: $*" >&2; exit 1; }

# The mirror script comes from this folder (the copy you run), not from the commit being
# built: older commits on main may not have it yet.
SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
MIRROR_SCRIPT="$SCRIPT_DIR/mirror-to-kubit.sh"
[ -f "$MIRROR_SCRIPT" ] || { echo "Error: $MIRROR_SCRIPT is missing." >&2; exit 1; }

TARGET_ENV=""
DRY_RUN=false
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    -h|--help) usage; exit 0 ;;
    *) TARGET_ENV="$arg" ;;
  esac
done

if [ -z "$TARGET_ENV" ]; then
  echo "Which workflow do you want to run for $SERVICE_NAME?"
  i=1
  for e in $ENVS; do echo "  $i) $e"; i=$((i + 1)); done
  while [ -z "$TARGET_ENV" ]; do
    printf 'Choose (or exit): '
    IFS= read -r choice || exit 130
    case "$choice" in exit|EXIT|quit|q) exit 130 ;; esac
    i=1
    for e in $ENVS; do { [ "$choice" = "$i" ] || [ "$choice" = "$e" ]; } && TARGET_ENV="$e"; i=$((i + 1)); done
    [ -n "$TARGET_ENV" ] || echo "Not in the list."
  done
fi
case " $ENVS " in
  *" $TARGET_ENV "*) ;;
  *) usage; die "this repo has no '$TARGET_ENV' workflow (only: $ENVS)." ;;
esac
"profile_$TARGET_ENV"

# ── 1. Tools ────────────────────────────────────────────────────────────────
step "1. Checking tools"
for tool in git docker kustomize perl jq; do
  command -v "$tool" >/dev/null 2>&1 || die "'$tool' is not installed.$( [ "$tool" = kustomize ] && echo ' Install: brew install kustomize')"
done
docker info >/dev/null 2>&1 || die "Docker is not running."
docker buildx version >/dev/null 2>&1 || die "docker buildx is missing."
DOCKER_HOST_NOW=$(docker context inspect --format '{{.Endpoints.docker.Host}}' 2>/dev/null || true)
green "OK: git, docker (+buildx), kustomize"
$DRY_RUN && green "DRY RUN: nothing will be pushed."

# ── Temp workspace, cleaned up on any exit ──────────────────────────────────
WORK=$(mktemp -d "${TMPDIR:-/tmp}/local-ci-$SERVICE_NAME.XXXXXX")
cleanup() {
  status=$?
  rm -rf "$WORK"
  unset GH_TOKEN DOCKERHUB_TOKEN KUBIT_REGISTRY_PASSWORD VITE_FIREBASE_CONFIG_JSON
  [ "$status" -eq 0 ] || red "Stopped (exit $status). Temp files and credentials removed."
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# Separate docker config: logins never touch ~/.docker/config.json.
export DOCKER_CONFIG="$WORK/docker"
mkdir -p "$DOCKER_CONFIG"
[ -d "$HOME/.docker/cli-plugins" ] && ln -s "$HOME/.docker/cli-plugins" "$DOCKER_CONFIG/cli-plugins"
[ -n "$DOCKER_HOST_NOW" ] && export DOCKER_HOST="$DOCKER_HOST_NOW"

# macOS has no `timeout`; mirror-to-kubit.sh needs it.
mkdir -p "$WORK/bin"
if ! command -v timeout >/dev/null 2>&1; then
  cat > "$WORK/bin/timeout" <<'EOF'
#!/usr/bin/env bash
secs="$1"; shift
exec perl -e 'alarm shift; exec @ARGV or die "exec: $!"' "$secs" "$@"
EOF
  chmod +x "$WORK/bin/timeout"
fi
# Dry run: a docker wrapper that skips `push` and `buildx imagetools create`.
if $DRY_RUN; then
  REAL_DOCKER=$(command -v docker)
  cat > "$WORK/bin/docker" <<EOF
#!/usr/bin/env bash
if [ "\$1" = push ]; then echo "[dry-run] skip: docker \$*"; exit 0; fi
if [ "\$1" = buildx ] && [ "\$2" = imagetools ] && [ "\$3" = create ]; then echo "[dry-run] skip: docker \$*"; exit 0; fi
exec "$REAL_DOCKER" "\$@"
EOF
  chmod +x "$WORK/bin/docker"
fi
export PATH="$WORK/bin:$PATH"

# GitHub token through GIT_ASKPASS: never in a URL, a remote or the process list.
cat > "$WORK/askpass" <<'EOF'
#!/usr/bin/env bash
case "$1" in
  Username*) echo "x-access-token" ;;
  *) echo "$GH_TOKEN" ;;
esac
EOF
chmod +x "$WORK/askpass"
export GIT_ASKPASS="$WORK/askpass" GIT_TERMINAL_PROMPT=0
# Ignore saved logins (macOS Keychain `osxkeychain` etc.): only the token typed here is used.
n="${GIT_CONFIG_COUNT:-0}"
export "GIT_CONFIG_KEY_$n=credential.helper" "GIT_CONFIG_VALUE_$n="
export GIT_CONFIG_COUNT=$((n + 1))

# ── Prompts: a wrong answer is asked again; `exit` (or Ctrl+C) stops everything ──
ANSWER=""
abort_if_exit() {
  case "$ANSWER" in exit|EXIT|quit|q) red "Stopped by you. Nothing after this point was done."; exit 130 ;; esac
}
ask_line() { # prompt [default]
  printf '%s%s: ' "$1" "$( [ -n "${2:-}" ] && echo " [$2]")"
  IFS= read -r ANSWER || exit 130
  abort_if_exit
  [ -z "$ANSWER" ] && ANSWER="${2:-}"
  return 0
}
ask_secret() { # prompt — hidden, not empty
  ANSWER=""
  while [ -z "$ANSWER" ]; do
    printf '%s (hidden, or type exit): ' "$1"
    IFS= read -rs ANSWER || exit 130
    echo
    abort_if_exit
    if [ -z "$ANSWER" ]; then red "  Empty. Paste it again (Cmd+V, then Enter)."; fi
  done
  return 0
}
retry_note() { red "  $1"; echo "  Try again, or type exit to stop."; }
ask_retry() { # what-failed — Enter retries, exit stops
  red "$1"
  ask_line "Press Enter to try again, or type exit to stop"
}

# ── 2. Credentials, each checked right away ─────────────────────────────────
step "2. Credentials (input is hidden and is not saved; type exit at any prompt to stop)"

# GitHub: the token must read both repos (clone) — checked with git itself.
while true; do
  ask_secret "GitHub token (access to $GITHUB_REPO and $INFRA_REPO, like K8S_REPO_TOKEN)"
  export GH_TOKEN="$ANSWER"
  bad=""
  for repo in "$GITHUB_REPO" "$INFRA_REPO"; do
    if ! git ls-remote --heads "https://github.com/$repo.git" >/dev/null 2>"$WORK/git.err"; then
      bad="$repo"; break
    fi
  done
  if [ -z "$bad" ]; then green "  GitHub token OK (reads $GITHUB_REPO and $INFRA_REPO)."; break; fi
  if grep -qiE "could not resolve|timed out|connection|ssl" "$WORK/git.err"; then
    retry_note "Cannot reach github.com ($(head -1 "$WORK/git.err")). Check the network."
  else
    retry_note "This token cannot read $bad (wrong token, expired, or no access to that repo)."
  fi
done

# Docker Hub: checked with a real login.
DOCKERHUB_LOGIN="$DOCKER_USERNAME"
while true; do
  ask_line "Docker Hub username" "$DOCKERHUB_LOGIN"; DOCKERHUB_LOGIN="$ANSWER"
  ask_secret "Docker Hub token for $DOCKERHUB_LOGIN"; DOCKERHUB_TOKEN="$ANSWER"
  if printf '%s' "$DOCKERHUB_TOKEN" | docker login --username "$DOCKERHUB_LOGIN" --password-stdin >/dev/null 2>"$WORK/hub.err"; then
    green "  Docker Hub login OK ($DOCKERHUB_LOGIN)."; break
  fi
  retry_note "Docker Hub login failed: $(tail -1 "$WORK/hub.err")"
done

# Kubit: checked with a real login (the copy step logs in again by itself).
if [ -n "$KUBIT_USER_FIXED" ]; then
  KUBIT_REGISTRY_USERNAME="$KUBIT_USER_FIXED"
  echo "Kubit username: $KUBIT_REGISTRY_USERNAME (fixed for $ENVIRONMENT)"
else
  KUBIT_REGISTRY_USERNAME="$KUBIT_USER_DEFAULT"
fi
while true; do
  if [ -z "$KUBIT_USER_FIXED" ]; then
    ask_line "Kubit username for $KUBIT_REGISTRY" "$KUBIT_REGISTRY_USERNAME"; KUBIT_REGISTRY_USERNAME="$ANSWER"
  fi
  ask_secret "Kubit password for $KUBIT_REGISTRY_USERNAME"; KUBIT_REGISTRY_PASSWORD="$ANSWER"
  if printf '%s' "$KUBIT_REGISTRY_PASSWORD" | timeout 60 docker login "$KUBIT_REGISTRY" -u "$KUBIT_REGISTRY_USERNAME" --password-stdin >/dev/null 2>"$WORK/kubit.err"; then
    green "  Kubit login OK ($KUBIT_REGISTRY_USERNAME@$KUBIT_REGISTRY)."; break
  fi
  if grep -qiE "unauthorized|denied|incorrect|401" "$WORK/kubit.err"; then
    retry_note "Kubit rejected this username or password."
  else
    retry_note "Kubit did not answer ($(tail -1 "$WORK/kubit.err" | cut -c1-120)). Network problem, not the password."
  fi
done
export KUBIT_REGISTRY_USERNAME KUBIT_REGISTRY_PASSWORD

# Firebase web config (dashboard only): must be valid JSON, or empty on purpose.
if [ "$NEEDS_FIREBASE" = true ]; then
  while true; do
    ask_line "Firebase web config ($ENVIRONMENT): path to the JSON file, Enter to paste it, or none"
    if [ "$ANSWER" = none ]; then
      VITE_FIREBASE_CONFIG_JSON=""
      red "  No Firebase config: push notifications will be off in this image (same as an unset secret)."
      break
    elif [ -n "$ANSWER" ]; then
      fb_path="${ANSWER/#\~/$HOME}"
      if [ ! -f "$fb_path" ]; then retry_note "File not found: $fb_path"; continue; fi
      VITE_FIREBASE_CONFIG_JSON=$(cat "$fb_path")
    else
      ask_secret "Paste the JSON on one line"; VITE_FIREBASE_CONFIG_JSON="$ANSWER"
    fi
    if printf '%s' "$VITE_FIREBASE_CONFIG_JSON" | jq -e 'type == "object" and has("apiKey")' >/dev/null 2>&1; then
      green "  Firebase config OK."; break
    fi
    retry_note "That is not a Firebase web config (expected a JSON object with apiKey)."
  done
  export VITE_FIREBASE_CONFIG_JSON
fi

# ── 3. Checkout the pushed commit ───────────────────────────────────────────
step "3. Checkout origin/$BRANCH of $GITHUB_REPO"
until git clone --quiet --branch "$BRANCH" "https://github.com/$GITHUB_REPO.git" "$WORK/src"; do
  rm -rf "$WORK/src"
  ask_retry "Clone of $GITHUB_REPO failed (network)."
done
cd "$WORK/src"
git config user.email "github-actions[bot]@users.noreply.github.com"
git config user.name "github-actions[bot]"
git fetch --quiet --tags origin
SHA=$(git rev-parse HEAD)
echo "Commit: $(git log -1 --format='%h %s (%an, %cr)')"

# ── 4. Version ──────────────────────────────────────────────────────────────
step "4. Version"
MODE=full
if [ "$TAG_MODE" = dev ]; then
  VERSION="dev-$(echo "$SHA" | cut -c1-8)"
else
  LATEST_TAG=$(git tag -l 'v*' --sort=-v:refname | head -n1)
  [ -z "$LATEST_TAG" ] && LATEST_TAG="v0.0.0"
  MAJOR=$(echo "$LATEST_TAG" | sed 's/^v//' | cut -d. -f1)
  MINOR=$(echo "$LATEST_TAG" | sed 's/^v//' | cut -d. -f2)
  PATCH=$(echo "$LATEST_TAG" | sed 's/^v//' | cut -d. -f3)
  COMMIT_MSG=$(git log -1 --pretty=%B)
  if echo "$COMMIT_MSG" | grep -qiE "^BREAKING[ :(]|BREAKING CHANGE"; then
    MAJOR=$((MAJOR + 1)); MINOR=0; PATCH=0
  elif echo "$COMMIT_MSG" | grep -qiE "^feat[ :(]"; then
    MINOR=$((MINOR + 1)); PATCH=0
  else
    PATCH=$((PATCH + 1))
  fi
  NEXT_VERSION="v${MAJOR}.${MINOR}.${PATCH}"
  echo "Latest tag: $LATEST_TAG (on $(git rev-list -n1 "$LATEST_TAG" 2>/dev/null | cut -c1-8 || echo '-'))"
  echo "  1) Full run: new tag $NEXT_VERSION, build, copy, release (like GitHub)"
  echo "  2) Resume: use an existing tag whose image is already on Docker Hub"
  echo "     (GitHub made the tag, then failed at the Kubit step): copy + release only"
  while true; do
    ask_line "Choose 1 or 2" "1"
    case "$ANSWER" in 1|2) break ;; *) retry_note "Type 1 or 2." ;; esac
  done
  if [ "$ANSWER" = 2 ]; then
    MODE=resume
    echo "  Recent tags: $(git tag -l 'v*' --sort=-v:refname | head -5 | tr '\n' ' ')"
    while true; do
      ask_line "Tag to resume" "$LATEST_TAG"; VERSION="$ANSWER"
      if ! git rev-parse -q --verify "refs/tags/$VERSION" >/dev/null; then
        retry_note "Tag $VERSION does not exist in $GITHUB_REPO."; continue
      fi
      if ! docker buildx imagetools inspect "$DOCKER_USERNAME/$SERVICE_NAME:$VERSION" >/dev/null 2>&1; then
        red "  $DOCKER_USERNAME/$SERVICE_NAME:$VERSION is not on Docker Hub (the build or push of that run failed)."
        ask_line "  Build tag $VERSION now (its own commit, no new tag)? (y = build, n = pick another tag)" "y"
        case "$ANSWER" in
          y|Y) MODE=build-tag; break ;;
          *) continue ;;
        esac
      fi
      break
    done
  else
    VERSION="$NEXT_VERSION"
  fi
fi
HUB_IMAGE="$DOCKER_USERNAME/$SERVICE_NAME:$VERSION"
KUBIT_IMAGE="$KUBIT_REGISTRY/$SERVICE_NAME:$VERSION"

if [ "$TAG_MODE" = dev ] && docker buildx imagetools inspect "$HUB_IMAGE" >/dev/null 2>&1; then
  echo "$HUB_IMAGE is already on Docker Hub (an earlier run built it)."
  ask_line "Skip the build and only copy + release? (y/n)" "y"
  [ "$ANSWER" = n ] || [ "$ANSWER" = N ] || MODE=resume
fi
if [ "$MODE" = build-tag ]; then
  git checkout --quiet "refs/tags/$VERSION"
  SHA=$(git rev-parse HEAD)
  echo "Checked out $VERSION: $(git log -1 --format='%h %s')"
fi

# ── 5. Confirm ──────────────────────────────────────────────────────────────
step "5. Summary"
echo "Service:      $SERVICE_NAME ($ENVIRONMENT)"
echo "Commit:       ${SHA:0:8} $( [ "$MODE" = build-tag ] && echo "(tag $VERSION)" || echo "on $BRANCH")"
echo "Mode:         $MODE$( $DRY_RUN && echo ' (DRY RUN)')"
echo "Version:      $VERSION$( [ "$TAG_MODE" = prod ] && [ "$MODE" = full ] && echo ' (new tag, pushed to '"$GITHUB_REPO"')')"
echo "Docker Hub:   $HUB_IMAGE$( [ "$MODE" = resume ] && echo ' (exists, not rebuilt)'; [ "$MODE" = build-tag ] && echo ' (built from the existing tag)')"
echo "Kubit:        $KUBIT_IMAGE"
echo "arta.infra:   $INFRA_BRANCH → $(echo $OVERLAYS)"
echo
red "If GitHub Actions is running for this same push, stop it first, or you will release twice."
ask_line "Type yes to continue"
[ "$ANSWER" = yes ] || die "cancelled, nothing was changed."

# ── 6. Tests (only where the workflow has a test job) ───────────────────────
if [ "$RUN_TESTS" = true ] && [ "$MODE" = full ]; then
  step "6. Tests (lint, type-check, unit) — like the workflow's test job"
  docker run --rm --platform linux/amd64 -v "$WORK/src:/app" -w /app "node:$NODE_VERSION" \
    sh -c 'npm ci && npx eslint "src/**/*.ts" && npx tsc --noEmit -p tsconfig.json && npx jest' \
    || die "tests failed; nothing was built or pushed."
fi

# ── 7. Release tag (prod full run) ──────────────────────────────────────────
if [ "$TAG_MODE" = prod ] && [ "$MODE" = full ]; then
  step "7. Tag $VERSION"
  git tag -a "$VERSION" -m "Release $VERSION"
  if $DRY_RUN; then echo "[dry-run] skip: git push origin $VERSION"; else
    until git push --quiet origin "$VERSION"; do ask_retry "Pushing tag $VERSION failed."; done
  fi
fi

# ── 8. Build and push to Docker Hub ─────────────────────────────────────────
if [ "$MODE" = full ] || [ "$MODE" = build-tag ]; then
  step "8. Build and push $HUB_IMAGE (linux/amd64)"
  export ENVIRONMENT DOCKER_USERNAME
  set_build_env
  chmod +x build-and-push.sh
  until ./build-and-push.sh "$VERSION"; do
    if docker image inspect "$HUB_IMAGE" >/dev/null 2>&1; then
      # The image was built; only the upload broke (network). Push again — layers already
      # uploaded are skipped.
      while true; do
        ask_retry "Upload to Docker Hub failed (see the error above). The image is built; a retry only uploads."
        if docker push "$HUB_IMAGE" && { [ "$(docker image inspect -f '{{.Id}}' "$DOCKER_USERNAME/$SERVICE_NAME:latest" 2>/dev/null)" != "$(docker image inspect -f '{{.Id}}' "$HUB_IMAGE")" ] || docker push "$DOCKER_USERNAME/$SERVICE_NAME:latest"; }; then
          break 2
        fi
      done
    fi
    ask_retry "Build failed (see the error above). A retry runs build-and-push.sh again."
  done
fi

# ── 9. Copy to Kubit (3 tries: 10 min, 20 min) ──────────────────────────────
step "9. Copy to Kubit: $KUBIT_IMAGE"
until bash "$MIRROR_SCRIPT" "$KUBIT_REGISTRY" "$HUB_IMAGE" "$KUBIT_IMAGE"; do
  ask_retry "Copy to Kubit failed after its 3 tries. Retry starts 3 new tries."
done

# ── 10. Update arta.infra ───────────────────────────────────────────────────
step "10. arta.infra ($INFRA_BRANCH): set image"
until git clone --quiet --branch "$INFRA_BRANCH" "https://github.com/$INFRA_REPO.git" "$WORK/infra"; do
  rm -rf "$WORK/infra"
  ask_retry "Clone of $INFRA_REPO failed (network or token)."
done
cd "$WORK/infra"
git config user.email "github-actions[bot]@users.noreply.github.com"
git config user.name "github-actions[bot]"
for overlay in $OVERLAYS; do
  (cd "$overlay" && kustomize edit set image "$DOCKER_USERNAME/$SERVICE_NAME=$KUBIT_IMAGE")
done
git add -A
if git diff --staged --quiet; then
  echo "Overlay already points at $KUBIT_IMAGE; nothing to commit."
else
  git diff --staged --stat
  git commit --quiet -m "$(commit_message)"
  if $DRY_RUN; then
    echo "[dry-run] skip: git push ($(git log -1 --format=%s))"
  else
    until git pull --quiet --rebase && git push --quiet; do
      ask_retry "Push to $INFRA_REPO failed. The image is already on Kubit; only this commit is missing."
    done
  fi
fi

step "Done"
green "$SERVICE_NAME $VERSION ($ENVIRONMENT): $( $DRY_RUN && echo 'dry run finished, nothing pushed' || echo 'released; Argo CD picks up the change from arta.infra')"
