# Named enchantments for Abyss Guild Armory

## Behavior

Permanent enchantments are displayed directly inside each occupied equipment card:

- **Known positive ID:** green effect name such as `✦ Crusader`, `✦ Agility +7`, or `✦ Healing and Spell Damage +8`.
- **Zero:** `No permanent enchant` remains a muted line.
- **Absent/unknown:** `Enchant not recorded` remains a muted line.
- **Positive but not in mapping:** `✦ Unidentified enchantment` instead of an unhelpful raw number. The browser optionally requests a readable name from Warcraft DB's Forever enchantment endpoint. Failures are non-fatal.
- **Addon-provided enchantName:** takes precedence, when valid, over the bundled description.

Hovering or keyboard-focusing a known enchant label opens the **same Wowhead Forever tooltip as the equipped item, with the permanent `ench` parameter**. This is deliberate: an enchant effect ID is not a spell ID and cannot safely be linked to a spell of the same number. The browser's native title also provides the effect name and technical ID if Wowhead is unavailable.

## Data source and scope

`assets/enchant-names.js` bundles 215 Forever effect descriptions from the open-source wowsims/forever project (MIT; see `ENCHANT_DATA_LICENSE.md`). It includes Forever-specific enchant changes. Do **not** substitute Classic Era names, which can differ from Forever (e.g., effect 1892 is Stamina +10 in Forever).

The current publicly uploaded `PlusOneArchive.lua` contained seven distinct positive IDs when inspected for this feature: 927, 929, 1704, 1892, 1900, 8206, 8214. All seven have descriptive mappings.

## Compatibility

No changes to `PlusOneRaidHistory-7`, Raider protocol, prior JSON/Lua imports, raid data, metadata providers, site navigation, layout, or the existing item hover behavior. Source of truth remains the per-instance enchantID; item catalogs do not store applied enchants.

## Maintenance

Update descriptions with the Forever-specific source as needed; preserve the attribution file. Custom new enchant names can also arrive through future addon `enchantName` fields, or through Warcraft DB lookup if its endpoint is available. Unverified IDs are never labeled by guessing a matching spell ID.
