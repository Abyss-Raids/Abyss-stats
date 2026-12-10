# Abyss Guild Armory — Warcraft Logs Integration

This module is for **World of Warcraft: Forever, US Normal ruleset**. It adds public combat history to the existing PlusOne raid archive. No PlusOne Master/Raider changes are needed for the first release.

## Abyss guild identity is already configured

The guild owner supplied the official profile:

https://forever.warcraftlogs.com/guild/us/normal/abyss

It is saved in `data/warcraftlogs-config.json` as `guildUrl`. On synchronization, the **Forever-specific** Warcraft Logs GraphQL endpoint resolves this URL's exact identity (guild name Abyss, region US, server slug normal), obtains the numeric guild ID and checks all discovered reports against that ID. **There is no need to find or manually enter a guild ID.**

The API credentials provided in a chat message should be treated as exposed. **Rotate the client secret** in the Warcraft Logs client manager. Never paste the replacement into chat, issue comments, a file or a commit.

## Remaining connection checklist (one-time)

1. Open the Warcraft Logs [API Clients](https://www.warcraftlogs.com/api/clients/) page, rotate/regenerate the client secret, and retain your client ID.
2. Open GitHub **Abyss-Raids/Abyss-stats → Settings → Secrets and variables → Actions → Repository secrets**.
3. Create two secrets named `WCL_CLIENT_ID` and `WCL_CLIENT_SECRET` containing the client ID and the **newly rotated** secret. These are not stored in the public repository or in the website.
4. Open **Actions → Publish Abyss Guild Armory → Run workflow**. It will resolve the official Abyss guild identity and start importing public reports. Scheduled refreshes run twice daily (09:00/21:00 UTC).
5. Check the **Synchronize verified public Warcraft Logs reports** step in the Actions run. If it reports `no_verified_reports`, verify that public raid reports have been uploaded to the same Forever guild.

If you also have public reports not yet attached to the guild, you can add their report codes to the `reportCodes` array in `data/warcraftlogs-config.json`; the site still requires the correct guild ownership whenever a verified guild ID is configured.

## Current connection diagnostic — December 10, 2026

The repository's live production workflow successfully obtained an OAuth token and called the documented Warcraft Logs GraphQL endpoint, but `guildData.guild(name: "Abyss", serverSlug: "normal", serverRegion: "US")` returned no guild. The resulting Combat Insights page displayed no data. **A green GitHub Pages deployment does not imply that Warcraft Logs reports were imported.**

The integration now checks the public **report listing by guild name and US Normal ruleset** if the numeric guild lookup is absent; each report's guild identity is verified again before import. If the shared API cannot find the guild or any matching reports, the integration attempts the official Forever site's matching OAuth and GraphQL endpoints as a bounded fallback. If neither source yields a verified public report, the page will clearly say no public reports are linked and provide the owner-supplied guild profile link.

This does **not** invent DPS, assume a guild ID, scrape private data, or force a false positive. A real **public Warcraft Logs report** associated with Abyss on US Normal is still required to show combat statistics. If your reports are uploaded under a personal account or a different guild, their verified public report codes can be added to `reportCodes` in the config and matched to at least two existing PlusOne raiders. When the API doesn't expose the report for Forever, no site-only code can fabricate its statistics.

## Configuration reference

`data/warcraftlogs-config.json`:
- `guildUrl`: the owner-supplied public Forever Abyss / US Normal profile; the sync resolves and verifies its numeric ID automatically.
- `guildId`: optional manual pin for additional verification; leave null by default.
- `reportCodes`: manually supplied public report codes. **No raw URLs in this field.**
- `historyDays`: discovery lookback window, default 90 and limited to 180.
- `sessionLinks`: optional map of report code to exact PlusOne **published** session ID or its original session ID, to resolve ambiguous dates.

The site resolves the exact owner-supplied Forever guild URL before selecting any reports. US Normal is a **ruleset**, not an old-style realm; public listings include similarly named guilds. Incorrect links would misrepresent players.

## Forever OAuth endpoint note (verified against official documentation)

The public Warcraft Logs Forever guild pages remain at `https://forever.warcraftlogs.com/`. **The documented API endpoints are different:**

- OAuth client-credentials token: `https://www.warcraftlogs.com/oauth/token`
- Public GraphQL v2 API: `https://www.warcraftlogs.com/api/v2/client`

Source: https://www.archon.gg/wow-forever/articles/help/api-documentation

A previous code revision sent the Bearer token to `forever.warcraftlogs.com/api/v2/client` and received HTTP 401 on an otherwise successful OAuth exchange. This has been corrected. A successfully deployed GitHub Pages run can still contain a failed *optional* Warcraft Logs sync; check the **Synchronize verified public Warcraft Logs reports** log for `WARCRAFT LOGS: ready` or `no_verified_reports`, not just the green deployment check.

## What is displayed

- **Combat Insights:** public report list, boss kills/wipes, verified raiders, role-aware guild performance.
- **Character → Performance:** primary observed combat role, per-boss average DPS/HPS, kill count, raid size and recent fights. Averages use successful pulls only. Tanks are not graded by DPS.
- **Equipment timeline:** PlusOne equipment changes alongside any confidently matched logged raid nights. It does **not** imply causation.
- **Raid Chronicles:** combat-summary panel with exact source reports for confidently matched sessions.
- Reports always link back to Warcraft Logs for detailed mechanics. Public UI never contains tokens, raw events, or private reports.

Character matching is deliberately conservative: unique matching full name + class on US Normal, verified report ownership, and for automatic session joins at least two roster matches plus a time-window check. Ambiguous GUID/name collisions are left unlinked rather than guessed.

## Cost and safeguards

The public API offers **free client credentials** with a rate limit. This initial integration caps discovery to 12 reports per sync and combat retrieval to 48 encounter pulls per sync. It stores only compact source-backed summaries and caches report revisions in `.cache/warcraftlogs/` using the GitHub Actions cache. Missing keys leave a professional connection-pending state; API failures never delete or edit `raid-exports/`.

Secrets are supplied only as Actions environment variables at build time. The browser reads the generated `dist/data/warcraftlogs.json`; it never sends GraphQL API requests or sees credentials. Live API compatibility and character linking must be verified against a genuine Abyss public report after the guild ID and credentials are provided.

## Public release check

Use `npm test`, `npm run build`, and optionally `npm run sync:wcl` locally. The latter writes a safe pending-state JSON with no API keys. Verify mobile layout, keyboard navigation, wrong-guild rejection, raid matching, empty state, and stale-data behavior. No fabricated DPS/HPS or rankings appear in production.
