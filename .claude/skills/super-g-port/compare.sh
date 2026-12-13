#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Compare two GNOME Shell snapshots (snapshot.sh) against the private names
# Super G depends on (the table in docs/UPGRADING.md). Prints only what needs
# a look: names that vanished or changed use count, and changed files that
# hold them.
#
#   .claude/skills/super-g-port/compare.sh <old-snapshot> <new-snapshot>
set -euo pipefail

old=${1:?usage: compare.sh <old-snapshot> <new-snapshot>}
new=${2:?usage: compare.sh <old-snapshot> <new-snapshot>}
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
doc="$repo/docs/UPGRADING.md"
MIN_LEN=5   # shorter tokens (open, show, bin) match everywhere and prove nothing

# Identifiers from the first column of the private-names table: private (_x),
# camelCase or PascalCase names, not plain words.
names=$(awk '/^## Private names/{on=1; next} /^## /{on=0} on && /^\|/' "$doc" \
  | cut -d'|' -f2 | grep -oE '`[^`]+`' | tr -d '`' | tr -cs 'A-Za-z0-9_' '\n' \
  | grep -E '^_|[a-z][A-Z]|^[A-Z][a-z]+[A-Z]' | awk -v m=$MIN_LEN 'length($0) >= m' | sort -u)

echo "old: $(head -1 "$old/VERSION")   new: $(head -1 "$new/VERSION")"
echo "watching $(echo "$names" | wc -l) names from docs/UPGRADING.md"
echo

uses() { { grep -rwo -- "$1" "$2" 2>/dev/null || true; } | wc -l; }

gone=0; moved=0
while read -r n; do
  a=$(uses "$n" "$old/js")
  b=$(uses "$n" "$new/js")
  if [ "$a" -gt 0 ] && [ "$b" -eq 0 ]; then
    echo "GONE     $n (was in: $(grep -rlw -- "$n" "$old/js" | sed "s|$old/js/||" | tr '\n' ' '))"; gone=$((gone + 1))
  elif [ "$a" -ne "$b" ]; then
    echo "CHANGED  $n  $a -> $b uses"; moved=$((moved + 1))
  elif [ "$a" -eq 0 ]; then
    echo "UNSEEN   $n (in neither snapshot: comes from Mutter/St/an extension, check by hand)"
  fi
done <<< "$names"

echo
echo "== changed shell files that hold a watched name"
pattern=$(echo "$names" | paste -sd'|')
diff -rq "$old/js" "$new/js" 2>/dev/null | while read -r line; do
  f=$(echo "$line" | sed -nE 's/^Files .* and (.*) differ$/\1/p')
  [ -n "$f" ] && grep -qwE -- "$pattern" "$f" && echo "  ${f#$new/js/}"
  echo "$line" | grep -q '^Only in' && echo "  $line"
done || true

echo
echo "== stock stylesheet"
for css in gnome-shell-light.css gnome-shell-dark.css; do
  if [ -f "$old/css/$css" ] && [ -f "$new/css/$css" ]; then
    echo "  $css: $(diff "$old/css/$css" "$new/css/$css" | grep -c '^[<>]') lines differ"
  fi
done

echo
echo "summary: $gone gone, $moved changed. Gone names break a module: fix those first."
[ "$gone" -eq 0 ]
