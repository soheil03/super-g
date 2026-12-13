---
name: super-g-port
description: Port Super G to a new GNOME Shell or Ubuntu release, or check whether an upcoming one breaks it. Snapshots GNOME's shell code and lists which private names Super G depends on vanished or changed, instead of checking the table by hand. Use when the user mentions a new GNOME or Ubuntu version, an upgrade, a beta, or modules breaking after a system update.
---

# Porting Super G to a new GNOME or Ubuntu

`docs/UPGRADING.md` is the runbook: follow its Steps in order. This skill automates step 3 (the private-names check) and keeps the tested-versions table honest.

## 1. Baseline (before the upgrade)
A snapshot of the current shell must exist before the system changes. One for GNOME 51.0 is in `~/.local/share/super-g/shell-snapshots/51.0`. If the running version has none:
```bash
.claude/skills/super-g-port/snapshot.sh
```

## 2. Snapshot the new release
On the VM or spare install running the new release (step 1 of the runbook: never the real machine first):
```bash
.claude/skills/super-g-port/snapshot.sh
```
Copy that folder next to the baseline if it was taken on another machine.

## 3. Compare
```bash
.claude/skills/super-g-port/compare.sh ~/.local/share/super-g/shell-snapshots/51.0 ~/.local/share/super-g/shell-snapshots/<new>
```
- **GONE**: a name a module patches no longer exists, so that module will throw and switch itself off. Fix these first, in the file the private-names table names.
- **CHANGED**: the name is still there but used differently. Read that file's diff (`diff -u old/js/ui/x.js new/js/ui/x.js`) before trusting the module.
- **UNSEEN**: the name lives outside GNOME's JS (Mutter, St, a vendored engine), so check it by hand.
- **Stock stylesheet** lines differ: do step 6 (compare states against `shellCss` in `lib/themeGen.js`).

Read only the diffs of files the report lists. The shell has 160+ files, so don't read them all.

## 4. Finish
- Engines: step 4 (`tools/vendor.sh` per engine; a fixup that no longer applies means upstream changed).
- Run every test in the runbook in light and dark, then install on the real machine and log out (a running shell never reloads extension code). Check `broken-modules`.
- Add a row to the tested-versions table, add any new private name you now depend on to the private-names table (so `compare.sh` watches it next time), and follow `docs/RELEASE.md`.
