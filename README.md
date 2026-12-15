# Brushline: v0.4

This is an offline-first field aid for hunters, built for Android and iOS from one codebase using Expo (SDK 58) and React Native.
It covers Phases 1–3 of the build guide for **Texas white-tailed deer, 2026–27**.

## What's in it

| Tab | What it does |
|---|---|
| **Check** | Takes one GPS fix, finds the county offline, and runs the rule engine on date, weapon, youth status, MLDP and the deer. You get a green, red, amber or gray result with reasons and a link to the official TPWD county page. It warns you when you're within 1.5 km of a county line. |
| **Trail Cam** | Sorts batches of trail-cam photos by species, buck or doe, points and whether a buck may meet antler restrictions, using Claude's vision AI through Brushline's server. Every result can be corrected. Setup and accuracy testing: `docs/PHOTO-CHECK.md`. |
| **Spread** | Photo aid based on TPWD's ear-tip rule. Mark 4 points on a head-on photo to get a "likely 13"+ / too close / likely under" call, which you can send to Check. |
| **Log** | Sightings, sign and harvests, each with a photo, GPS and notes, stored in on-device SQLite. Harvests feed the bag counts that the rule engine checks. Bucks can be measured (spread, points, side photo) to build the photo-check test set. |
| **Rules** | Rule version and review status, update check, coverage, statewide dates, definitions and sources. |

The app never says a shot is "legal". It reports whether the rule pack shows a conflict.

## Project layout

```
src/app/            screens (expo-router tabs)
src/engine/         rules.ts (deterministic evaluator), geo.ts (point-in-polygon), spread.ts, types.ts
src/data/           rulepack-tx-whitetail-2026-27.json, tx-counties.json (254 counties, generated)
src/db/store.ts     SQLite log, settings, bag counts
scripts/            build-counties.mjs (regenerates county outlines from us-atlas)
tests/              node --test suite: engine, county lookup, TPWD parser, photo check, server (71 tests)
server/             photo analysis server (Cloudflare Worker → Claude vision)
scripts/trailcam/   accuracy scorer for the photo check
docs/PHOTO-CHECK.md photo check setup, test set and ship targets
scripts/tpwd/       TPWD page parser, pack builder, approval script
rulepacks/          published rule pack + change report
.github/workflows/  weekly rule check + approval
```

## Run it

```bash
npm install
npm test                 # rule engine + county lookup tests
npm run typecheck
npx expo start           # then scan with a development build (see below)
```

The app uses native modules (SQLite, location, camera), so build a **development build** instead of using Expo Go:

```bash
npm i -g eas-cli && eas login
eas build --profile development --platform android   # or ios
```

## Ship to the stores

1. Create a Google Play Console account ($25 one-time) and an Apple Developer account ($99/year).
2. The app ID is `com.srccollective.fieldcheck` (iOS bundle ID and Android package, in `app.json`). It can't change once an app is in a store.
3. Build: `eas build --profile production --platform all`
4. Submit: `eas submit --platform android` and `eas submit --platform ios`
5. Both stores need a privacy policy URL. The app collects location and photos, and keeps them on the device only.

## Rule pack: automatic updates from TPWD

All 254 Texas counties are covered: 252 with whitetail rules, plus El Paso and Hudspeth, which have no whitetail season. The rules are read from TPWD's county pages.

**How it works**

1. `scripts/tpwd/parse.mjs` reads each TPWD county page's White-tailed Deer section: areas, zone, bag limit, antler restriction, season dates, antlerless days, harvest reporting, and archery-only rules. Any text it doesn't recognise is reported, never guessed, and that county is left out until a person looks at it.
2. `npm run pack:build` fetches all county pages (4 at a time, politely). It writes `rulepacks/tx-whitetail.json` and `rulepacks/REPORT.md`, which lists what changed since the last pack. A new pack is always marked **draft**.
3. **Weekly GitHub Action** (`.github/workflows/rulepack-weekly.yml`): every Monday it builds the pack. If the rules changed, it opens a pull request whose description is the change report.
4. **You review and approve:** spot-check the changed counties on TPWD, merge the pull request, then open Actions → **Approve rule pack** → Run workflow and enter your name.
5. **Phones update themselves:** the app checks the update link at start-up, at most twice a day, and from Rules → "Check for rule updates". It only accepts a pack that is reviewed, complete (200+ counties, valid dates and limits), for Texas whitetail, and newer than what it has. Otherwise it keeps its saved rules, so it works offline.

**Turn it on**

1. Put this project in a GitHub repository. The rule file must be publicly readable, so either make the repo public, or keep the app private and publish only `rulepacks/` from a small public repo.
2. In `app.json`, set `expo.extra.rulePackUrl` to the file's address, for example
   `https://raw.githubusercontent.com/YOUR-NAME/fieldcheck/main/rulepacks/tx-whitetail.json`
3. Make a new store build (`eas build -p all --profile production`). Builds made before this change don't have the update check.
4. Review the first report in `rulepacks/REPORT.md` and approve the pack (step 4 above).

**Known gaps in the data**

- In 160 of 261 county areas, TPWD's page doesn't say when antlerless deer may be taken by hunting license tag. There the app answers amber ("Can't confirm") for antlerless deer, except in Special Late.
- Four counties (Goliad, Jackson, Victoria, Wharton) split antlerless rules at Hwy. 59. These stay amber, with a note.
- Statewide dates, limits and definitions are not read from TPWD. Check them by hand each August, when TPWD publishes the new season.
- If TPWD redesigns its site, the weekly job fails and GitHub emails you. The app keeps using its last approved rules.

## Known limits

- County outlines are Census 1:10m. They are accurate to a few hundred meters, which is why the app shows the county-line warning. Swap in TIGER full-resolution outlines before release.
- Split counties (east/west of IH 35, north/south of US 90) ask you to pick the area; the app doesn't yet locate those lines from GPS.
- Not checked: restricted areas, public hunting land/WMA rules, CWD zones, MLDP permit details, license and tag possession (apart from the Archery Endorsement).
- The photo check runs in the cloud, so it needs signal. On-phone models come after the labeled photo set exists (see docs/PHOTO-CHECK.md).

## Next (Phase 4)

Cloud backup and sync of the log (the `synced` column is already in place), subscriptions (RevenueCat or StoreKit / Play Billing), season-opener notifications, an admin review workflow, and more counties.
