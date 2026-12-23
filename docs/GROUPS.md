# Brushline Groups: buddy groups + tournaments on one system

Status: design proposal, 2026-12-21. Not built. Prices checked Dec 2026, sources at bottom.

## The core idea

A tournament is not a different feature. It is a group with rules turned on.
One set of tables, one invite flow, one entry flow, one scoreboard. A casual
buddy group and a paid big-buck contest differ only in configuration flags:

| Setting | Buddy group | Tournament |
|---|---|---|
| `kind` | `casual` | `tournament` |
| Entry window (`starts_at`/`ends_at`) | null (always open) | set |
| Join approval | invite = in | invite + organizer approval, or open entry |
| Entry approval | auto-approved | organizer approves each entry |
| Divisions/categories | one default ("all deer") | buck / doe / youth / bow / measured-only etc. |
| Scoring | Brushline Class + Confidence, photo or measured | per division, often measured-only for money |
| Season | rolling / calendar year | fixed window, then archived with winners |
| Entry fee | none | handled outside app in v1 (see Legal) |

Everything else — members, photos, feed, scoreboard, bragging — is shared code.

## 1. Data model

Postgres-shaped (works in Supabase; maps to D1/SQLite or Firestore with effort).

```sql
profiles        (id uuid PK -> auth user, display_name, avatar_url,
                 home_county text null, created_at, deleted_at)
                -- phoneId from the local app is stored as legacy_phone_id to
                -- carry over Pro entitlement / usage allowance on first sign-in

groups          (id uuid PK, owner_id -> profiles, name, description,
                 kind 'casual'|'tournament',
                 join_policy 'invite'|'invite_approval'|'open_approval',
                 entry_approval 'auto'|'organizer',
                 starts_at timestamptz null, ends_at timestamptz null,
                 season_label text,           -- "2026-27 season"
                 scoring 'brushline'|'points'|'spread'|'weight'|'mixed',
                 require_measured boolean,    -- tournament money divisions
                 max_members int null,
                 archived_at timestamptz null, created_at)

memberships     (group_id, user_id, role 'owner'|'admin'|'member',
                 status 'active'|'pending'|'removed'|'left',
                 joined_at, PK(group_id,user_id))

invites         (id uuid PK, group_id, code text unique,  -- short human code
                 created_by, expires_at null, max_uses null, uses int,
                 revoked_at null, created_at)
                -- link is https://<domain>/join/<code>; code also typeable in-app

divisions       (id uuid PK, group_id, name,            -- "Open Buck", "Youth", "Heaviest Doe"
                 deer_class 'buck'|'doe'|'any', weapon text null,
                 age_class 'adult'|'youth'|'any',
                 score_type 'brushline_photo'|'brushline_measured'|'points'|
                            'spread_in'|'weight_lb',
                 sort_order int)
                -- casual groups get exactly one default division, invisible in UI

entries         (id uuid PK, group_id, division_id, user_id,
                 kind 'harvest'|'trailcam'|'sighting',
                 photo_path text, thumb_path text,   -- storage keys, not URLs
                 species text, deer_class text,
                 points_left int null, points_right int null,
                 spread_in numeric null, spread_source 'photo'|'tape'|'dots',
                 weight_lb numeric null, weight_source 'scale'|'girth'|'photo',
                 brushline_score numeric null,  -- legacy v1 0-100 grade
                 class_score numeric null,      -- v2 gross inches
                 confidence_score int null,     -- v2 0-100%
                 score_confidence 'high'|'medium'|'low',
                 score_version int,                  -- formula version, for re-scoring
                 county_name text null,              -- opt-in, county only, never lat/lon
                 taken_at timestamptz null,          -- from EXIF if present
                 submitted_at timestamptz,
                 status 'pending'|'approved'|'rejected'|'removed',
                 reviewed_by uuid null, reviewed_at timestamptz null,
                 client_entry_id text,               -- local SQLite id, dedupe on re-share
                 UNIQUE(group_id, user_id, client_entry_id))

reactions       (entry_id, user_id, kind, PK(entry_id,user_id,kind))   -- later
comments        (id, entry_id, user_id, body, created_at, removed_at)  -- later, optional

reports         (id, reporter_id, entry_id null, reported_user_id null,
                 reason, detail, status 'open'|'actioned'|'dismissed',
                 created_at, resolved_at)
blocks          (blocker_id, blocked_id, created_at, PK(blocker_id,blocked_id))
```

Notes:

- **Scoreboard is a query, not a table.** Rank approved entries in a group/division
  by the division's `score_type`, best entry per user (or all entries, config flag
  `scoreboard_per_user boolean`). Add a materialized view only if it gets slow;
  at this scale it will not.
- **Seasons** are just `starts_at`/`ends_at` + `season_label` on the group, plus
  archiving. A lease group that runs every year clones itself for the new season
  (same members, fresh entries) — one `clone_group` function, later phase.
- **Entries are copies, not sync.** Sharing a local log/trailcam photo uploads a
  compressed copy + the analysis fields. The local SQLite record stays the
  hunter's private original; deleting the group entry does not touch it, and
  nothing uploads without an explicit "Share to group" tap.
- `score_version` matters: when the Brushline formula improves, old entries can
  be re-scored or left as-is per group, instead of silently changing standings.

### Row-level privacy (the whole ballgame)

Every table gets row-level security; the client never gets a service key.

- `groups`: readable only by active members (plus name/member-count preview via
  a server function when redeeming an invite code — nothing else leaks).
- `memberships`: members see the roster of their groups; only owner/admin write roles.
- `entries`: readable by active members of that group, minus entries from users
  the reader has blocked; writable by owner of the entry; status changes only by
  group owner/admin (or auto on insert when `entry_approval='auto'`).
- `invites`: codes are validated by a server function (`redeem_invite(code)`)
  that checks expiry/uses/revocation and creates the membership. Clients cannot
  list invites for groups they are not in, and codes are long enough to not be
  guessable (the short human code is rate-limited server-side).
- Photos live in a **private** storage bucket; the app fetches short-lived
  signed URLs only after the membership check passes. No public photo URLs, ever.
- `profiles`: display name + avatar visible to group co-members only. No email,
  no phone, no exact location anywhere in the schema.

## 2. Backend options

Needs: auth with Sign in with Apple + Google, Postgres-ish queries for
leaderboards, private photo storage with signed URLs, invite landing page +
deep links, row-level privacy, push later. Current app already has a
Cloudflare Worker (photo analysis) and a planned RevenueCat entitlement keyed
to the anonymous `phoneId`.

| | Supabase | Firebase | Cloudflare Workers+D1+R2 | Convex |
|---|---|---|---|---|
| Auth | Built-in: Apple, Google, email, magic link; 50k MAU free, 100k on Pro | Built-in: Apple/Google/email; basic auth no-cost, Identity Platform 50k MAU free then $0.0055/MAU | **DIY** — no auth product; verify Apple/Google tokens + roll sessions yourself | Via Clerk/Auth0 etc., extra moving part |
| Database | Postgres + RLS, SQL leaderboards, realtime optional | Firestore documents; leaderboard queries + security rules get awkward | D1 (SQLite); all API + authorization hand-written in Workers | Reactive document DB, great DX, TypeScript end to end |
| Photo storage | Storage buckets + signed URLs + image transforms; 1 GB free, 100 GB on Pro | Cloud Storage, Blaze only (not on free Spark since Feb 2026); 5 GB free quota | R2: 10 GB free, $0.015/GB-mo, **zero egress** — cheapest photos by far | File storage 1 GB free, 100 GB on Pro |
| Privacy enforcement | RLS policies in the database — hardest to bypass | Security rules — workable, easy to get subtly wrong | Your Worker code — only as good as your checks | Function-level checks in your code |
| Invite links | Host landing page anywhere (existing Cloudflare account is fine) | Firebase Dynamic Links shut down Aug 2025; host your own | Native fit: Worker serves landing + `.well-known` files | Host landing page elsewhere |
| Free tier | 500 MB DB, 1 GB files, 50k MAU, 5 GB egress; **pauses after 1 week inactive** | Spark: 50k reads/20k writes a day, 1 GiB; no Storage/Functions | 100k req/day, D1 5 GB, R2 10 GB — very generous | 1M function calls, 0.5 GB DB, 1 GB files, hard caps |
| Paid entry | Pro $25/mo (100k MAU, 100 GB storage, 250 GB egress, backups, no pausing) | Blaze pay-as-you-go, no hard spend cap on Firestore/Auth | Workers Paid $5/mo (10M req, huge D1 allowances) + R2 usage | Pro $25/**developer**/mo (25M calls, 50 GB DB, 100 GB files) |
| Lock-in / exit | Postgres + S3-compatible storage; self-hostable | Proprietary; painful exit | Standard SQL + S3-compatible R2; auth is your code | Proprietary runtime; open-source core exists |

### Rough monthly cost

Assumptions: ~2 shared photos/user/month at ~400 KB compressed (full + thumb),
scoreboard/feed reads are small JSON, photo egress dominates. Analysis (Anthropic)
and RevenueCat costs excluded — unchanged by this choice.

| Users | Supabase | Firebase (Blaze) | Cloudflare | Convex |
|---|---|---|---|---|
| 100 | $0 free (pause risk) or $25 Pro | ~$0 | $0–5 | $0 |
| 1,000 | $25 Pro | ~$0–5 | $5 | $0 Starter–$25 Pro |
| 10,000 | $25 Pro (well inside 100 GB storage / 250 GB egress) | ~$10–40 (storage + egress + reads; no cap) | ~$5–10 (R2 storage, egress free) | ~$25 Pro (1 dev) |

### Recommendation: Supabase, keep Cloudflare for what it already does

- The risky parts of this feature are **auth and privacy**, not scale. Supabase
  gives Apple/Google sign-in and database-enforced RLS out of the box; on
  Cloudflare both are hand-rolled security code, which is where a solo project
  gets hurt. Cloudflare is cheaper ($5 vs $25) and already in the stack, but
  $20/mo is not worth owning session management and per-endpoint authz.
- Leaderboards, divisions, seasons, approval queues are natural SQL. Firestore
  and Convex document models make "best entry per user per division, approved
  only, excluding blocked users" progressively more painful.
- Expo/React Native support is first-class (supabase-js + SecureStore session
  persistence); Sign in with Apple works via native identity token exchange.
- $25/mo Pro is flat and predictable through 10k users; spend cap is on by
  default. Start on Free for development, move to Pro before real users
  (free projects pause after a week of inactivity — a group that goes quiet
  between seasons would come back dead).
- Keep the existing Cloudflare Worker for photo analysis, and use Cloudflare
  (Pages/Worker) for the invite landing page + `.well-known` association files.
  If photo egress ever becomes the bill, move photos to R2 behind the same
  signed-URL pattern later — the schema stores storage keys, not vendor URLs.
- RevenueCat: on first sign-in, set RevenueCat app user id to the Supabase user
  id and store `legacy_phone_id` on the profile so existing Pro/allowance
  carries over. The analyzer Worker can later verify the Supabase JWT instead
  of the shared app key.

### Auth specifics

- Offer **Sign in with Apple + Google + email magic link**. If Google (or any
  third-party login) is offered for the primary account, Apple Guideline 4.8
  requires an equivalent privacy-focused option — Sign in with Apple is the
  recognized way to satisfy it. Email-only would dodge 4.8 but hurts conversion;
  just ship Apple + Google.
- The rest of the app stays usable signed-out (local log, rules, photo check as
  today). Sign-in is required only for groups. This keeps the current
  no-account experience and makes account deletion / data export a contained
  surface.
- Account deletion in-app is required by Apple for apps with account creation:
  delete profile, memberships, entries, photos; anonymize nothing that would
  break a tournament's historical standings without telling the organizer
  (entries show "former member" if the group is archived — decide in build).

### Invite deep links

- Link format: `https://<brushline-domain>/join/<code>`.
- App installed: iOS Universal Link / Android App Link opens
  `src/app/join/[code].tsx` (Expo Router route), which prompts sign-in if
  needed, then redeems the code. Requires `associatedDomains` (iOS) +
  `intentFilters` autoVerify (Android) in app config and hosted
  `/.well-known/apple-app-site-association` + `/.well-known/assetlinks.json`
  files — native config, so it lands in a build, not an OTA update.
- App not installed: the same URL serves a landing page — group name, who
  invited you, App Store / Play buttons, and the code in big type to enter
  after installing. Deferred deep linking (code surviving the store install)
  is not available natively on iOS and Firebase Dynamic Links is gone; the
  typeable code is the reliable fallback, with Play Install Referrer as an
  Android-only nicety later. Do not buy an attribution SDK for this.
- Codes: single group, optional expiry/max-uses, revocable, regenerable.
  Tournament organizers get a printable QR of the same link for free.

## 3. Privacy / legal guardrails

Product rules (already decided): **private groups only, no public or county
scoreboard, no exact location.** The design enforces them structurally:

- No public groups, no group discovery/search, no global leaderboard in v1.
  Joining requires an invite code. This is also what keeps the legal/privacy
  exposure low versus the county-board idea.
- Location: schema has no lat/lon for entries. County is opt-in per entry,
  default off, and shown only inside the group. Strip EXIF GPS from uploaded
  photos server-side (keep capture timestamp for anti-cheat, drop coordinates).
- Sharing is explicit per entry. Nothing from the local log, trail cam, or
  Brush Map uploads automatically; group members cannot see anything a hunter
  did not share to that group.
- Photos are private-bucket + signed URLs; links are not guessable or
  shareable outside the group.

App Store UGC requirements (Guideline 1.2) apply the moment users can post
photos/names visible to others, even in private groups. Required safeguards:

1. **Filtering** objectionable material before it posts — profanity filter on
   group names, display names, captions; image moderation check on upload
   (the existing analysis pipeline can flag non-deer/objectionable content, or
   a cheap moderation API) with flagged items held for review.
2. **Report** mechanism on every entry and profile, with timely response —
   reports table + an admin queue Chris actually checks; published rejection
   practice expects action within 24 hours.
3. **Block** abusive users — block hides their entries from the blocker
   immediately and prevents group co-membership interactions; group admins can
   also remove members and entries.
4. **Published contact info** in-app (support email in Settings).
Plus, from rejection practice: terms/EULA with a zero-tolerance clause users
accept before first post, and the ability to delete your own entries/account.

Tournament-specific legal notes (not legal advice; get a Texas attorney before
taking money):

- **Entry fees / prizes:** taking entry fees and paying prizes in-app implicates
  state contest/sweepstakes and possibly gambling rules, plus App Store rules
  on real-money contests. v1: fees and payouts happen outside the app
  (organizer collects via their usual method); the app is the scoreboard.
  Revisit with counsel before any in-app payments for tournaments.
- **Harvest legality:** entries asserting a harvest should carry the hunter's
  attestation (legal harvest, tag/license where required) in the share flow;
  terms should prohibit entries for illegally taken animals and allow removal.
  The app already positions spread calls as estimates — keep that language on
  group entries ("photo estimate, low confidence") so standings are not
  represented as official measurements.
- **Youth divisions:** minors' photos/names raise consent issues. Youth entries
  should be posted by a parent/guardian account, display first name only, and
  the terms should say so. Set the app's age rating accordingly.
- **Privacy policy / data safety:** adding accounts + uploaded photos changes
  the App Store privacy label and Play data-safety form (account info, user
  content, identifiers). Update before submission; keep the "photos not stored"
  claim scoped to the analysis feature only.

## 4. MVP scope and phased build

### MVP (casual + tournament-lite in one pass)

Because tournament is config, MVP includes the flags but only the simple UI:

- Sign in with Apple / Google / email; profile with display name; account deletion.
- Create group (name, kind casual/tournament, optional dates), invite link +
  code + QR, join by link/code, member roster, leave/remove member.
- Share entry from log harvest / trail cam / sighting (photo, score fields,
  county opt-in, attestation checkbox); group feed; entry detail.
- Scoreboard per group ranked by Class Score (best entry per member, Confidence shown),
  with points/spread/weight columns shown; tournament groups additionally get
  divisions (create division, pick division on entry, per-division boards)
  and organizer entry approval queue.
- Report entry/user, block user, admin remove entry/member, profanity filter,
  support contact, terms acceptance.
- Push notifications: new entry in your group, entry approved/rejected,
  invite redeemed. (Expo push; store tokens per user/device.)

Out of MVP: comments, reactions, chat, public anything, in-app payments,
deferred deep links, season cloning, Brush Map sharing, web app.

### Phases and rough effort (solo, focused days)

| Phase | Scope | Effort |
|---|---|---|
| 0. Foundations | Supabase project, schema + RLS + storage bucket, auth in app, profile, account deletion | 3–5 days |
| 1. Groups core | Create/invite/join/roster, deep links + landing page + association files | 3–4 days |
| 2. Entries + feed | Share flow from log/trailcam, upload + signed URLs, feed, entry detail, EXIF strip | 3–4 days |
| 3. Scoreboard + tournament config | Divisions, approval queue, dates enforcement, per-division boards, winner/archive view | 2–3 days |
| 4. Safety + ship | Report/block/filter, terms, privacy label, moderation queue, push notifications, TestFlight with Rob's group | 3–4 days |
| Later | Reactions/comments, season clone, QR poster export, measured-score verification flow, R2 photo migration if egress grows, web scoreboard view for organizers | as needed |

Total MVP ≈ 3–4 weeks of focused work. The score itself (Brushline Class + Confidence, see docs/SCORING.md
formula + personal scoreboard) is a prerequisite for entries to rank by, and
can ship local-only first.

## 5. Tournament anti-cheat basics

Proportionate to bragging rights and small-money contests; no system stops a
determined cheat with a borrowed rack, so make cheating visible and give the
organizer the final say.

- **Organizer approval** on every tournament entry (status flow above), with
  reject reason. Standings only count approved entries.
- **Measured vs photo score:** divisions declare `score_type`. Money divisions
  should require `brushline_measured` (tape spread + point counts entered,
  ideally with a second photo showing the tape) — photo estimates rank casual
  boards, measured entries rank contests. Score confidence is displayed, never
  hidden.
- **Photo metadata:** keep EXIF capture timestamp (strip GPS), require
  `taken_at` inside the entry window for tournaments, flag entries whose
  timestamp is missing, outside the window, or long before submission.
  Server stores upload time and a perceptual hash to flag the same photo
  entered twice or across groups/years.
- **Freshness proof (optional per tournament):** organizer sets a code word /
  colored card that must appear in the harvest photo, classic big-buck-contest
  practice. Cheap to support: a `proof_prompt` field shown in the share flow.
- **Attestation + consequences:** share flow attests legal harvest and that the
  deer is the entrant's; terms allow disqualification and removal. Organizer
  can lock standings at `ends_at`; late edits to approved entries are disabled
  (edits create a re-review).
- **Audit trail:** entries keep submitted/reviewed timestamps and reviewer;
  score changes from formula updates are versioned (`score_version`), so a
  disputed standing can be explained after the fact.

## Sources

- Supabase pricing (Free $0 / Pro $25, MAU, storage, egress, pausing):
  https://www.stork.ai/en/supabase · https://lizard.build/blog/supabase-pricing ·
  https://startupcredits.fyi/blog/supabase-pricing/
- Firebase pricing (Spark/Blaze, Firestore rates, Storage Blaze-only, auth MAU):
  https://startupcredits.fyi/blog/firebase-pricing/ ·
  https://www.sashido.io/en/blog/firebase-guide-and-pricing-traps-2026
- Cloudflare Workers/D1/R2 pricing (free tiers, $5 Paid, R2 zero egress):
  https://cloudsteading.com/pricing/cloudflare-workers ·
  https://www.turbostarter.dev/tools/cloudflare-workers-pricing
- Convex pricing (Free/Starter/Pro per developer, allowances):
  https://devshot.co/blog/convex-pricing · https://whichdevtool.com/tools/convex/
- App Store Guideline 1.2 UGC safeguards and rejection practice:
  https://limenia.eu/en/guides/app-store-guideline-1-2/ ·
  https://asoitis.com/app-review/guideline-1-2-user-generated-content
- App Store Guideline 4.8 login services:
  https://zuwi.me/blog/app-store-guideline-4-8-login-services
- Universal Links / App Links / deferred linking in Expo:
  https://www.cybx.space/blog/react-native-deep-linking ·
  https://www.developermill.com/blog/expo-router-deep-linking-universal-links
