# Release checklist (GitHub)

- Every job ends with a version bump (`metadata.json`), a `CHANGELOG.md` entry and a commit, without asking. Tested versions live in `docs/UPGRADING.md` and the README.
- Porting to a new GNOME or Ubuntu: follow `docs/UPGRADING.md`, and add any new private shell name you depend on to its table.
- Public at github.com/soheil03/super-g. README shots in `docs/screenshots/` come from a sandbox without CLONE, so they hold no personal data: keep it that way.
- Before an extensions.gnome.org submission: a neutral uuid, and review its rules on bundled code.
