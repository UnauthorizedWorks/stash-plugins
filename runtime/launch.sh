#!/bin/sh
# Stash supplies the installation directory as a single argument.
set -eu
case "$(uname -sm)" in
    "Linux x86_64")  target=linux-x86_64 ;;
    "Linux aarch64"|"Linux arm64") target=linux-arm64 ;;
    "Darwin x86_64") target=darwin-x86_64 ;;
    "Darwin arm64")  target=darwin-arm64 ;;
    *) echo 'This plugin requires Linux or macOS on x86-64 or ARM64.' >&2; exit 1 ;;
esac
exec "$1/backend/relay-$target" "$1"
