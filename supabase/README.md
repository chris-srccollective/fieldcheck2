# Brushline Groups — Supabase setup

Backend: schema + row-level security + private photo bucket for
buddy groups / tournaments (design: `docs/GROUPS.md`). The app runs fine
without this configured — the Groups tab just shows a "coming soon" state
until the two public env values below are set.

## What Chris does (one time, ~10 minutes)

1. **Create the project**
   - Go to https://supabase.com, sign in (GitHub login is fine), **New project**.
   - Name: `brushline` · Region: closest to Texas (e.g. `us-east-1` / North Virginia or `us-west-1`).
   - Set a database password and save it in your password manager.
     **Never share it, and never share the `service_role` key** — neither is
     needed by the app or by Muse.
   - Plan: **Free is fine for development**, but free projects pause after
     ~1 week of inactivity, so upgrade to **Pro ($25/mo)** before real users
     (Rob's group) depend on it. Pro also raises storage to 100 GB and turns
     off pausing.

2. **Run the migrations** (in order)
   - Dashboard → **SQL Editor** → **New query**.
   - Paste the entire contents of each file below and **Run**, one at a time,
     in this order:
     1. `supabase/migrations/0001_groups.sql` — schema, RLS, storage bucket
     2. `supabase/migrations/0002_fix_invite_code.sql` — invite-code function fix
     3. `supabase/migrations/0003_two_score.sql` — Class + Confidence score columns
     4. `supabase/migrations/0004_security_hardening.sql` — owner/ban protection,
        signup display-name handling, pending-applicant profile visibility
   - Each should finish with "Success. No rows returned." The scripts are safe
     to re-run if you need to.
   - (Alternative if you install the Supabase CLI later: `supabase link` then
     `supabase db push` — same file, no need for both.)

3. **Redirect URL** (Dashboard → **Authentication** → **URL Configuration**)
   - Add exactly: `brushline://auth-callback`
   - This is where magic links and Google sign-in return to the app
     (Phase 2). Without it, Supabase falls back to the Site URL and sign-in
     links will not open Brushline. The app uses PKCE, so a magic link only
     completes on the phone that requested it.

4. **Enable sign-in providers** (Dashboard → **Authentication** → **Providers**)
   - **Email**: on by default. Powers magic-link sign-in.
   - **Apple**: enable it. For the native in-app button, the important field
     is **Authorized Client IDs** — it must include the app bundle ID
     `com.srccollective.fieldcheck`. (Services ID / Team ID / Key ID /
     private key are for web OAuth; fill them in too if you create a
     Services ID, but native sign-in only needs the bundle ID listed.)
     Also make sure the App ID in Apple Developer has the
     **Sign in with Apple** capability enabled — EAS enables it from
     `ios.usesAppleSignIn` in app.json when it manages credentials.
     Required by App Store Guideline 4.8 once Google sign-in is offered.
   - **Google**: enable it and paste the OAuth client ID/secret from Google
     Cloud Console (APIs & Services → Credentials → OAuth client, type Web;
     add the Supabase callback URL shown on the provider page —
     `https://<project-ref>.supabase.co/auth/v1/callback` — as an authorized
     redirect URI in Google Cloud).
   - Email-only works for testing today; Apple + Google must both be live
     before App Store submission with groups enabled.

5. **Get the two public values** (safe to share — they are designed to ship
   in the app; row-level security is what protects the data)
   - Dashboard → **Project Settings** → **API** (newer dashboards:
     **Settings → API Keys**).
   - **Project URL** — looks like `https://abcdefghijkl.supabase.co`
   - **anon / publishable key** — the public key (starts with `eyJ...` or
     `sb_publishable_...`). **Not** the `service_role` / secret key.
   - Send Muse those two values. They get set as EAS environment variables
     (expo.dev → fieldcheck project → Environment variables):
     - `EXPO_PUBLIC_SUPABASE_URL` = Project URL
     - `EXPO_PUBLIC_SUPABASE_ANON_KEY` = anon/publishable key
   - For local dev the same two names go in a local `.env` (never committed).

6. **Sanity check after setup**
   - Dashboard → **Table Editor** should list: profiles, groups, memberships,
     invites, divisions, entries, reports, blocks.
   - Dashboard → **Storage** should show a **private** bucket `entry-photos`.
   - Dashboard → **Authentication → Users** fills in as people sign in;
     a matching row appears in `profiles` automatically (trigger).

## Security notes

- Every table has row-level security: groups/entries/photos are readable
  only by active members, profiles only by group co-members, blocked users'
  entries and photos are hidden from the blocker, and only group
  owner/admins can change roles or entry status. Memberships can only be
  created by the `create_group` / `redeem_invite` server functions.
- There is **no latitude/longitude anywhere** in the schema. County is
  opt-in per entry, shown only inside the group.
- Photos live in a private bucket; the app fetches short-lived signed URLs.
  Path convention: `{group_id}/{user_id}/{filename}`.
- The anon key in the app is fine. The `service_role` key and database
  password must never go in the app, the repo, or chat.
