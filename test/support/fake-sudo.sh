#!/bin/sh
# Stands in for sudo: -n fails when a password is needed, -S reads it from stdin.
if [ "$1" = -n ]; then
  shift
  if [ -n "$FAKE_SUDO_PASSWORD" ]; then
    echo 'sudo: a password is required' >&2
    exit 1
  fi
else
  shift 3 # -S -p ''
  if [ -n "$FAKE_SUDO_PASSWORD" ]; then
    IFS= read -r password || exit 1
    if [ "$password" != "$FAKE_SUDO_PASSWORD" ]; then
      echo 'Sorry, try again.' >&2
      IFS= read -r password
      echo 'sudo: 1 incorrect password attempt' >&2
      exit 1
    fi
  fi
fi
exec "$@"
