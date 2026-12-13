#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Save the running GNOME Shell's JS and stock stylesheets, so a later release
# can be compared against it (compare.sh). Take one before upgrading.
#
#   .claude/skills/super-g-port/snapshot.sh [out-dir]
#
# Default out-dir: ~/.local/share/super-g/shell-snapshots/<gnome-shell version>
set -euo pipefail

ver=$(gnome-shell --version | awk '{print $3}')
out=${1:-${XDG_DATA_HOME:-$HOME/.local/share}/super-g/shell-snapshots/$ver}
lib=$(ls /usr/lib/gnome-shell/libshell-*.so 2>/dev/null | head -1)
theme=/usr/share/gnome-shell/gnome-shell-theme.gresource
[ -n "$lib" ] || { echo "no libshell-*.so in /usr/lib/gnome-shell" >&2; exit 1; }

mkdir -p "$out/js" "$out/css"
count=0
while read -r res; do
  dest="$out/js${res#/org/gnome/shell}"
  mkdir -p "$(dirname "$dest")"
  gresource extract "$lib" "$res" > "$dest"
  count=$((count + 1))
done < <(gresource list "$lib" | grep '\.js$')

for css in gnome-shell-light.css gnome-shell-dark.css; do
  gresource extract "$theme" "/org/gnome/shell/theme/$css" > "$out/css/$css" 2>/dev/null || true
done

{
  echo "gnome-shell $ver"
  echo "library $(basename "$lib")"
  echo "taken $(date -I)"
  [ -r /etc/os-release ] && . /etc/os-release && echo "os $PRETTY_NAME"
} > "$out/VERSION"

echo "$out ($count JS files)"
