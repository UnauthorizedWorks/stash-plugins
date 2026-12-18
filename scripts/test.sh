#!/bin/sh
# Run after scripts/build.py from the project root.
set -eu
for plugin in plugins/stash-completionist plugins/stash-tier-maker; do
    echo "Testing $plugin"
    python3 -m unittest discover -s "$plugin/tests"
    node --test "$plugin"/tests/*.test.mjs
done
node --test tests/browser.test.mjs
python3 tests/runtime_check.py
