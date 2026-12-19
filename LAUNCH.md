# Launching FloorCall

Do these in order. Each step says how to know it worked. About an hour the first time.

**Still to do (as of December 13, 2026):**

- [ ] Run `supabase/schema.sql` again (version 47), step 1. Settings → Setup check should then say version 47. It adds billing (off until 2027), AES tournament schedules, benchmarks, the new notification kinds, and (version 47) shared drawing boards and formations plus player requests to coaches on FloorCall Live.
- [ ] Redeploy the `ai` function (it now takes pictures for jersey numbers, turns away blocked accounts, and won't call Claude if it can't count the request).
- [ ] Redeploy `notify` (set-by-set scores, note heads-ups, work-duty messages). The setup check flags an older copy.
- [ ] Deploy `tourney` (Verify JWT off) and schedule it every 5 minutes (Tournament schedules from AES, below). Then link a real AES event on a test tournament and check the games, courts and times match the AES site.
- [ ] Deploy `billing` and `billing-webhook` (Verify JWT off for the webhook). The Stripe secrets can wait until 2027.
- [ ] Livestreams: turn on Cloudflare Stream, add the `CF_STREAM_TOKEN` and `CF_ACCOUNT_ID` secrets, deploy the `stream` function (Parent livestreams, below).
- [ ] Deploy the `alerts` function and schedule it (Error alerts, below).
- [ ] Upgrade Supabase to Pro for backups and no pausing, then test one restore.
- [ ] Set up an uptime monitor.
- [ ] Run the two-phone smoke test (step 4) on the live sites.
- [ ] Business: file the LLC between December 17 and 31 (California's 15-day rule means no 2026 franchise tax; the first $800 is due April 15, 2027), get the EIN, open the business bank account, then put the LLC's name in `legal.owner` and rebuild.
- [ ] Have a lawyer read the Terms' arbitration, minors and training-injury sections before taking payments in 2027.
- [ ] Print flyers for clinics and tournaments: open getfloorcall.com/flyer.html → **Print** (US Letter, one page, with a QR code to the site).

## 0. Fill in the blanks (5 minutes)

In `package.json`:

- `legal.email`: the address families and schools write to about their data (for example hello@getfloorcall.com). **Required.**
- `legal.owner`: your name or business name, as it should appear in the Privacy Policy and Terms.
- `legal.state`: the state whose law governs the Terms.
- `site.url`: set to https://getfloorcall.com. Link previews in texts and social posts use it.

Then run `npm run launch-check`. Everything should say `ok` (the `site.url` line can stay a warning until the domain is set up).

## 1. Supabase (the database and accounts)

1. **SQL Editor → New query**: paste all of `supabase/schema.sql` → **Run**. Safe to run again any time. This is version 45 (Settings → Setup check shows the version your project has). Among other things it makes the `media` storage for photos and logos, the `film` storage for team film sessions, crash reports, the admin console, and the account and film-session functions.
   Since version 18 it also turns on: team announcements (18), availability, "Going / Maybe / Can't go" (19), college messages to coaches, still switched off in the app (20), beach live links (21), the shared team playbook (22), volunteer jobs (23), availability for a named player (24) upcoming practices on the team page (25) tryouts shared with evaluators (26) practice plans shown to the team (27) and a security tightening (28): people without an account can only open the public pages, storage buckets can no longer be listed by outsiders, a network that tries 20 wrong share codes in 10 minutes has to wait, and deleting an account also clears its answers, sign-ups, tryouts and subscriptions. Version 29 keeps player fees in their own table that only a team's owner and coaches can read (view-only members can't). Version 30 adds coach verification: a coach must be verified by a FloorCall admin (Admin console → Coach verification) before their team can sync, coaches who join with a coach code wait for the team owner's approval, and view-only members (players, families) no longer receive scouting, drills, practice plans or boards. Coaches who already own a synced team are verified automatically. Version 31 adds FloorCall Lessons: trainers' athletes, sessions, reps and paid status, athlete and parent access by code, and clinic sign-ups. Version 32 adds the contact form's inbox (Admin console → Messages) and one code box that takes a team code or a Lessons code. Version 33 adds verified badges on a team's staff list and the Academy drills coaches pick for their players. Version 34 adds notes from coaches: one-way notes to the team, a position group or one player, read by the player and the parents a coach links to her. Version 35 adds per-account AI limits (Admin → AI access) and the error digest the alerts function reads. Version 36 adds support tools: Admin → Find an account, and handing a team to another coach. Version 37 adds coaches' own Academy drills. Version 38 adds stats helper links: a parent tracks one match from a link, with no account. Version 39 lets one helper link cover every match the coach starts that day. Version 40 shows a team's 24- or 48-hour rule to families on Live. Version 41 adds the Growth numbers on the admin page. Make yourself an admin once: `insert into public.admins select id from auth.users where email = 'YOUR EMAIL';` Until it is run, those features stay hidden or say they can't connect.
2. **Authentication → URL Configuration**: Site URL = `https://app.getfloorcall.com`. Redirect URLs: add `https://app.getfloorcall.com/**`, `https://live.getfloorcall.com/**`, `https://recruit.getfloorcall.com/**`, `https://beach.getfloorcall.com/**`, `https://academy.getfloorcall.com/**`, `https://lessons.getfloorcall.com/**` and `https://getfloorcall.com/**` (every site has its own sign-in, and password-reset and change-email links come back to the site they were sent from).
3. **Emails (required before launch).** Sign-up confirmation, password resets and the new-device sign-in code all go by email, and Supabase's built-in email only reaches your own team, a couple an hour.
   - Make a free **Resend** account (resend.com) → **Domains → Add domain** `getfloorcall.com` → add the DNS records it shows in Cloudflare (DNS → Records) → wait for **Verified**. Then **API Keys → Create** (sending access).
   - Supabase **Authentication → Emails → SMTP Settings** → Enable custom SMTP: host `smtp.resend.com`, port `465`, username `resend`, password = that API key, sender `no-reply@getfloorcall.com`, name `FloorCall`.
   - **Authentication → Emails → Templates**: paste each file from `supabase/email-templates/` (Confirm signup, Magic Link, Reset password, Change email). The Magic Link one carries the 6-digit code for new devices.
   - **Authentication → Sign In / Providers → Email**: turn **Confirm email** on.
   - **Authentication → Rate Limits**: raise "emails sent per hour" to about 100.
   - **Authentication → Sign In / Providers → Email**: turn **Secure email change** on (a change of sign-in email is confirmed from both the old and the new address).
   - In Cloudflare DNS also add a **DMARC** record if Resend didn't: type `TXT`, name `_dmarc`, content `v=DMARC1; p=none; rua=mailto:YOUR EMAIL`. With SPF and DKIM from Resend, school email systems are far less likely to junk FloorCall's emails.
   - Test: sign up with a Gmail address and a school address. Both should get the confirmation within a minute, from `no-reply@getfloorcall.com`, not in spam.
4. **Edge Functions → Deploy a new function → Via Editor**:
   - `ai`: paste `supabase/functions/ai/index.ts` and turn **off** "Verify JWT" (the function checks the sign-in itself). Secret: `ANTHROPIC_API_KEY`.
     - **Choosing the AI** (optional; Claude is the default). Set `AI_PROVIDER` in Edge Function Secrets:
       - `anthropic`: `ANTHROPIC_API_KEY`.
       - `openai`: `OPENAI_API_KEY` (uses `gpt-6.3-astra` unless `AI_MODEL` says otherwise).
       - `local`: your own model behind any OpenAI-compatible server (Ollama, vLLM, LM Studio, llama.cpp). `AI_BASE_URL` = its public **https** address ending in `/v1`, `AI_MODEL` = the model's name, and `AI_API_KEY` if the server asks for one.
       - Any provider: `AI_MODEL_FAST` and `AI_MODEL_BEST` pick other models for quick and hard jobs.
       - Switch any time; the app doesn't change. Settings → Setup check shows which AI is answering.
   - `notify`: paste `supabase/functions/notify/index.ts`, and turn **off** "Verify JWT" for it. Secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (make them in the app: Settings → Setup check → Make notification keys) and `VAPID_SUBJECT` (`mailto:` + your contact email).

   - **Updating a function later** (only when `supabase/functions/...` changes): Edge Functions → click the function → **Code** → select all, paste the new `index.ts` from the repo → **Deploy**. Secrets stay as they are. Or from a terminal with the Supabase CLI: `supabase functions deploy ai --no-verify-jwt` (and the same for `notify`).

   - `alerts` (optional but recommended): see **Error alerts** below.

5. **Make yourself an admin** (SQL Editor, after you've created your account in the app):
   `insert into public.admins select id from auth.users where email = 'you@example.com';`
   Settings in the app then shows **Admin**: sign-ups, active teams, live matches, crash reports, and every uploaded photo and logo with a **Take down** button.

## 2. Cloudflare (the website)

1. **Workers & Pages → Create → Import a repository** → `jdvprod/benchboard`, project name `floorcall`.
2. Build command `npm run build`, deploy command `npx wrangler deploy`, production branch `live`.
3. Under the Worker's **Settings → Domains & Routes → Add → Custom domain**, add all eight: `getfloorcall.com`, `www.getfloorcall.com`, `app.getfloorcall.com`, `live.getfloorcall.com`, `recruit.getfloorcall.com`, `beach.getfloorcall.com`, `academy.getfloorcall.com`, `lessons.getfloorcall.com`. `worker/index.js` sends each address to its site: the product page, the coaching app, FloorCall Live, Recruit, Beach, Academy and Lessons.
4. Releases: `git push origin main:live` (the app, FloorCall Live and FloorCall Recruit all go out together).

Worked when: getfloorcall.com shows the product page, app.getfloorcall.com opens the app, live.getfloorcall.com shows "Follow the game, point by point", and a made-up address shows "That page isn't here."

## 3. Setup check

In the live app: create an account, then **Settings → Setup check → Run check**. Fix anything marked with "!". It covers the database version, photos and logos storage, sign-up emails, AI, family notifications, team sync and the privacy contact.

## 4. Smoke test (15 minutes, two phones)

On phone A (coach):

1. Create an account and a team. Paste a short roster. Tap **I have permission**.
2. Team tab → **Find logo** for your school; add a photo for one player (frame it, Save photo).
3. Team tab → **Share team page**. Text the link to phone B.
4. Track → start a match against a real nearby school (its logo should appear on its own if Wikipedia knows it). Score a few points.

On phone B (parent):

5. Open the link. The team page shows the logo, the live score and the photo on the Roster tab.
6. Create a free account in the **Get notified** box, then tap **Turn on notifications** (on iPhone: Share → Add to Home Screen first, open from there).
7. Phone A finishes the match. Phone B gets "Final: …" within a minute.

Also: Settings → **Admin** shows your test team, the uploads and no problems. Live tab → **Stream overlay** → Preview shows the score bug; a player's page → **Stat graphic** saves an image.

## Error alerts, uptime and backups

**Error alerts by email.** The app already sends crash reports (error, screen, version; never team data) to the database, and Admin → Problems lists them. The `alerts` function emails you when they spike, and once a day with a short summary.
1. Edge Functions → New function `alerts` → paste `supabase/functions/alerts/index.ts` → turn **off** "Verify JWT" → Deploy.
2. Secrets: `ALERTS_SECRET` (any long random string), `RESEND_API_KEY` (your Resend key), `ALERT_EMAIL` (where alerts go). Optional: `ALERT_MIN` (errors in an hour that count as a spike, default 10).
3. Database → Extensions: turn on `pg_cron` and `pg_net`. Then SQL Editor → run (with your project's URL and the same secret):
   ```sql
   select cron.schedule('floorcall-alerts', '*/15 * * * *', $$ select net.http_post('https://YOUR-PROJECT.supabase.co/functions/v1/alerts', '{"kind":"check"}'::jsonb, '{}'::jsonb, '{"x-alerts-secret":"YOUR ALERTS_SECRET","content-type":"application/json"}'::jsonb) $$);
   select cron.schedule('floorcall-daily', '0 15 * * *', $$ select net.http_post('https://YOUR-PROJECT.supabase.co/functions/v1/alerts', '{"kind":"daily"}'::jsonb, '{}'::jsonb, '{"x-alerts-secret":"YOUR ALERTS_SECRET","content-type":"application/json"}'::jsonb) $$);
   ```
   (`0 15 * * *` is 7 am Pacific.) A spike sends at most one email every 3 hours.

**Uptime.** Make a free monitor at Better Stack (betterstack.com/uptime) or UptimeRobot: check `https://app.getfloorcall.com`, `https://live.getfloorcall.com` and `https://YOUR-PROJECT.supabase.co/auth/v1/health` every few minutes, alerting your phone. Cloudflare → Notifications can also email you about outages on its side.

**Backups.** Supabase's free plan has no backups you can restore. Before launch, upgrade the project to **Pro** (it also stops the weekly pause): Pro keeps daily backups for 7 days (Database → Backups). Add **Point-in-time recovery** later when there are paying customers; it can restore to any minute. Coaches can always save their own copy too (Team tab → Backup), and the app keeps every team on the device as well.
Test a restore once before the season: Database → Backups → restore the newest backup into a **new** project, sign in there and check a team opens.

## 5. After launch

- Delete the old Netlify site once the Cloudflare one works.
- Have a lawyer read the Privacy Policy and Terms before charging money (they cover minors' data).
- Supabase free projects pause after a week without use; upgrade before the season so it never sleeps on a game night.

## MaxPreps import file

MaxPreps has no API for stat apps; every partner gives the coach a `.txt` file to load at Team Admin → Schedule → pencil on the game → Enter Stats → Import Stats.

1. Register FloorCall as a stat supplier: support.maxpreps.com → "Stat Import Partners" → start the registration. A stat supplier link then shows under your MaxPreps account; fill it in. MaxPreps gives you a **supplier ID** and the **volleyball column list**.
2. Put both in `package.json` under `"maxpreps"`: `supplierId`, and `fields` (the column names joined with `|`, in MaxPreps' order; the default there is the usual volleyball list, check it against what they send).
3. Release. Stats → one match now shows **MaxPreps import file** next to the MaxPreps sheet.

## Beach (a tab in the coach app)

Beach is the **Beach** tab in the coach app (it opens without an indoor team). Matches are saved on the device and work with no signal once the app has loaded. Watch links and shared box scores open on Live (`live.getfloorcall.com/#/beach/…`), no account needed. `beach.getfloorcall.com` forwards old links (scorer pages to the app, watch links to Live), so keep its custom domain on the Worker.

## Drill library (was the Academy site)

FloorCall Academy is no longer its own site. Its drills (every skill, blocking, team play, strength and jumping, the mental game) are the **FloorCall drills** tab in Practice: coaches add any drill to their own drills or send it to their players, who see it under "From your coach" on the team page. `academy.getfloorcall.com` forwards there, so keep its custom domain on the Worker for old links.

## Lessons (a tab in the coach app, and on Live)

Trainers use the **Lessons** tab in the coach app. Athletes and parents use Lessons on Live (`live.getfloorcall.com/#/lessons`): joining with a code, their sessions, booking open times, and clinic sign-up pages. `lessons.getfloorcall.com` forwards old links to the right place, so keep its custom domain on the Worker. Supabase needs database version 31 or later (run `supabase/schema.sql` again) for the lesson tables.

Trainers must be verified coaches (Admin console → Coach verification) before they add athletes or schedule. Each athlete has a six-letter code; an athlete or parent joins with it and sees only that athlete's sessions, the notes the trainer shares, and their numbers, never other athletes in a group or clinic. A clinic can have a public sign-up page (anyone with the link, no account); each sign-up waits for the trainer to accept it. Payments are tracked only (paid or not); FloorCall doesn't collect lesson money. The plan is in `docs/LESSONS-PLAN.md`.

## FloorCall Motion (its own site)

The motion lab has its own page at `getfloorcall.com/motion/` (works now, nothing to set up). To also give it its own address: Cloudflare → Workers → floorcall → Settings → Domains & Routes → Add → Custom domain → `motion.getfloorcall.com`. The Worker already answers there. The coach app keeps its Motion tab too, because the film room hands clips straight to it.

## Linking phones with no internet

Under Tracking → "No internet? Link phones directly": the main phone shows a QR code; the other phone scans it with its camera app and shows a code back; the main phone scans that. Both phones must be on the same hotspot or Wi-Fi (internet not needed). Linked phones send each other the match, the roster and every play directly (WebRTC, nothing goes through a server); what they enter goes to the cloud when either phone gets internet. Notes:
- The helper phone must have signed in to FloorCall once before (accounts are required); after that it links with no internet.
- On an iPhone the camera opens Safari, so use FloorCall in Safari (not the home-screen app) on the main phone when linking.
- Only the main phone's team, roster and seasons go to helpers; helpers can't change them. Plays and the match go both ways.
- Not yet tested on real phones: some hotspots block phones from reaching each other ("client isolation"). If linking says "connecting…" and never links, try the other phone's hotspot or gym Wi-Fi.

## Accounts: ages, roles and blocking (database version 42)

Run `supabase/schema.sql` again in the Supabase SQL editor to turn these on:
- Sign-up asks who's signing up: coach, player or parent. Under 18 can only be a player (or fan on the other sites); coach and parent accounts are for adults.
- The age band from sign-up is kept where the account can't change it. An account opened under 18 can't ask to be a verified coach, join a team with a coach code, be approved as a coach, or edit a team's data. It can join with a view-only code like any player.
- Admin console → Find an account: **Block account** closes every synced team to that account at once and takes back its coach verification (the account and its own devices keep their data). **Unblock** gives team access back. **Mark as an adult** is for someone who signed up under 18 and has since turned 18 (check first).
- To remove a tester from your own team only: Team → people → Remove. To end their access everywhere: Block account.

## Parent livestreams on FloorCall Live (database version 43)

During a match, a parent can tap **Go live from this phone** on the match's Live page; families following the team watch it there with the score on top. Video runs through Cloudflare Stream over WebRTC (well under a second behind, nothing recorded).
- Who streams: an adult account opened as a parent, any of the team's coaches, or another family member the coaches approve (Team → Livestreams). Accounts opened under 18 can't stream.
- Who watches: signed-in accounts that open the team's Live link. Each stream shows who's filming. Blocked accounts can't watch or stream.
- Cost: $1 per 1,000 minutes watched (Cloudflare). Each team has a cap of 3,000 minutes a month (about $3); when it's used up the stream stops and the page says so. An admin can change a team's cap with `select admin_stream_cap('<team id>', 6000);` in the SQL editor.
- One stream per match at a time. Coaches can stop a stream or turn livestreams off for the team (Team → Livestreams).

Setup (once):
1. Cloudflare dashboard → **Stream** → turn it on for your account (it bills by use; there's no recording storage to buy for WebRTC).
2. Cloudflare → My Profile → **API Tokens** → Create token → Custom → permission **Account · Stream · Edit** → create, copy it.
3. Supabase → Edge Functions → **Secrets**: add `CF_STREAM_TOKEN` (the token) and `CF_ACCOUNT_ID` (your Cloudflare account ID, on the right of the Cloudflare dashboard's home page). The token stays in Supabase; never paste it anywhere else.
4. Supabase → Edge Functions → Deploy a new function → Via Editor → name it `stream` → paste `supabase/functions/stream/index.ts` → Deploy.
5. Run `supabase/schema.sql` again (version 43).

## Film Room: AI stats

In a game statted from film, the **AI stats** tab reads the video on the coach's device: it marks every touch, which side and player made it, and what it was (serve, pass, set, attack, block, dig), takes the point from who served next, and drafts the plays. The coach checks them, picks who made each play, and adds them; they land in their own log on the match ("FloorCall film reader"), so they can be told apart from tapped plays.
- Built on open, commercially licensed pieces: MediaPipe's object detector (EfficientDet-Lite, Apache 2.0) finds people and the ball; player tracking follows the ByteTrack method (MIT); the ball path and touch finding follow the TrackNet line of work (MIT). VolleyVision and Ultralytics YOLO are AGPL and are not used.
- Best results: a camera high behind one end line, the whole court in view, rallies found from the whistle first. Blocks are the hardest call from behind the baseline.
- **Film with no sound:** "Read the whole film" takes a quick look every half second to find where the ball is in play, reads only those stretches closely, and saves them as the film's rallies.
- **Names from jersey numbers:** "Name players from jersey numbers" sends contact sheets of close looks at our players who touched the ball (nothing else) to Claude through the `ai` function, which reads the numbers; numbers on the roster name every touch in that player's track. **Redeploy the `ai` edge function** (it now accepts pictures). Each sheet holds 12 looks, 4 sheets per AI request, so a match costs a handful of the coach's daily AI requests.
- **Live-tracked games:** once the whistle finds the rallies, each tracked point pairs with its rally by rhythm (no first-serve time needed), every play's clip is its whole rally, and the film reader's touches take names from the plays tapped in the same rally.
- Next step when real film comes in: a volleyball-trained ball model (TrackNetV3 fine-tuned on volleyball, MIT).

## Tournament schedules from AES and SportWrench (database version 46)

Coaches paste their team's link from AES (results.advancedeventsystems.com) or SportWrench, now OTTO EVENT (events.sportwrench.com, which forwards to eventslegacy.ottoevent.ai) on a tournament, and the whole schedule comes in: pool games, work duties, bracket matches, the pool's other results and standings. On game days the app re-checks AES every few minutes while the page is open, and the server re-checks every 5 minutes for phone alerts to families who follow the team ("Court change: vs Legacy now on Court 7 at 10:00 AM").

1. Run the latest `supabase/schema.sql` (version 46 adds `tourney_watch`).
2. Edge Functions → New function `tourney`, paste `supabase/functions/tourney/index.ts`. **Verify JWT: off** (it checks callers itself). It uses the secrets the `alerts` and `notify` functions already have (`ALERTS_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`); nothing new to add.
3. SQL Editor, once (same URL and secret as the error alerts):
   ```sql
   select cron.schedule('floorcall-tourney', '*/5 * * * *', $$ select net.http_post('https://YOUR-PROJECT.supabase.co/functions/v1/tourney', '{"kind":"check"}'::jsonb, '{}'::jsonb, '{"x-alerts-secret":"YOUR ALERTS_SECRET","content-type":"application/json"}'::jsonb) $$);
   ```
   It only does work for tournaments happening today; on other days it returns at once.

Version 46 also needs the **notify** function redeployed (paste the new `supabase/functions/notify/index.ts`): families can now choose "Score after every set" (one lock-screen notification that updates through the match), and new coach notes and evaluations give the players and parents they're for a heads-up on their phone (the note itself stays behind sign-in).

It reads AES's public results pages only (the same data the AES site shows), caches each read for a minute, and never writes to AES. Only signed-in accounts can use it. If AES changes its format or turns the server away, coaches still have **Paste the schedule**. Before promoting it widely, ask AES (advancedeventsystems.com) whether they'd like us to use a partner feed instead.

## Plans and billing (built; off until 2027)

Everything is in place and tested; nobody can be charged until you turn it on. Plans are kept on the server (schema version 45): only Stripe, through the `billing-webhook` function, can give a team or a person a plan, and the app reads them from there. Families on a team with a plan are covered by it.

When you're ready (at least 30 days after emailing every account, as the Terms promise):
1. **Stripe**: make an account for the business (after the LLC and bank account). In Products, add the prices (each a recurring price): Team $149/year and $19/month; Club $99/year per team (quantity = teams); Player $4.99/month and $39/year; Trainer $9.99/month and $89/year. Turn on the Customer portal (Settings → Billing → Customer portal: allow cancel, update payment method, switch between a plan's monthly and yearly price). Optional: turn on Stripe Tax.
2. **Supabase secrets**: `STRIPE_SECRET_KEY` (the secret key, sk_live_…; never anywhere else), `STRIPE_PRICES` as one line of JSON, for example `{"team_year":"price_…","team_month":"price_…","club_year":"price_…","player_month":"price_…","player_year":"price_…","trainer_month":"price_…","trainer_year":"price_…"}`, and optionally `STRIPE_TAX` = `on`.
3. **Deploy** the `billing` function, and the `billing-webhook` function with **Verify JWT off**.
4. **Stripe → Developers → Webhooks → Add endpoint**: `https://<project>.supabase.co/functions/v1/billing-webhook`, events `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `checkout.session.completed`, `invoice.paid`. Copy its signing secret into the `STRIPE_WEBHOOK_SECRET` secret. Send a test event: it should answer 200.
5. Try it in test mode first (sk_test_ keys and test prices): buy a Team plan with card 4242 4242 4242 4242 from Settings → Plan, and check the plan shows up, then cancel it from Manage billing.
6. Set `BILLING = true` in `src/app/flags.ts`, bring back the Stripe line in the Privacy Policy if it was removed, and deploy.

## App stores

- **Google Play** ($25 once): play.google.com/console → create the app with package `com.getfloorcall.app`. Build the Android package at pwabuilder.com from `https://app.getfloorcall.com` (Package for stores → Android). Copy the signing key's SHA-256 fingerprint (PWABuilder shows it; Play Console → App integrity has the Play one) into `package.json` → `store.androidSha256`, release, and check `https://app.getfloorcall.com/.well-known/assetlinks.json` lists it. Upload the `.aab`.
- **Apple App Store** ($99 a year): developer.apple.com/programs. pwabuilder.com → Package for stores → iOS gives an Xcode project; it needs a Mac with Xcode to build and upload. Apple reviews every app and can turn down apps that are only a website in a wrapper, so the listing should lead with what the app does offline and with notifications.
