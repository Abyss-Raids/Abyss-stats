# PlusOne Master 0.4.6-alpha — Archive Upload Guide

The Abyss Guild Armory now accepts the **cumulative companion archive** alongside existing raid JSON exports.

## Regular upload

1. Finish the raid or dungeon session in **PlusOne Master 0.4.6-alpha**.
2. Type `/reload` in WoW or log out so the client writes SavedVariables to disk.
3. Find `WTF/Account/<AccountName>/SavedVariables/PlusOneArchive.lua`.
4. In the website repository, open `raid-exports/`. Upload the file **as `raid-exports/PlusOneArchive.lua`**, replacing the previous cumulative file of the same name.
5. Commit to `main`. The existing GitHub Actions workflow verifies the full archive and publishes the updated site.

Do **not** upload the addon's source file named `Archive.lua`, a `.bak` backup, or `PlusOneMaster.lua`. Do not manually edit archive chunks.

## Legacy JSON and multiple leaders

- Keep existing JSON exports; old JSON sessions not present in a Lua archive are retained.
- If an exact session ID exists in the cumulative Lua archive and an old JSON export, the newest archive revision is authoritative; old deleted awards do not reappear.
- If leaders contribute their own archives, store them using distinct names, such as `PlusOneArchive_LeaderA.lua` and `PlusOneArchive_LeaderB.lua`.
- **Before rotating a local archive**, copy the current cumulative file to a unique frozen filename such as `PlusOneArchive_LeaderA_2026-Q4.lua`, commit it, and verify deployment. Keep the frozen file alongside the next cycle; never rely on Git history alone to retain it in the published archive.
- Ignore `rotationCutoff` for site filtering. The current repository tree is the complete source of truth.

## Local test without publishing

Use **PREVIEW JSON / LUA** on the website to select one or more `.lua` or `.json` files. This creates a local view only, without changing GitHub. An empty valid archive shows an empty preview if no other files were selected.

## Failure handling

Malformed Lua, incomplete chunking, mismatched session IDs, conflicting same-timestamp revisions, or invalid embedded JSON fail the build rather than publish a partial archive. Correct the uploaded file and commit again. A failed build leaves the last successfully deployed website in place.

## Privacy and synthetic examples

The public repository contains the raid session history, player identities, captured equipment and loot. Never upload account credentials or unrelated SavedVariables. Synthetic fixtures belong in `tests/`, **not** `raid-exports/`.

This integration retains the existing `PlusOneRaidHistory-7` session schema, protocol 5, Raider 0.4.3-alpha compatibility, 19-slot gear and enchantment rendering, item icons, and all current Armory styling.
