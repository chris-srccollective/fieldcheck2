# Photo check: setup and accuracy plan

## What's built (v0.3)

| Piece | Where | What it does |
|---|---|---|
| Trail Cam tab | `src/app/trailcam.tsx` | Pick up to 60 photos. Each is shrunk on the phone (1280 px JPEG) and analyzed two at a time. Results are sorted into All / Bucks / May meet AR / Can't judge / Other. Every result can be corrected. |
| Two looks | `src/engine/twoPass.ts` | Look 1: the whole photo shrunk to 1280 px finds animals and marks the buck's head. Look 2 (bucks only): a full-resolution crop of the head for a careful point count. A failed close-up falls back to look 1. |
| Result rules | `src/engine/trailcam.ts` | Model output is validated and never trusted blindly. The 13-inch call is made only when the head faces the camera with the ears up and the photo isn't poor. A person's correction always wins. |
| Analysis server | `server/` | A Cloudflare Worker that sends one photo to Claude's vision model with a fixed report form, checks the answer, and returns it. Photos are not stored. |
| Spread aid auto-mark | `src/app/estimate.tsx` | Finds the head, shows a zoomed close-up, and places the four dots (ear tips, inside of each beam). The hunter drags any dot that's off. The spread call is computed from the dots, so it can be checked by eye. Works by hand with no signal. |
| Measure your buck | Log → Harvest → Buck | Tape-measured inside spread, points per side, a side photo and an opt-in to share. Measured values also fill in the 13-inch and unbranched answers. |
| Accuracy scorer | `scripts/trailcam/eval.mjs` | Runs your verified photos through the server and reports accuracy against targets, including the false "may meet AR" rate. |

## Turn it on

1. **Anthropic API key.** Go to console.anthropic.com, add billing, then **API Keys → Create Key**. Copy it; it starts with `sk-ant-`.
2. **Cloudflare account.** Sign up free at dash.cloudflare.com.
3. **Deploy the server.** In PowerShell, from the project folder:
   ```
   cd server
   npm install
   npx wrangler login
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler secret put APP_KEY
   npx wrangler deploy
   ```
   - When asked for `ANTHROPIC_API_KEY`, paste the key from step 1.
   - For `APP_KEY`, make up a long random password and save it; the app needs it in step 4.
   - `deploy` prints the server address, like `https://fieldcheck-analyzer.YOUR-NAME.workers.dev`.
4. **Point the app at it, without putting the key in GitHub.** At expo.dev, open your project, go to **Environment variables**, and add two variables for the production and preview environments:
   - `FIELDCHECK_ANALYZER_URL` = the server address
   - `FIELDCHECK_ANALYZER_KEY` = your APP_KEY, marked **Sensitive**

   `app.config.js` reads both at build time. Leave `analyzerUrl` and `analyzerKey` in `app.json` empty.
5. **Check it's up.** Open `ANALYZER-ADDRESS/v1/health` in a browser. It should show `{"ok":true}`.
6. **Build and test.** Run `eas build -p android --profile preview`, install it, and run a week of trail-cam photos through the Trail Cam tab.

## Cost control and allowances

**Built in:**
- **Bursts:** shots taken within 15 seconds of each other (read from the photo's own timestamp) are analyzed once. The answer is copied to the other shots, and the burst counts as one check.
- **Cheap first look:** `MODEL` (Haiku by default) looks at a 1024 px copy of every photo. `MODEL_DETAIL` (Sonnet) runs only on buck close-ups and spread marks. If the scorer shows Haiku missing bucks, set `MODEL` to `claude-sonnet-5-5`.
- **Monthly allowance per phone:** `FREE_LIMIT` (20) and `PRO_LIMIT` (300) in `server/wrangler.toml`. One check is one whole-photo look; the close-up for the same photo is free. At the limit the server answers "limit reached", and the app pauses with photos left waiting, not failed. Old builds that don't send a phone id share `LEGACY_LIMIT`.

**Turn on counting (do this before sharing the app):**
1. In the `server` folder, run `npx wrangler kv namespace create USAGE`.
2. Copy the id it prints into `server/wrangler.toml`, then uncomment the `[[kv_namespaces]]` block.
3. Run `npx wrangler deploy`. Until this is done, the server counts nothing (unmetered).

**Give a tester Pro without paying:** run `npx wrangler kv key put --binding USAGE "grant:PHONE-ID" "1" --remote`. Phone ids start with `fc-`.

**Turn on Pro from subscriptions (RevenueCat):**
1. Create the "pro" entitlement in RevenueCat and attach your $4.99 monthly products from both stores.
2. Run `npx wrangler secret put REVENUECAT_SECRET` and paste RevenueCat's secret API key (it starts with `sk_`).
3. The app must log in to RevenueCat with its phone id as the user id. That's the next app build step; the server side is ready.

Also set a monthly spending limit in the Anthropic console.

## Build the test set (most important)

Accuracy numbers only mean something on photos where a person knows the answer.

1. Make a folder of photos and a `labels.csv`. The column format is at the top of `scripts/trailcam/eval.mjs`.
2. Aim for at least:
   - **200 bucks** with known point counts. **100 of them with tape-measured spreads.** Include racks close to 13 inches, since those are the hard cases.
   - **100 does, button bucks and fawns.**
   - **50 other animals.** Include exotic deer like axis and fallow, plus hogs.
   - **50 empty or poor photos**: night, rain, blur.
3. Where to get them:
   - Your own and friends' harvests, measured with a tape.
   - Deer processors and taxidermists: ask to photograph racks they've already measured.
   - Trail cam photos of bucks that were later harvested and measured.
   - The Measure your buck entries in the app, from users who opted in.

## Measure and decide

```
npm run trailcam:eval -- --dir photos --labels photos/labels.csv --url https://YOUR-ANALYZER --key YOUR-APP-KEY
```

Ship targets (edit in `scripts/trailcam/score.mjs`):

| Check | Target |
|---|---|
| Species correct | 95% or more |
| Buck / doe correct | 90% or more |
| Unbranched correct, when it answers | 90% or more |
| 13-inch call correct, when it answers | 90% or more |
| **False "may meet AR"** | **2% or less** |

If a target fails:

- **False "may meet" too high:** make the 13-inch call stricter. In `spreadCallOf` (`src/engine/trailcam.ts`), require `imageQuality === 'good'`, or treat "wider" as "too close".
- **Points poor:** set `MODEL_DETAIL` to Opus and compare with the scorer. Check that close-ups are happening (`npx wrangler tail` shows "close-up" lines).
- **Points poor on Haiku:** switch back to Sonnet. Then train your own measuring-point model once you have about 2,000 labeled racks.
- Run the scorer for both models and compare the saved `eval-results-*.json` files.

## Later

- Upload opted-in Measure your buck entries and Trail Cam corrections to a server (the `synced` columns are already in the database).
- Fine-tune a Texas species model and an on-phone measuring-point model with the labeled data, so field checks work offline.
