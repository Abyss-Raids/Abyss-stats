# Abyss Guild Armory — Warcraft Logs Integration

This module is for **World of Warcraft: Forever, US Normal ruleset**. It adds public combat history to the existing PlusOne raid archive. No PlusOne Master/Raider changes are needed for the first release.

## Connection checklist (one-time)

1. Find the **correct Abyss guild profile** on [Warcraft Logs Forever](https://forever.warcraftlogs.com/). Copy its full URL, preferably `https://forever.warcraftlogs.com/guild/id/123456`. Do **not** assume every guild named Abyss on US Normal is the same guild.
2. Set the public WCL guild ID via **GitHub repository Settings → Secrets and variables → Actions → Variables → New repository variable**: `WCL_GUILD_ID` = the numeric value from the guild URL. Alternatively, edit `data/warcraftlogs-config.json` and set `guildId`. The repository file is public, so only put the public guild ID in it.
3. Create a **free Warcraft Logs API client** under [Warcraft Logs API Clients](https://www.warcraftlogs.com/api/clients/). Use client-credentials public access. No redirect URI is needed for this non-interactive use.
4. Under **GitHub repository Settings → Secrets and variables → Actions → Secrets**, create `WCL_CLIENT_ID` and `WCL_CLIENT_SECRET`. Never commit or paste the secret into the repository or chat.
5. Open **Actions → Publish Abyss Guild Armory → Run workflow**. The deployment builds the PlusOne archive and then securely synchronizes public Warcraft Logs reports. A scheduled refresh also runs twice daily (09:00/21:00 UTC).

If you have a public report before the guild profile is ready, add its 8–32 character report code (not the entire URL) to `reportCodes` in `data/warcraftlogs-config.json`, or to the repository variable `WCL_REPORT_CODES` as a comma-separated list. Such reports must still share at least **two** uniquely matching PlusOne characters on US Normal. Explicit guild ID verification is preferable.

## Configuration reference

`data/warcraftlogs-config.json`:
- `guildId`: verified numeric ID, or null until verified.
- `reportCodes`: manually supplied public report codes. **No raw URLs in this field.**
- `historyDays`: discovery lookback window, default 90 and limited to 180.
- `sessionLinks`: optional map of report code to exact PlusOne **published** session ID or its original session ID, to resolve ambiguous dates.

The site intentionally does not discover a guild by name alone. US Normal is a **ruleset**, not an old-style realm; public listings include similarly named guilds. Incorrect links would misrepresent players.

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
