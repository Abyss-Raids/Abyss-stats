# ABYSS War Room — Test Build

**THIS ARCHIVE IS A DESIGN SHOWCASE WITH SYNTHETIC COMBAT DATA.** All “Demo …” raiders and bosses, their pull statistics, spell damage, death events and graphs are invented for UI testing. This is not data from the actual Abyss raid. It never gets published through the production GitHub Pages deploy workflow.

## Open it instantly — no installation required

1. Download the **Abyss-War-Room-Showcase** ZIP from the PR's successful GitHub Actions run.
2. Extract the ZIP to a folder.
3. Double-click **WAR_ROOM_STANDALONE_DEMO.html**.

The War Room dashboard opens directly in Chrome/Edge/Firefox. The standalone version is self-contained, interactive, and uses only synthetic, explicitly marked example values. No credentials, Python, network connection, or local HTTP server are needed.

## Open the entire website preview on Windows

1. Download the **Abyss-War-Room-Showcase** artifact from the GitHub Actions run attached to the test pull request.
2. Extract the entire ZIP into a new folder, keeping the dist folder and START_DEMO.bat together.
3. Double-click **START_DEMO.bat**.
4. Open http://localhost:8090/#logs (the launcher should open it automatically).
5. Use the War Room controls: choose a boss, click a pull bar, switch damage/healing/taken, inspect the player table, and compare raid metrics.

The launcher uses Python if installed (py, python, or python3). If Python is missing, install it from https://www.python.org/downloads/ or serve the dist folder with any local static HTTP server. Opening dist/index.html directly with a file:/// URL will not load its JSON data because of browser restrictions.

## Real integration

On merging the PR into main, the **existing production deploy workflow** invokes the authenticated Warcraft Logs API and builds real Combat Lab data from verified public reports. It does **not** run scripts/build-combat-demo.mjs. The live website never consumes the synthetic showcase dataset.

Stats: all-pull guild DPS = sum of public combat-table player damage ÷ fight seconds. Percentile ranks are not guessed. A timeline displays only when WCL returns graph samples. Missing ability, death, and damage-taken information is explicitly unavailable.

The fake demo players do not replace real Armory character profiles.
