#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p .local/docker
if [ ! -f .local/docker/config.json ]; then
  printf '%s\n' '{"auths":{},"cliPluginsExtraDirs":["/Applications/Docker.app/Contents/Resources/cli-plugins"]}' > .local/docker/config.json
fi
export DOCKER_CONFIG="$PWD/.local/docker"
export DOCKER_HOST="unix://$HOME/.docker/run/docker.sock"
exec docker compose -p tuturu-local "$@"
