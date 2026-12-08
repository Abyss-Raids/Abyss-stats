# PlusOne Master 0.4.5-alpha ↔ Abyss Armory compatibility

Reviewed against the December 8, 2026 addon handoff and offline synthetic export.

## Status

- **Schema:** `PlusOneRaidHistory-7` unchanged. **Protocol:** 5 unchanged.
- **Raider:** 0.4.3-alpha remains compatible; no additional addon message fields required.
- **JSON escapes:** Standard `JSON.parse` handles `\\u007c` to literal WoW `|` characters. No manual unescaping.
- **Enchantments:** Positive numeric `enchantID` is a permanent effect ID, not a recipe name. `0` is verified none. Missing is unknown. If explicit field is valid, it wins over link parsing; disagreements are flagged as `enchantConflict`.
- **Names and quality:** `itemQuality` takes precedence on that captured equipment instance; if absent, the link-color fallback still works. The existing tooltip and rarity design are unchanged.
- **Icons:** `iconName` may be a texture path and is normalized by the existing icon filename logic. `iconFileID` is retained as a positive numeric client texture ID in history/catalog, **not used as a Wowhead filename or CDN URL**. The existing website item-ID metadata lookup continues to supply ordinary game artwork where possible.
- **History:** Same base item can have different enchants on different characters or raid nights. Explicit enchant-only changes are now included in equipment progression comparison.
- **Presentation:** Existing two-column Armory: `Enchant #ID`, `No permanent enchant`, `Enchant not recorded` remain directly below the name. No fake enchant names.
- **Data:** No original raid exports modified or synthetic data added to `raid-exports`.

## Verification

`tests/fixtures/plusone-045-enchants.json` is an **offline synthetic regression fixture recreated from the supplied 0.4.5 scenarios**, including numeric iconFileIDs, 19-slot captures, a shared item ID with two different enchants, explicit zeroes, blank link enchant segments, missing instance data, and JSON-escaped pipes. It is **not** a live game capture and must not be uploaded as guild history.

After merging, preview the original attached JSON through **PREVIEW EXPORT**. Then test a *new real* raid session captured by Master 0.4.5-alpha and unchanged Raider 0.4.3-alpha, including at least one known enchanted item. Only real capture can confirm that instance-link preservation works on the actual WoW Forever client.

## Scope

This is a compatibility adjustment; it does not change page design, 3D functionality, raid aggregation, SoftRes, PlusOne voting, item lookup providers, CSS, tooltips, or networking.