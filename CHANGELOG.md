# Changelog

## 2026-12-21 — Lock screen removed

- **The under-construction password gate is gone — the site is open to everyone.** The middleware no longer rewrites pages to the construction screen or closes the player API, and the whole unlock mechanism was removed: `lib/maintenance.ts` (the `ra_pass` one-time pass and `ra_bypass` 30-day cookies, the built-in password hash, the `LAUNCHED` flag), the `/api/maintenance` unlock route, the `/maintenance` construction page (including its replay-reel backdrop), Admin → "Lock this browser", and the tag-health "lock page" counter. The `MAINTENANCE` / `MAINTENANCE_PASSWORD` env vars no longer do anything. The middleware keeps its other job: the per-request CSP nonce and the admin analytics marker.

## 2026-11-26 — Street Clash: real announcer voice, TURBO, COMBO MODE, FINISHERS, cinematic camera, full mobile controls

- **Real announcer voice:** 52 recorded clips (`public/sfx/clash/*.mp3`, ~700 KB) replace the robotic browser speech. An energetic, arena-mastered announcer says "ROUND ONE / TWO / THREE…", "FINAL ROUND", "3 · 2 · 1 · FIGHT!", "K.O.!", "PERFECT!", "COMBO MODE!", "FINISH IT!", "OBLITERATED!", the combo ranks and more. Fighters shout their specials ("Dragon… BEAM!", "Energy bomb!"), with player 2's voice pitched lower. The clips are decoded into Web Audio when the fight screen opens, so they play instantly on phones. Big calls cut small ones off, and browser speech is only the fallback.
- **TURBO speed** (default; HUD toggle, saved per device): the fight runs at 1.42× (NORMAL 1.15×). Walking is quicker and eases in and out (no instant starts/stops), dashes are faster, and jumps are snappier (more gravity, same height).
- **COMBO MODE:** it starts on its own when a launcher (↓+HP) or a heavy counter-hit lands, or press COMBO for half a meter (Y key · L3/SELECT · COMBO button). For 3.6 s every button chains into every button, repeats included, and specials chain into specials and supers. Presses are **stacked** (up to 8) and fire one after another as each hit lands. The opponent is held and floats in the air, and you're pulled into range. Magenta screen pulse, timer bar and stack counter; "COMBO MODE · N HITS" at the end (+1 point per hit, max +20). The AI uses it too.
- **FINISHERS:** the match-winning K.O. leaves the loser dazed, with stars ("FINISH IT!"). Within 5 s enter **← → ← + HP** (Dragon Inferno: a pillar of fire, he burns to embers), **↓ ↑ + HK** (Sky Shatter: uppercut into the sky, he bursts like a firework) or **→ → ↓ + LP** (Thunder Crush: three lightning strikes). He shatters into blocks in his own colours (cartoon, no gore), then "OBLITERATED!" (+10). A cut-in caption and camera orbit play on both screens. Otherwise he just falls. The AI finishes you 75% of the time. Ordinary hits on the dazed fighter don't waste the window.
- **Cinematic fighting:** anime impact frames on supers, K.O.s, finishers and long combo enders. The camera smash-zooms and rolls into heavy, counter and knockdown hits. Speed lines on dashes, power-ups and supers, slow motion on a big combo's last hit, and ki afterimage trails on dashes.
- **Mobile = desktop:** the touch pad now has COMBO, THROW and quick-special buttons (🔥 fireball, 💣 energy bomb, 🐉 rising dragon, 🌪 whirlwind), plus BEAM/RUSH, DASH and BLOCK/BREAK. New keyboard keys: Y combo mode, N throw. Gamepad: L3/SELECT combo mode, R3 throw. The HUD buttons move to the top bar in landscape so nothing overlaps.
- Middleware now lets audio files (`mp3/m4a/ogg/wav`) through the lock like images and video.

## 2026-11-24 — Lock screen: password on every load

- **The owner now enters the password on every visit and every reload.** Correct password → movie intro → the game. Reload, or come back later, and the construction screen shows again. Before, one password unlocked that browser for 30 days.
- How it works: the password sets a one-time page pass (`ra_pass`, signed, 60 s) next to the bypass cookie. The middleware lets exactly one full page load through with it and then clears it. The bypass cookie still keeps the game's API and in-app navigation (Lobby → Admin console etc.) working while the page is open; it no longer opens pages on its own.
- Everyone else still sees only the construction screen. Admin → "Lock this browser" clears both cookies.

## 2026-11-24 — Movie intro plays on every load

- The movie intro now plays every time the homepage loads, reloads included, not just once per visit. Skip still ends it straight away.

## 2026-11-24 — Movie intro on phones: animated WebP reel

- **Phones now get the gameplay reel as an animated WebP image** (`public/intro/reel-port.webp` 382 KB at 396×704, `reel-land.webp` 522 KB, 12 fps), not a video. Images animate on every phone with no autoplay rules, no Low Power Mode pause and no tap needed. It downloads during the opening flare and starts on its first frame at the first cut (a fresh blob URL each time). Computers keep the MP4.
- **Reduce Motion no longer skips the gameplay:** phones with Reduce Motion on get the full intro (clips, titles, logo) minus the shake, zooms, flashes and grain. Before, they only saw a 2-second logo fade.
- The still frames remain under everything as the last fallback.

## 2026-11-24 — Movie intro: one pre-cut reel + still frames (reliable on phones)

- **One video instead of four:** the four gameplay cuts are now pre-edited into a single ~4.7 s reel per orientation (`public/intro/reel-port.mp4` 276 KB, `reel-land.mp4` 376 KB; H.264 Main, faststart, a keyframe on every cut). A phone only loads and decodes one small video. It starts (muted, inline) the moment the intro opens and waits on frame 0 until the cuts begin.
- **Still frame under every cut** (`public/intro/cut0-3-{port,land}.jpg`, ~15–40 KB each): each cut shows its gameplay frame instantly with the zoom move. The video only fades in on top once it's really drawing frames and matches the cut on screen.
- **Slow data:** if the reel starts late it jumps ahead to catch up, and while it's out of step the still frames show, so the footage always matches the title.
- **Video refused** (Low Power Mode, data saver, blocked): the whole intro still plays with the still frames.
- Tested on phone sizes: normal, video blocked, and a throttled 3G connection.

## 2026-11-24 — Movie intro: made for phones

- **Clips load up front:** phones (iPhone especially) ignore "preload", so each gameplay clip is now loaded when the intro opens and parked on its starting frame. Cuts start instantly instead of flashing black.
- **iPhone rules:** clips are muted and play inline (with the `muted` / `playsinline` attributes iOS checks). The clip layer is faded in rather than hidden, because Safari won't start a video it thinks is hidden. Each clip seeks only after it has loaded (earlier seeks are ignored on iOS). The previous clip pauses after each cut, so a phone never runs more than two decoders.
- **Low Power Mode / data saver:** every clip has a poster frame, so if the phone refuses to play video the cut still shows the gameplay shot with the zoom move. It retries as soon as the clip can play.
- **Sound:** the first touch anywhere turns the intro sound on (phones block sound until you tap). The "Sound on" button is still there.
- **Screen fit:** full-height on phones with dynamic browser bars (`100dvh`), and no native video play buttons.
- Tested on phone sizes in portrait and landscape, and with autoplay blocked.

## 2026-11-24 — Movie intro on the plain homepage

- The movie intro now plays when the site is opened at **rivalarcade.vercel.app**, with no `?intro=1` needed. It plays once per visit (a new tab or a fresh open); a reload in the same tab doesn't replay it, and Skip still works.
- Unlocking the construction screen goes straight to the plain homepage and the intro plays there. `?intro=1` still forces it and is tidied out of the address bar.

## 2026-11-24 — Street Clash: big combos, Dragon Beam, Energy Bomb, announcer, old-school look

- **Bigger combos:** chains now **loop**: a heavy (HP/HK) that connects rolls back into a light twice per combo (LP LK HP HK → LP LK HP HK → …). One **special cancel** per combo (special → a different special → super). Launchers juggle longer, and knockdowns near the wall **wall-bounce** back into range. Damage scaling is gentler (floors at 28%) so 20- and 30-hit combos still hurt, and supers keep at least 75% of their damage.
- **Multiple combos:** combos landed back to back (within ~3 s, without getting hit) build a **combo streak**: DOUBLE COMBO, TRIPLE COMBO, … with +2 per extra combo (max +10). Combo bonus cap raised from +15 to +40.
- **Combo animation:** the hit counter pops on every hit and heats up from gold to red to violet. Rank words slide in as it climbs (NICE → GREAT → AWESOME → INCREDIBLE → UNSTOPPABLE → LEGENDARY → GODLIKE), and the announcer calls them out.
- **DRAGON BEAM (new super):** ↓↘→ ↓↘→ + P, or the BEAM button / O key. Cup the hands and charge, then a screen-wide energy beam hits about 10 times and ends in a big final blast. RUSH STORM moved to ↓↘→ ↓↘→ + K (RUSH button / P key).
- **Super cut-ins:** every super flashes a diagonal caption band with the move's name, kanji and speed lines that sweeps in and vanishes.
- **ENERGY BOMB replaces Chain Hook** (← ↓ → + P): charge a ball of energy overhead and lob it in an arc. It explodes on contact or on the floor with an area blast and a knockdown.
- **Announcer voice:** "ROUND ONE / FINAL ROUND", **3 · 2 · 1 · FIGHT!**, "K.O.", "PERFECT", "TIME", "YOU WIN / YOU LOSE", "Here comes a new challenger!", combo ranks and fighter shouts on specials. It uses the device's speech voice tuned low, with a synthesised arcade sting under the big calls. Big arcade text slams in for each call. It respects mute and the SFX volume.
- **Old-school touch:** a classic VS splash before every fight, yellow-on-red life bars with a KO badge over the timer, V victory medals, a SUPER/MAX meter, starburst hit sparks, scanlines in the 2D camera, a FIRST ATTACK bonus (+1), and **DIZZY** (pile on damage fast and he sees stars and birds; mash to recover; +2).
- **Stances & animation:** three fighting styles (karate for you; arcade foes rotate karate / boxer / kung-fu). Each has its own stance, bounce, walk cycle, pre-fight ritual and win pose. Punches now turn the hips and shoulders through, snap the arm out with a stretch and a light streak, and keep the other fist guarding. Fists are chunkier. Heads snap back on hits.
- **Performance:** the crowd is two instanced meshes (2 draw calls instead of 72), particle bursts no longer allocate every frame, and the pose blend no longer builds arrays per frame. High-quality devices get a sharper 2048 shadow map.
- Live 1v1 stays in sync: bombs, the beam, dizzy and combo streaks are mirrored to the guest. The versus test now waits for FIGHT! before swinging.

## 2026-11-23 — Analytics: clearer "API turned off" message

- When the Google Analytics Data API is disabled in the service account's Cloud project, Admin → Analytics now says exactly that and gives an **Enable the Google Analytics Data API** button that opens the right project. Before, it showed the generic "no access to this property" message.

## 2026-11-22 — Google Analytics: proof it's working

- **Live tag check:** every visitor's browser now reports once per session, about 8 seconds after loading any page (including the under-construction page). It reports whether Google's tag (`G-546HXFX1TY`) loaded and whether data went out to Google Analytics. Admin → Analytics shows "Is the tag working?" with a clear status (WORKING / LOADED · NO DATA YET / BLOCKED / WAITING FOR VISITS), the share of visits that loaded the tag and sent data, the number blocked (usually ad blockers), how many were on the lock page, and a 24-hour chart. No personal data is sent.
- **Tag:** Google's snippet, unchanged, in `<head>`, exactly one Google tag per page. A preconnect to googletagmanager.com speeds it up, and the security policy allows all Google tag domains.

## 2026-11-22 — Google tag installed exactly as Google issues it

- **Exact snippet:** the site now uses Google's current snippet: `gtm.js?id=G-546HXFX1TY` plus the `dataLayer` and `gtag('js')` lines, in `<head>`. Google's 2026 change makes every Google tag snippet load `gtm.js`, and the container initialises itself, so the extra `gtag('config')` lines are gone. The older `/gtag/js` path is no longer supported for containers.
- **One Google tag per page:** Google Ads `AW-992993721` is no longer loaded as a second tag. To send Ads data, link it as a destination of the `G-546HXFX1TY` Google tag in Google's tag settings. The Ads tag only loads on its own if no GA ID is set.
- In-app events (`page_view` for screens, `game_start`, `game_end`, `login`, `purchase`) still go through `gtag()`.

## 2026-11-22 — Google Analytics on: G-546HXFX1TY

- GA4 measurement ID `G-546HXFX1TY` is now built in, the same way as the Google Ads tag `AW-992993721`. Every player page, including the under-construction page, sends page views and events to Google Analytics.
- It's loaded through `gtag/js` with `config`. The `gtm.js` URL in the original snippet only works for Tag Manager `GTM-` containers.
- Override the ID with `GA_MEASUREMENT_ID` or in Admin → Analytics → Setup. Clearing it there switches GA off.

## 2026-11-22 — Google Analytics + Google Ads, Analytics console, AI item creator fixes

**Google tag (Analytics 4 + Ads)**
- **Where it loads:** the Google tag is on every player page, including the under-construction page. It loads with the page's security nonce, and the security policy now allows Google Analytics and Google Ads.
- **Google Ads:** `AW-992993721` is on by default. Change it with `GOOGLE_ADS_ID` or in Admin → Analytics → Setup; clearing it switches Ads off.
- **GA4:** turns on as soon as a measurement ID is set with `GA_MEASUREMENT_ID` or in Admin → Analytics → Setup.
- **Events sent:**
  - `page_view` for each in-app screen (`/play`, `/leagues/…`, `/shop`…)
  - `game_start` and `game_end` (game, mode, score)
  - `login`, and `purchase` for coin packs
  - the opaque account id as `user_id`, never phone numbers or names
- The admin console itself is not tracked.

**Admin → Analytics (new page)**
- **Realtime:** GA active users in the last 30 minutes, per-minute bars, and live countries, pages and events, refreshing every 20 seconds. These sit next to the app's own live numbers: online now, signed in, playing, by game and by country.
- **Traffic report** (Today, 7, 28 or 90 days): users, new users, sessions, page views, engagement, events, users per day, top pages, sources, countries, devices and top events.
- **Setup card (owner only):** measurement ID, property ID, Google Ads ID, and a service-account JSON key for the GA Data API. The key is stored server-side, is write-only and is never shown again. Environment variables `GA_PROPERTY_ID` and `GA_SERVICE_ACCOUNT` also work. Clear errors explain what to fix (key rejected, no property access, wrong property ID, quota).

**Fix:** Live players and Analytics no longer crash when a visitor's country can't be detected.

**AI item creator fixes**
- **Key handling:** keys are cleaned (spaces, quotes, "Bearer ") and recognised by prefix (`sk-ant-` Claude, `sk-` OpenAI, `AIza` Gemini). A key filed under the wrong variable name now still works. `CLAUDE_API_KEY` and `GOOGLE_AI_API_KEY` are accepted, and OpenAI is a new provider.
- **Fallbacks:** if a model isn't available on your account, the studio falls back through Claude Opus 5.5, Sonnet 5.5, Sonnet 4.5 and 3.7 Sonnet (and similar lists for OpenAI and Gemini). If a model rejects the temperature setting, it retries without it. If one provider fails, it tries the next.
- **"Test AI connection" button:** shows which keys were found, which provider and model answered, and, if it fails, the provider's exact error with a plain fix (rejected key, no credit, no access, rate-limited, unknown model).
- **When the AI fails:** the studio shows a red banner with the reason instead of quietly switching to the built-in designer. Everything you stated is still built exactly.

## 2026-11-22 — Strike Bowling: pick up, spin up, multi-cam, clearer lanes

- **Clearer lighting:** the disco effects are toned down (softer bloom, dimmer spotlights and beams, lighter haze, fewer floor dots). White house lights now run down the lane, and a soft light follows the ball, so the lane, pins and ball always read clearly.
- **Pick up the ball:** after each roll the ball pops up on a glowing pad at your stance. Tap it to pick it up, and it lifts into your hand.
- **Spin by rubbing the ball:** while holding it, slide across the ball to spin it up. Strokes in the spin's direction add momentum and strokes against it only brake. So rubbing back and forth winds it up, and separate swipes the other way reverse it. Faster rubbing builds more spin, and the momentum slowly fades if you stop. The spin buttons are gone: your hook is whatever momentum you've built up when you flick.
- **Spin animation:** the ball spins in your hand at the speed you've built, with glowing rev rings and swirling wind streaks that grow with the momentum. The wind carries on while the ball rolls.
- **Multi-cam (🎥 button, remembered):**
  - **AUTO** (default) cuts from chase cam, to side tracking, to a pins-eye view from behind the rack, to the pin deck, with a slow-motion pocket cam on strikes.
  - Or pin one view: BOWLER, CHASE, SIDE, OVERHEAD or BALL CAM.
  - After each ball the camera holds on the pins to show what's left.
- **Hints:** "TAP THE BALL TO PICK IT UP" with a pulsing tap target, then an animated finger that rubs the ball and flicks up along your curve. The spin meter shows your momentum (for example "◀ HOOK LEFT 2.7").
- **Controls:** drag on the lane (not the ball) to line up or step back. A slow upward drag steps forward.

## 2026-11-22 — Strike Bowling, the disco lanes upgrade

**Controls**
- **More room on the approach:** drag sideways to pick your board and drag down to step back. A longer run-up adds up to +15% speed (shown as POWER). Touch the ball itself to place it anywhere. Drag up slowly to step forward again.
- **Spin you control:** twirl your finger in circles to spin the ball. Each circle adds a step of hook; clockwise hooks right and anticlockwise hooks left. A spin dial (⟲ ⟳) does the same. The ball visibly twirls with a glowing rev ring, and bending the end of your swipe still adds hook.
- **Bowling:** a quick flick up bowls, even when it starts on the ball. The swipe's direction aims and its speed is the ball speed.

**Hints**
- An animated ghost finger draws the swipe, curving for the spin you picked.
- Your own swipe leaves a glowing neon trail.
- A gold aim line runs to the arrows, and a faint cyan line shows how your spin will bend the ball on this match's oil.

**Strategy (skill, no luck)**
- **Oil patterns:** short, house shot or long, set by the match seed so everyone gets the same one. The hook only starts once the ball leaves the oil, so each pattern needs a different line.
- **Speed vs hook:** faster balls hook less and slower balls hook more. Your run-up adds speed.
- **Entry angle:** shown after each ball; 4–6° into the pocket carries strikes.
- **Splits:** named (for example "7-10") with a +3 bonus for converting one.
- **Physics:** now runs on a fixed 240 Hz step, so the same throw always gives the same result, even in slow motion.

**Show**
- A disco ball, sweeping coloured spotlights with visible fog beams, fog lights on the pin deck, drifting haze, moving disco dots on the lane, and chase lights along the gutters that follow the ball.
- **Strikes:** fireworks, sparkler fountains, party-mode lights, and a slow-motion pin-cam when a first ball heads into the pocket.
- **Huge animated texts:** STRIKE!, DOUBLE!, TURKEY!, HAMBONE!, N-BAGGER!, SPARE!, WHAT A PICKUP!, SPLIT!, SO CLOSE!, NICE!, GOOD JOB!, GUTTER!
- A neon RIVAL ARCADE sign with the gold crest above the pins.
- **Scoreboard:** an overhead lane monitor and an on-screen scorecard, both with real ten-pin scoring (X / – marks and running totals up to 300).

**Ball**
- A detailed resin coverstock: marbled swirl, flecks, the engraved RA crest and "RIVAL · 15 LB", finger and thumb holes with coloured inserts, a clearcoat shine and a contact shadow.

**Ball locker (premium, cosmetic only)**
- Eight finishes: Signature (your shirt colour) and Pearl Storm are free. The rest are earned by bowling:
  - Galaxy: bowl 3 games
  - Inferno: 10 strikes
  - Venom: 15 spares
  - Chrome Royale: a 120+ game
  - Holo Prism: a turkey
  - Gold Crown: a 200 game
- Unlocks are announced at the end of a game.

**Scoring:** 1 per pin · spare +2 · strike +3 · split pick-up +3 · turkey +5. A perfect game is 176 points.

**Tests:** new `tests/e2e-bowling.cjs` covers the controls, spin, step-back, a real flick, a full game with standard scoring up to a 300, and the locker. It's part of `npm run test:e2e`.

## 2026-11-22 — New cover art for the ten newer games

The ten newer games' lobby tiles were redrawn to match the originals. Each now has its own cartoon mascot, a layered scene with lighting, and a colour scheme of its own, so no two tiles look alike:

- **Sky Stack:** bright daytime sky, a crane, and a hard-hat block cheering on top of the tower.
- **Axe Spin:** moonlit pine forest with fireflies, and a log target wincing as axes thud in.
- **Beat Tiles:** hot pink and cyan concert stage, an equalizer, and a tile dancing in headphones.
- **Slice Storm:** rice-paper dojo with an ink-brush circle, and a shocked watermelon sliced in two.
- **Prism Hop:** teal galaxy, and a star-ball leaping between rainbow rings.
- **Street Clash:** red-versus-blue comic split with a VS burst, and two fighters trading a flying kick.
- **Duck Blast:** sunrise marsh, and a mallard in sunglasses flying past the crosshair.
- **Gunner Rush:** desert war zone, a headband hero blasting a mech, with a missile and explosion.
- **Strike Bowling:** retro teal alley with a neon STRIKE! sign, and a red ball smashing scared pins.
- **Penalty Kick:** floodlit night stadium with confetti, and a football curling into the top corner past a diving keeper.

## 2026-11-22 — Movie intro

- **Cinematic intro after the lock screen:** unlocking with the admin password now plays a short movie-style open before the app (about 10 seconds):
  - letterbox bars and film grain
  - a light flare with "A RivalArcade Original"
  - fast flash-cuts of real Gunner Rush, Street Clash, Neon Dash and Dunk Rush gameplay, with big titles (17 Games · 1v1 Duels · Live Cups · One Rank)
  - a riser into the logo slam: shockwave rings, sparks, a gold light sweep and camera shake
  - "RIVAL ARCADE · Skill · Not · Luck", which then zooms through into the app
- **Sound:** synthesised in the browser (booms, riser, whooshes and a shimmer chord), so no audio files load. If the browser blocks sound, a "Sound on" button appears.
- **When it plays:** after the admin unlock, once on a player's first visit after launch, and any time at `/?intro=1`. **Skip** is always available. People with reduced motion get a short logo fade instead.
- **Fix:** the gold RivalArcade crest no longer loses its gold when another copy of the logo (such as the loading splash) is removed.

## 2026-11-22 — AI item studio builds exactly what you ask for

- **New request reader:** every request is read into exact settings before anything is designed:
  - the garment, mapped to its matching 3D shapes ("high-tops" gives the high-top models, "hoodie" gives the hoodies)
  - each colour and where it goes ("gold trim", "neon green laces that glow", "cyan glow", "olive camo"), with light, dark and neon shades and hex codes
  - the print, finish, glow or no glow, rarity, price (a price on its own picks the matching rarity), name ("call it …"), collection ("for the Winter drop") and how many to make
- **Locked to the request:** whatever the AI returns is checked and corrected, so a wrong colour, shape, print, finish or rarity can't slip through. The AI no longer adds glow, themes or prints you didn't ask for. If several items are made, they all keep your details and vary only what you left open.
- **Stricter AI:** the AI prompt now demands exact adherence, randomness is turned down, and the default models are upgraded (Claude Opus 5.5, Gemini 2.5 Pro).
- **Built-in designer rebuilt:** without an AI key, it builds from the same reader. Names come from your own words ("Black Flame Hoodie"), descriptions state exactly what the item is, and there are no surprise metallic finishes.
- **Refining changes only what you say:** "add stripes" changes only the print. "Make the trim gold" changes only the accent. "Call it Night Shift" no longer darkens the item, and words like "darker" or "priced" no longer trigger themes.
- **The studio shows its reading:** "Built exactly as asked" lists everything it read from your request. It also says plainly when something can't be done as written, such as a price outside the rarity's range, or trim and print sharing one accent colour.

## 2026-11-22 — Gameplay replays behind the construction screen

- The under-construction screen now plays big, GIF-style gameplay replays in the background: Gunner Rush, Street Clash, Neon Dash, Duck Blast, Dunk Rush and Strike Bowling, each fading into the next on a loop.
- Wide screens get landscape clips and phones get portrait ones (about 2 MB in total, loaded one clip at a time). People who turn off motion see still frames slowly crossfading instead.
- The clips are dimmed and vignetted so the text stays readable, with a small "Replay · game name" tag on wider screens.
- To refresh the clips: run `node tests/record-replays.cjs` twice against a local test build, once with `W=960 H=540 TAG=land` and once with `W=540 H=960 TAG=port`. Then run `bash scripts/encode-replays.sh`.

## 2026-11-21 — AI item studio: refine until you love it

- **Workbench:** open any AI draft and keep iterating. Type what to change ("darker red with gold trim, add flames, call it Dragon Fang") or tap a quick tweak (Darker, Brighter, More glow, Add flames, Chrome finish, Holographic, Different shape, New colours, Rarer, Cheaper …). Each change re-renders the real 3D item and the chat lists exactly what changed.
- **Versions:** every change is a new version with a thumbnail. Undo / redo, or tap any version to go back to it. "Start over" re-designs from the same brief without losing history.
- **Hand edits:** name, description, rarity, price, shape, print, finish, colours, collection and limited-time sale length are all editable alongside the AI.
- **Publish, then keep going:** publish any version to the shop. Refine a live item further and press **Update shop to vN** to push the new version to every open app.
- Drafts and their versions are saved in your browser, so you can close the console and come back.
- Asking for a price outside the rarity's range now explains the range instead of silently clamping; "More glow" on an already-glowing item turns the glow up.

## 2026-11-21 — Site locked until launch + new under-construction screen

- **Locked:** in production the whole site shows the under-construction screen and the game API stays closed until launch. Setting `MAINTENANCE=off` in Vercel no longer opens it. Launch = set `LAUNCHED = true` in `lib/maintenance.ts` and redeploy. The owner password still unlocks your own browser for 30 days, and the new **Admin → Lock this browser** button locks it again.
- **New construction screen:**
  - arcade-night sky and a moving neon grid floor
  - scrolling caution tape ("UNDER CONSTRUCTION · RIVALARCADE · COMING SOON")
  - the RivalArcade shield behind a gold padlock, with a swinging work-light hammer
  - an animated "Building the arena" progress bar with milestones (games ✓, leagues ✓, store ✓, launch …)
  - a scrolling strip of locked game cabinets
  - what's coming: live 1v1s, cups and knockouts, crews and gear
- It works on phones and desktop and honours reduced motion. Admin access is still at the bottom.

## 2026-11-21 — Admin: Live players (kick, suspend, message), player directory, AI item studio

- **Live players** (new Admin page, owners + moderators): everyone with the app open right now, signed-in players and guests, refreshed every 5 s.
  - **Per player:** name, level and rating; what they're doing (screen, or game + mode + live 1v1 opponent); country, region and city; connection latency in ms (colour-coded); device and browser; session length; and the IP with its last part hidden.
  - **Totals:** online, signed in, guests, in a game, average latency and countries, plus "playing now" per game and "where they are" per country (tap to filter). Search, filters, sort (latest, name, worst latency, longest session, country), pause, and CSV export.
  - **Message:** a note from the team pops up on the player's screen.
  - **Kick:** disconnects every open session (any game in progress ends) with a full-screen notice and the reason.
  - **Suspend:** 1 hour, 24 hours, 7 days, 30 days or until restored. It kicks them from every device, they see an "Account suspended" screen with the reason and end time, timed suspensions lift themselves, and admins can't be kicked or suspended.
  - Kicks and messages ride the presence heartbeat, so they land within ~30 s, even if the player closed the app and comes straight back. Every action is in the audit log.
- **Players** now opens on a directory of every registered player, 50 a page: sort by last active, newest, top rated, level or most matches. It shows country (and city), level, rating, record, last active (or what they're doing if online), online status with latency, and suspended status, with CSV export. A player's page shows their live session (game, location, latency, device) or where they were last seen, with Message / Kick / Suspend.
- **AI item studio** (new Admin page, owners):
  - **Brief:** describe an item, then optionally pick the slot, rarity, how many (1–6) and a collection.
  - **Engine:** the server designs drafts with Claude (`ANTHROPIC_API_KEY`) or Gemini (`GEMINI_API_KEY`), or with a built-in designer that reads the brief for the garment, colours, theme, print, finish and rarity.
  - **Drafts:** each draft has a name, description, base 3D shape, main / accent / glow colours, print, finish, rarity and a price inside the rarity band. Every AI answer is validated before you see it.
  - **Preview and edit:** drafts render with the game's real 3D item renderer, and you can change any field and re-render. "More like this" makes variations.
  - **Publish:** saves the item to the catalog database, uploads its rendered product image, and adds it to New Arrivals (optionally on sale for 1, 3, 7 or 30 days). "Publish all" does a whole drop at once.
- **Catalog items** made in Admin can now carry an accent colour, glow colour, print, finish and palette, so new items can really differ from the shape they're built on.
- **Store sync:** every open app now picks up published or edited items within ~30 s and the shop updates without a reload. Before, it took up to 5 minutes and the shop needed reopening.
- Dashboard: "Online now" opens Live players.

## 2026-11-19 — Gunner Rush: more skill, harder missions, sharper graphics

- **Skill-based aiming:** the gun still aims up and down for you, but it now only locks on to enemies in (or near) your lane. Side-step to line up your shot. A yellow ▼ marks your current lock. Drones, jetpack troopers and bosses lock from a bit further off, and the war suit's lock is wider.
- **Knife:** up close, FIRE becomes a knife slash that drops any trooper in one hit, riot shields included (+1 bonus).
- **Combos:** kills within 3 seconds chain. A counter shows on the HUD, 5+ is ON FIRE (double points), and getting hit breaks the chain.
- **Mission grade** replaces the old no-hit bonus. Each boss kill ends the mission with a grade from hits taken, accuracy and time: S +6, A +4, B +2. The banner shows your accuracy and time.
- **Harder:**
  - Squads now flank from behind from mission 2 (a ⚠ BEHIND! warning comes first, and they need a moment to walk in).
  - Telegraphs shorten each mission (down to about 70%), and enemy bullets are faster.
  - Rifle squads are larger, and bosses have about 20% more health.
  - The war suit has 6 armour pips (was 8) and 16 missiles (was 24).
  - Hearts and shields drop less often.
- **Graphics:**
  - **Enemies:** camouflage uniforms (blotch camo in the wild, digital camo in the city and docks), shoulder pads, chest straps, knee pads, boots, gloves and radio antennas. Troopers and drones flash when hit.
  - **Mechs:** the war suit has a sloped front plate, hazard-striped skirts, headlights, exhausts, an antenna, leg pistons, knee caps and "01" unit numbers. Tanks have exhausts, stowage boxes, smoke launchers and hazard stripes. Every boss has a pulsing red weak-point core.
  - **Weapons:** a distinct model in your hand for each weapon: pistol, heavy machine gun (shroud and drum), rocket tube with warhead, flamethrower with tank and pilot light, pump shotgun, and a laser rifle with glowing coils. Star-shaped muzzle flashes, ejected brass casings and glowing tracers.
  - **Explosions:** fireballs that burn from yellow to red, a shock ring and rising smoke puffs, on top of the sparks.
  - **World:** a mid-distance layer for each zone (dunes and watchtowers, jungle canopy, pine ridges, rock spires, warehouses, mid-rise blocks), drifting clouds tinted per zone (ash over the volcano), a sun or moon, horizon haze, and ground detail across the lane: pebbles, grass tufts, snow lumps, glowing lava rocks, debris, and rocks along the cliff edge.

## 2026-11-19 — Gunner Rush: war suit, weapon power-ups, new enemies, four bosses, six war zones

- **WAR SUIT:** a two-legged mech is parked in every mission (look for the glowing marker). Walk into it to climb in:
  - Armour bar (8 pips) instead of losing hearts. When it runs out the suit blows up and throws you clear.
  - **Vulcan cannon** on FIRE (spinning gatling barrels, aims with you). **Homing missiles** on the BOMB button, two per press.
  - Higher jump plus a **hover**: hold JUMP on the way down.
  - **Stomp:** land on troops to crush them.
  - **EJECT** button (keyboard E, gamepad Y) leaves it parked so you can climb back in. Walking into a second suit while you're in one repairs yours.
- **Weapon power-ups** from crates and hostages: **H** heavy machine gun, **R** homing rocket launcher (blast damage), **F** flame shot (short range, burns through groups), **S** shotgun (5-pellet spread), **L** laser (pierces everything in a line). Ammo shows on the HUD, and grabbing the same letter again adds ammo. Support drops: **B** +3 bombs (or +8 missiles in the suit), **♥** heart, **◎** shield bubble (blocks one hit; in the suit it repairs armour).
- **New enemy types** that arrive as the missions go on:
  - **Grenadiers** lob grenades onto a red ring.
  - **Riot shields** block bullets from the front. Jump over and shoot their backs (they turn slowly), or use rockets, flame, laser, bombs or the suit.
  - **Rocket troopers** kneel and fire rockets you can shoot out of the air.
  - **Jetpack troopers** hover above and shoot down at you.
  - Plus riflemen, drones and tanks. There are more enemies per wave each mission, and they move and fire faster.
- **Four bosses** in rotation, each with its own telegraphed attacks and a health bar with its name:
  - **IRON BEHEMOTH** (twin-barrel tank): shell lobs and a machine-gun lane sweep, plus missiles from mission 5.
  - **SKY REAPER** (gunship): bombing runs down your lane, lock-on missiles and lane sweeps.
  - **FROST TITAN** (assault walker): stomp shockwaves you must jump, missile volleys, shell lobs and lane sweeps.
  - **MAGMA CRAB**: low claw-beam sweeps, shell lobs and claw-slam shockwaves.
  - Bosses get tougher every mission.
- **Six war zones** in rotation: DESERT → JUNGLE → SNOW → **VOLCANO** (lava pools, glowing cracks and strata, dead trees, erupting peaks, rising embers) → **HARBOR** (stacked shipping containers, dock cranes, bollards, sea and ships) → NIGHT CITY (rain). Snow falls in the snow zone and dust blows in the desert. Each zone has its own terrain style (the volcano is rougher, the harbor flatter with more catwalks). Only the current zone's horizon shows.
- **Still fair:** every new attack warns first. Grenades and bombing runs show red rings, missiles show a red lock-on reticle around you before launch, a boss raises its leg or claws and marks the ground before a shockwave, and lane sweeps light the lane. Enemy rockets can be shot down.
- Score: enemy 1, elite troopers 2, tank +5, hostage +3, rocket shot down 1, boss +10 (more on later missions), mission without a hit +3.

## 2026-11-19 — Gunner Rush: side-stepping, hills and catwalks, four war zones, fair enemy fire

- **Side-step:** the left stick now runs ◀ ▶ *and* steps ▲ ▼ into and out of the screen (keyboard W/S). The lane has real depth: enemies, crates, hostages and tanks stand at different depths, and your gun auto-aims across lanes, up and down.
- **Terrain that goes up and down:** every stage has ramps, cliffs you jump up, drops, and stacked catwalk ledges at the back of the lane (two tiers high in places). Stand in the back lanes to land on a catwalk; step forward to drop off. Snipers, hostages and supply crates sit up on some of them. The camera rides up and down with you. Bullets stop at the ground and cliff faces.
- **Four war zones** that cycle stage by stage: DESERT → JUNGLE → SNOW → NIGHT CITY (lit skyscrapers, stars), each with its own sky, ground, cliff strata, scenery, distant layer, lighting and enemy uniforms. The sky and light fade across when a stage changes.
- **Enemy graphics:** soldiers have helmets with glowing goggles, vests, pouches, belts, backpacks, boots, walk cycles and both arms on a rifle that tilts to aim at you. Drones are quadcopters with spinning see-through rotors, a red eye, landing skids and an underslung bomb. Tanks have tracks with turning road wheels, a sloped front, a hexagonal turret that elevates its barrel, a commander in the hatch and an antenna, and they tilt with the slope; damaged tanks smoke. The boss has twin barrels, armour skirts with a red stripe, warning lamps and a machine-gun turret.
- **Impossible-to-dodge shots fixed:**
  - Every attack is telegraphed: rifles glow before they fire, tank barrels glow and a red ring marks where the shell will land, a drone's shadow turns red before it drops, and the boss lights up the lane its machine gun will rake. (The old boss burst covered every height at once; that's gone.)
  - Enemy bullets fly in a straight line to where you *were*, a little slower, with a glowing tracer. Side-step or jump and they miss.
  - No enemy fires in its first moment on screen, there's a cap on enemy shots in the air (3 + stage, max 8) and a short gap between any two shots.
  - A hit clears the enemy fire around you and gives a slightly longer blink, so one mistake never chains into another.
  - Hits are checked along each bullet's path, so nothing skips through you (or your bullets through a target) on a slow frame.
- **Controls:** translucent stick on the left; JUMP, BOMB and a big FIRE on the right, all usable at the same time. Gamepad: stick/d-pad, A jump, X/RT fire, B/RB bomb.

## 2026-11-19 — Street Clash: 360° camera, faster and snappier, better controls on every screen

- **Camera:** tap 🎥 to switch between three modes.
  - **3D** (default): a slowly drifting angled camera that gives the fight real depth.
  - **360°**: drag the empty screen to orbit all the way round. Props that would block the view hide themselves, and the stick's left and right flip so they still match the screen when you're on the far side.
  - **2D**: the classic flat side view.
  - Supers swing the camera a full circle round the fight, and K.O.s get a slow-motion half orbit.
- **More 3D feel:** soft contact shadows under the fighters, a rim light from behind, floating dust in the air, crowds on both sides of the arena, and backdrops all round.
- **Movement:**
  - Every punch and kick dashes forward into the strike.
  - **Double jump:** press ↑ again in the air.
  - **DASH button** on the ground (back + DASH backdashes), and an **air dash**. Double-tapping → still dashes.
  - The game runs about 15% faster: quicker walking and jumps, heavier gravity. The round timer stays in real seconds.
- **Animation:** attacks wind up before they strike and snap out faster. Hits flash the fighter white and squash them for a moment. Kicks leave crescent swoosh arcs.
- **Controls on every screen:** several buttons can be pressed at once with the stick (pointer capture per finger), and long-press menus, tap highlights and double-tap zoom are switched off. The controls scale with the screen (small phones, big phones, tablets, landscape) and respect notch safe areas. **Gamepads** work too: stick or d-pad to move, X LP, Y HP, A LK, B HK, LB/LT block, RB dash, RT super.
- **Move list** opens automatically when a game starts. It's see-through and taps pass through it, and it closes when the first round's FIGHT! begins.
- **Speed and loading:**
  - Stages are built only when they're first used.
  - Stage props no longer cast shadows; only the fighters do, so the shadow pass is much cheaper.
  - A game's code starts downloading as soon as you tap its tile.

## 2026-11-19 — Street Clash: live 1v1 vs real people, endless Arcade, technical fighting

**Live 1v1, real people only**
- A Street Clash 1v1 is now a real-time fight between two people.
- **Find opponent** queues you until another real player searches (no bots). Live rooms also work: create a Street Clash room (always 2 players) and send your friend the code.
- The two phones connect directly (WebRTC). If a strict network blocks a direct connection, the game server relays the fight.
- The host's device runs the fight and the other phone sends its controls, so both screens show the same fight.
- First to 2 rounds; when it's level after two, the deciding round is the Thanksgiving tiebreaker. The winner gets **+100**.
- If the opponent leaves, disconnects or never shows up, you win by forfeit.
- Async 1v1s, Quick Match and friend challenges are off for Street Clash.

**Arcade mode**
- Practice, arenas and cups play the endless Arcade: an endless ladder of fighters, each tougher. Score as high as you can; one lost match ends the run.

**Technical fighting system**
- **Controls:** a smaller, translucent 8-way stick whose directions light up, plus **LP / HP / LK / HK** in an arcade arc with **BLOCK** at the thumb.
- **Chains:** light to heavy (LP → LK → HP → HK), then cancel into specials and the super. Crouching HP is a **launcher**; press ↑ to jump after them for an **air combo** (juggles).
- **Specials** use Street Fighter- and Mortal Kombat-style motions. A special done with a motion scores +1.
  - Ki Fireball ↓↘→+P (LP slow, HP fast)
  - Rising Dragon →↓↘+P
  - Whirlwind ↓↙←+K (3 or 5 hits)
  - **Chain Hook ←↓→+P** (pulls the opponent in)
  - Rocket Fist ←→+HP
  - Shadow Step ↓←+P (teleports behind the opponent)
  - Slide ↓→+K
  - RUSH STORM super ↓↘→↓↘→+P
- **Throw:** LP+LK.
- **Ways to stop or reverse a combo:**
  - **PARRY:** tap → as a hit lands. No damage, and it leaves the attacker open.
  - **BREAKER:** press BLOCK while being comboed (half meter). The BLOCK button turns into a red BREAK button when you can.
  - **REVERSAL:** → + attack while blocking (quarter meter).
- Arcade opponents parry, break and reverse more often as the levels go up.
- **Scoring:** parry, breaker and reversal are worth +2 each. Combo bonus is +(hits − 2), up to +15.
- A **MOVES** button opens the full move list.

**Comic hit effects**
- Japanese manga sound-effect lettering (ドカッ! バキッ! 必殺! 超必殺!! 連撃! 見切り! 破!) with comic starbursts, halftone dots and speed lines. Emoji damage numbers (💥 -9, 🔥 -12, ⚡ COUNTER) pop, then fade away.

**Stages**
- Picked at random for each match: Rival St., Sakura Dojo, Neon Arcade, Skyline Roof and Sunset Pier, plus the Harvest Fest tiebreaker.
- **Every stage shows the RivalArcade logo.**

**Server**
- New calls: `versusFind`, `versusCancel`, `versusInfo`, `versusSync`.
- The Street Clash score limit is raised for endless Arcade runs.

**Tests**
- New `tests/e2e-versus.cjs`: two browsers get paired and fight live, over a direct connection and over the relay.

## 2026-11-19 — Street Clash: first to 2, Thanksgiving tiebreaker

- A match is first to **2 round wins**. A round that ends dead-even on time is a **draw**; nobody gets it and it's fought again.
- When it's **level after two or more rounds**, the deciding **TIEBREAKER** moves to a special **Thanksgiving harvest stage**:
  - a sunset sky, rolling hills and a red barn
  - autumn trees with falling leaves and a leaf-covered road
  - hay bales, pumpkins and corn stalks
  - two head-bobbing turkeys and warm string lights
  - a "HAPPY THANKSGIVING · TIEBREAKER" banner and warm amber lighting
- Winning the tiebreaker scores **+3**. The HUD shows 🦃 TIEBREAKER. The next opponent starts back on Rival St.

## 2026-11-19 — Street Clash rebuilt as a real fighting game

- **Controls:** an 8-way virtual stick (walk, jump ↖↑↗, crouch, tap →→ / ←← to dash) plus PUNCH, KICK, BLOCK and special buttons. Keyboard: WASD, J/K/L, U/I/O, Space.
- **Blocking like the arcade:** hold away from your opponent to block. Crouch-block sweeps, stand-block jump-ins; throws beat blocking.
- **Moves:** jab, roundhouse, low jab, sweep (knockdown), jump punch/kick, throw (next to him + toward + PUNCH).
- **Specials** by button or stick motion (motion inputs score +1): Fireball ↓↘→+P (fireballs cancel each other out), Uppercut →↓↘+P (invincible start, anti-air), Whirlwind ↓↙←+K (3 hits, sails over fireballs).
- **Super:** the meter fills as you fight. At full meter, RUSH STORM freezes the screen, dims the street, rushes in for a 6-hit barrage and finishes with a launching uppercut, with a cinematic camera.
- **Combos:** connected normals cancel into the next move (jab → jab → roundhouse → fireball → super). Damage scales down over long combos. Counter hits deal extra damage and stun.
- **Knockdowns:** knocked-down fighters get up invincible; a K.O. plays in slow motion with a camera push-in.
- **Feel:** smooth eased animation for every move, hit-stop, impact shockwave rings, flashes and lights, sparks, fist and foot streaks, dust, a flipping jump, a glowing fireball with a trail, an uppercut flame trail and a whirlwind ring. The crowd reacts.
- **Format:** 8 fighters, best of 3 rounds of 35 s each. Health bars have a red damage trail, plus round-win pips, a timer, super meters for both fighters and live combo counters.
- **Opponent AI:** reacts to your attacks with blocks, reads highs and lows, uses the uppercut against jumps, jumps over fireballs, zones with fireballs, hit-confirms combos, punishes your whiffs and throws you if you block too much. It gets faster and smarter up the ladder. It's seeded, so every player meets the same ladder.
- **Score:** hit 1 · special +2 · motion input +1 · N-hit combo +(N−2) · super +5 · K.O. round +5 · perfect round +3 · champion +20.

## 2026-11-19 — Five new games

All five are full 3D, mobile-first, seeded (every player gets the same opponents, waves, racks or targets), and work in duels, arenas, cups and practice like the other games.
- **Street Clash** (fighting, side view): your own avatar against a ladder of street fighters, each faster, smarter and harder hitting. On-screen ◀ ▶ ▲ PUNCH / KICK / BLOCK / FIRE buttons (keyboard A/D/W/S/J/K/L). 60 s fights; one loss ends the run. Clean hit 1 · fireball hit +2 · 3-hit combo +1 · KO +5 · perfect +3.
- **Duck Blast** (shooting gallery, first person): tap ducks out of the sky over a marsh, waves of 10 with limited shells and a quota to hit. Duck 1 · quick shot +1 · gold duck +2 · perfect wave +5.
- **Gunner Rush** (run & gun, side view): run right through a desert war zone. Soldiers, drones, tanks and a boss tank at the end of each stage; free hostages and shoot crates for the heavy machine gun, bombs or a heart. 3 hearts. Enemy 1 · tank +5 · hostage +3 · boss +10 · stage with no hits +3.
- **Strike Bowling** (swipe bowling): real-size lane with pin physics; slide to line up, swipe to bowl, bend the swipe to hook. 10 frames with real 10th-frame rules. Pin 1 · strike +3 · spare +2 · turkey +5.
- **Penalty Kick** (swipe soccer, first person): swipe to shoot, bend the swipe to curl it round the wall. Rounds of 5 kicks; score 3 (then 4) to go on. Goal 1 · top corner +1 · target ring +2 · perfect round +3.
- Server score limits added for each game (`GAME_RULES`), plus cover art, profile high scores and rankings.

## 2026-11-15 — Under construction page

The site now shows an **Under construction** page to everyone (every page, including /admin), and the game API is closed. To get in, tap **Admin access** at the bottom and enter the password; you stay unlocked on that browser for 30 days (HttpOnly cookie signed with HMAC-SHA256; forged or expired cookies are ignored). Wrong passwords: 10 tries per 15 minutes per IP. The Stripe webhook, cron and health check keep working.
- Open the site to everyone: Vercel env var `MAINTENANCE=off`, redeploy.
- Change the password: `MAINTENANCE_PASSWORD` env var (signs everyone out of the bypass).

## 2026-11-15 — Match replays & analytics

Every player-vs-player match (1v1s — including Quick Match, challenges and knockouts — and live arenas) is now recorded, Triumph-style. Practice and cups aren't.
- **Recording on the device:** while you play, the game screen is copied into a small portrait video (360 px wide, 15 fps, about 220 kbps) with the game, your name, the score and the clock burned in, plus your score once a second. It never touches gameplay: frames are copied right after each 3D frame is drawn, at most 15 times a second, and any recording problem just stops the video. Phones that can't record video still send the score timeline.
- **End-of-match screen:** a **Match Replay** player (switch between you and your rival) and **Match Analytics**: score-over-time chart for both players (with a marker that follows the video), time in the lead, lead changes, and a head-to-head table (final score, points per minute, best 10 seconds, when you reached half your points, run length).
- **Results tab:** recorded matches have a **REPLAY** badge; tap one to open the replay and analytics.
- **Fair play:** your rival's replay and numbers unlock only after the match settles, so nobody can study a run before playing the same level.
- **Privacy & storage:** only the players in a match get the video address (stored in Vercel Blob at an unguessable address). Replays are deleted after 30 days by the daily sweep. Uploads are checked on the server (owner of the run, finished run, PvP match, real MP4/WebM file, ≤ 4.2 MB, once per run).
- **Setup:** create a Vercel Blob store and connect it to the project (adds `BLOB_READ_WRITE_TOKEN`). Without it, matches still get timelines and analytics, just no video.

## 2026-11-15 — Global game rankings and coin packs

**Global rankings** (Leagues → Ranks → Game rankings), Triumph-style: pick a game from the strip of game icons, then one leaderboard lists every ranked player by name with their rank and best score, top 3 highlighted with gold/silver/bronze. It loads more as you scroll. Search finds any player by name and shows their place. Your own rank is pinned at the bottom when you're off-screen. Equal scores share a place; only verified runs count; banned and held accounts never appear. The RivalRank card is hidden on this tab so the leaderboard gets the screen. Player boards (season rating, weekly wins, etc.) are under "Player boards".

**Coin packs** (the **+** next to your coin balance, or "Get more coins" in the Store):

| Pack | Price | Rival Coins | Extras |
|---|---|---|---|
| Pocket Change | $0.99 | 1,000 | |
| Coin Stack | $5.99 | 6,500 (+9%) | |
| Coin Vault | $19.99 | 24,000 (+20%) | 2× XP for 3 h |
| Treasury | $49.99 | 65,000 (+30%) | 2× XP for 6 h, 2 Streak Shields |
| Kingpin Hoard | $99.99 | 140,000 (+40%) | 2× XP + 2× Coins for 6 h, 3 Streak Shields, exclusive Patron Crown banner |

- **First purchase: +50% coins** on any pack (once per account).
- Paid through Stripe Checkout; prices are set on the server (the app only sends a pack id). Coins arrive from Stripe's signed webhook, exactly once per payment, and bypass the daily earning cap.
- Refunds and chargebacks take the pack's coins (and the exclusive banner) back automatically; an account that already spent them is flagged for review.
- Spending limits: $500 a day; players under 18 $50 per 30 days.
- Coins are for cosmetics and in-game items only: they can't be cashed out, sold or transferred (stated at checkout).

## 2026-11-14 — Insights, reminders, Quick Match, invites, welcome tour, settings, Knockout, Crews, activity feed

**See how it's going (Admin → Insights & errors)**
- Daily active players (devices and accounts, guests counted separately), games started / finished / quit per game, a funnel (opened → played → finished → signed up → bought), and engagement counts (spins, cup entries, Quick Matches, invites, tutorial).
- **Crash & error monitoring:** uncaught errors and promise rejections on players' phones, 3D engine failures, game crashes and server 500s are grouped by fingerprint with count, first/last seen, device, game, build and stack trace. Owners can mark them fixed; a fixed bug that comes back reappears.
- Vercel Web Analytics + Speed Insights on Vercel deployments (page views, countries, real-device load times). Turn them on in the Vercel project (Analytics and Speed Insights tabs).
- First-party only: an anonymous device id, event names and the game played. Nothing is sent to third parties.

**Reminder notifications** (for players with notifications on; off switch in Profile → Settings)
- "Your Lucky Spin is ready" when the 5-hour cooldown ends, "Keep your N-day streak" the evening after a claim if today isn't claimed yet, and "Your cup ends in 1 hour" if a joined cup hasn't been played. Re-checked before sending, at most 3 a day, tapping opens the right screen.
- Sent within a minute while anyone has the app open, and by the scheduled sweep. Vercel's free cron runs once a day, so a GitHub Actions workflow (`.github/workflows/sweep.yml`) calls `/api/cron` every 15 minutes once you add repository secrets `SITE_URL` and `CRON_SECRET`.

**Quick Match** (Play tab): one tap → a free ranked 1v1 against the closest-rated rival waiting in any game (never more than 400 rating apart). Nobody waiting → you open the duel and the next Quick Match player takes it.

**Invite friends** (Profile → Friends): a personal code and share link. New players who sign up through it get **500 RC**. When they've played 3 games the inviter gets **1,000 RC**, and both unlock the invite-only **Rival Link** banner. Five friends unlock the **Ally Aegis** back shield. Invite-only items can't be bought or won. Codes only work on accounts under 7 days old, once per account, never from the inviter's device, and coin rewards are capped at 20 friends a month.

**Welcome tour** for brand-new players: two quick intro cards, pick a first game (free practice), then a **+250 RC starter bonus** (once per account) and where to go next. Skippable, replayable from Settings; existing players never see it.

**Settings** (Profile → Settings): effects and music volume sliders, vibration on/off (separate from sound), reduced motion (phone setting / on / off: cuts menu animations and softens camera shake in games), reminder notifications, replay the welcome tour.

**Knockout** (Leagues → Knockout): free 8-player single-elimination brackets. Seeded by rating (1v8, 4v5, 3v6, 2v7), each round is a private 1v1 on the same secret seed with 8 hours to play; a tie or no-show goes to the higher seed. Champion 3,000 RC + 3 crowns, runner-up 1,000 RC, semi-finalists 300 RC. Notifications at every round.

**Crews** (Leagues → Crews): teams of up to 20 with a name, 2–4 letter tag and colour (2,000 RC to start one). Open or invite-code only; owners can kick, change the code and the privacy setting; ownership passes on if the owner leaves. Weekly crew leaderboard: 3 points per member 1v1 win + 1 per match or cup run.

**Friends' activity** (Profile → Friends): friends' wins, promotions, cup podiums, win streaks, level milestones and Epic+ unlocks. Respects "Share activity with friends".

## 2026-11-13 — Canopy Swing: aimed hook gun, smoother physics, graphics fixes

**Skill, not autopilot.** Holding used to grab the nearest vine within 6.6 m automatically (it even caught vines behind you), and the game drew a lock-on target and a "LET GO · OVER n" cue — so holding was enough. Now:
- **Press to fire.** The hook gun always shoots at the same steep angle (64°) up and forward along a faint aim line that ends where the rope runs out. It bites the first hanging vine it crosses (anywhere from the tip up to the canopy) or the gem at a tip it passes close to. Fire too early and it falls short — **MISS**, and it takes 0.35 s to reel in before you can fire again. No auto-grab, no lock-on, no catches behind you.
- **Where it bites matters:** high on a vine = long, deep swing; near the tip = short and snappy.
- **Hold to swing, let go to fly** — release timing (the LAUNCH window) is the main skill. The catch zone tightens each stage (1.1 m → 0.68 m); the first 6 vines are a gentle warm-up.
- Every course section is still proven doable with the new hook before it's generated. A balance sim (`tests/swing-sim.cjs`) shows a real skill curve: precise players go for minutes, average ~1 min, sloppy ~15 s.

**Smoother & faster**
- Physics on a fixed 240 Hz clock with the picture interpolated between steps — the same swing at 30, 60 or 120 fps, no jitter.
- Removed the per-frame flight prediction (hundreds of simulated physics steps every frame) and per-frame allocations.
- The body eases into the rope's angle on a catch instead of snapping.

**Graphics glitches fixed**
- Shadows no longer shimmer while the camera moves (shadow camera snaps to whole texels).
- The river's ripples no longer slide along with you (moves in whole texture tiles).
- Trees and bushes no longer pop when the background re-centres (seamless 100 m halves).
- The "FIRE — JUMP!" chip no longer wraps into a tall pill.

## 2026-11-13 — Lucky Spin

A free prize wheel every 5 hours (Play and Rewards tabs; the Rewards tab gets a badge when a spin is ready). 12 rewards, odds shown in the app under **Odds**:

| Reward | Odds |
|---|---|
| 50 RC | 20% |
| 100 RC | 16% |
| 250 RC | 8% |
| 500 RC | 4% |
| **Jackpot 2,500 RC** | 0.5% |
| 2× Coins for 1 h 30 min | 11% |
| 2× XP for 1 h 30 min | 12% |
| +300 XP | 11% |
| Streak Shield (next 1v1 loss keeps your win streak) | 6% |
| Mystery item (Common/Uncommon/Rare you don't own; 400 RC if you own them all) | 5% |
| Free respin | 5% |
| **Frenzy:** 2× Coins + 2× XP for 45 min | 1.5% |

- The server picks every result with a secure, unbiased random number; the wheel only animates to it, so results can't be forced from the browser. Spins are free and can't be bought.
- 2× Coins doubles every game reward and quest/login claim (the bonus doesn't count toward the daily cap); 2× XP doubles run, win and quest XP. Boosts stack by extending (up to 6 h). Running power-ups show as live countdown chips under the header.
- Spinner coins don't count toward the daily cap. Every spin is logged (`users/{uid}/spins`) and in the coin ledger.
- Guests can spin too (on their device).
- Tests: published odds match the server's pick exactly; 5-hour lock; respins; boosts double rewards and expire; `tests/e2e-spin.cjs` on mobile, desktop and guest.

## 2026-11-13 — Live "players online" counter

- **Why it was wrong:** the old count only included signed-in players who had made a server call in the last 4 minutes. Players idling in the lobby or in a long practice run (the app uses live sync, so it rarely calls the server), and every guest, were missing; closed tabs stayed "online" for minutes; and the number could be up to ~2 minutes stale (CDN + server + 30 s poll caches).
- **Now:** every open, on-screen copy of the app — signed-in or guest — sends a heartbeat every 30 s (`/api/presence`) and is counted while its last one is under 75 s old. Closing the tab, locking the phone or switching apps sends a goodbye so the player drops off immediately; a crashed or offline device drops off when the window runs out. One count per device (tabs share it). Each heartbeat returns the fresh total, so every open counter updates live.
- Abuse limits: same-origin only, one write per session per 15 s, at most 8 sessions per IP per 10 minutes; old sessions are cleaned up by the daily cron.
- Admin dashboard shows **Online now**.
- Tests: presence unit checks; `tests/e2e-online.cjs` (players arriving, guests, live updates, closing, switching away and back).

## 2026-11-13 — Security hardening

- **Strict CSP with per-request nonces** (`middleware.ts`): only scripts Next.js stamps with that load's nonce (and what they load, e.g. Firebase sign-in, reCAPTCHA) can run. Injected `<script>` tags, inline handlers like `onerror=` and `javascript:` URLs are blocked on desktop and mobile; `'unsafe-eval'` is gone outside local dev; `base-uri 'none'`, `upgrade-insecure-requests`. Every page now renders per request so it gets a fresh nonce.
- API responses, item images and files get a lock-down CSP (`default-src 'none'`); new `Cross-Origin-Opener-Policy`, wider `Permissions-Policy`.
- `/api/rpc`: JSON content-type required, function names validated, body capped at 16 KB (admin artwork uploads up to 800 KB — this also fixes uploads larger than 16 KB failing); malformed JSON is a 400, not a 500.
- Admin artwork must really be PNG/JPEG/WebP (file signature checked), so nothing can be disguised as an image.
- Secrets compared in constant time (cron, health); the health key is header-only (`x-health-key`), never a URL parameter that would land in logs.
- Local test sign-in can never switch on next to real Firebase credentials (in addition to never on Vercel); server code throws if ever bundled for the browser.
- Push notifications only open pages on this site; the app only redirects to `https://*.stripe.com`.
- Real client IPs from Vercel's `x-real-ip` for rate limits.
- Removed the unused public Gemini demo endpoint (`/api/ai/hello`) and Genkit — it could be used to run up AI costs. Dependency fixes: 75 → 10 known advisories (the rest are build-time PostCSS inside Next.js and a `uuid` edge case we don't use).
- Checked: no secrets in the repo or its full git history; `.env*` is git-ignored; only public `NEXT_PUBLIC_*` values reach the browser; Firestore rules allow players to read only their own data and nothing can write from a browser.

## 2026-11-13 — Play as guest (no sign-in needed)

- **"Play as guest"** on the sign-in screen: practice, quests, the shop, wardrobe and season pass run on the device straight away. 1v1s, arenas, cups, leaderboards and friends still need an account.
- **Save-your-progress notices:** a strip under the header on every screen, a card on each results screen, and a prompt after the 1st and 3rd game and every 5th after that (only once the game is closed). Profile shows "Save progress" instead of Sign out.
- **Progress moves to a new account:** signing up on the same device carries the guest's items, coins and season XP over — once, within 24 hours of creating the account, capped at 5,000 RC of coins + items (cheapest items first) and 2,000 XP, without a second welcome bonus. Guest play runs on the device, so this cap is what stops edited local data from minting coins. A "Progress saved" message confirms what moved.
- Deployments without sign-in (`NEXT_PUBLIC_GUEST_MODE=1`) work exactly as before.

## 2026-11-13 — Drop 2: 53 new items, and a secure Admin Console

**New items (127 in the shop):** 7 hair, 10 tops, 5 bottoms, 6 shoes, 6 headwear, 5 eyewear, 5 back, 4 trails and 5 banners across every rarity — Common 16 → 24, Uncommon 7 → 17, Rare 17 → 29, Epic 16 → 27, Legendary 11 → 19, Mythic 7 → 11 (still under 10% of the catalog). Every price sits inside its rarity band; within a band, simpler pieces sit low and statement pieces high.
- New shapes on both the 3D model and 2D avatar: Clean Buzz Cut, Twin Box Braids, Festival Bucket Hat, Neon Kitty Ears, Superstar Shades, Aegis Energy Shield.
- Four new trail effects: 8-Bit Pixel, Snowfall Drift, Sakura Petal Storm, Comet Tail (avatar, wardrobe, product image).
- Palette banners (Ocean Drift, Cherry Blossom Dusk, Mainframe Circuit, Cosmic Nebula, Inferno Forge) for the profile backdrop and shop art.
- New collections: Sakura Season, Cosmic, Warrior Code. Three new hair colours (Sunset Copper, Lilac Mist, Rose Quartz). All new items marked New Arrivals.

**Admin Console at `/admin`:** sidebar dashboard (metrics, catalog by rarity, best sellers), Players (profile, balance, items with give/revoke, ledger, reports, suspend/hold/flag), Moderation (reports + flagged queue), Items & pricing (search, slot/status/rarity filters, band meter per item, multi-select bulk sale %, set band position, retire/restore, editor with floor/ceiling presets and artwork upload), Sales, Economy reference, Broadcast (inbox message ± push to everyone or active players, site notice strip), Audit log with filters + CSV, Security page.
- **Security:** owner / moderator roles from server env only; a route gate on every `admin*` call (role per call, verified phone, sign-in within `ADMIN_SESSION_HOURS`, same-origin, optional `ADMIN_IP_ALLOWLIST`, 90 calls / 20 changes per minute) plus a second role check in each handler; typed confirmation for coin adjustments over 10,000; reason + audit record on every change; `/admin` is noindex/no-store. Refused attempts are listed on the Security page.
- Fixed: two coin adjustments to the same player in the same millisecond collided on the ledger id.

## 2026-11-04 — Controls guide before every game

- Every game's ready card now opens with **HOW TO PLAY**: three animated gesture demos (a fingertip doing the flick, swipe, drag, slash, swap, tap or timing move), the goal in one line, colour-coded point chips (1 point, bonus +1, gold 3, jackpot 5, ON FIRE ×2, clutch ×2, penalties) and how the round ends. The long rules sit under "Full rules".
- When you tap play, a compact **GET READY** controls strip stays on screen through 3-2-1 and fades away as the game starts. Respects reduced-motion settings.

## 2026-11-04 — Brick Blitz stages & lights, Canopy Swing side view

- **Brick Blitz** is faster and built for 1v1 duels: four seeded stages — Easy (rows 1–6), Challenging (7–14), Hard (15–24), Extreme (25+). Each stage hardens and packs the rows, adds tough bricks, speeds the balls up (18 → 24) and shortens a new **shot clock** (9s → 5s; it fires for you at your aim when it runs out). Volleys auto fast-forward sooner, tap jumps to ×3, rows drop faster.
- **More light and effects:** stage-coloured lamps over the lane that breathe and pulse with every break, flashes of light and shockwave rings where bricks shatter (gold for tough bricks), the arena edges, rim light, launcher ring and balls re-colour each stage with a STAGE banner and burst, and a red warning light pulses when the wall is one row from the line. Weak GPUs get fewer lights.
- **Canopy Swing** is now a side-on, left-to-right view: you see your own 3D avatar hanging from the vine, legs trailing the swing, reaching mid-air. The camera leads ahead so the next vine is always on screen (fitted for portrait phones), trees stand behind the path, and a glowing ring round your hands shows the release window.

## 2026-11-04 — 1-point scoring, Canopy Swing, launch splash

- **One scoring language for every game** (`lib/scoring.ts`): each normal action is 1 point (basket, node, gem, brick, row, dodge, crystal, vine). Specials say so on screen: swish / bank / perfect timing +1, gold items 3, jackpots 5. 5 in a row = ON FIRE ×2; the last 10 seconds of a timed round = CLUTCH ×2 (they stack). Results breakdowns come from the same book, so they always add up.
- **Consistent rounds:** timed games are all 60 seconds with clutch time (Dunk Rush was 45, Cyber Reflex 40); endless games (Brick Blitz, Canopy Swing) end on a fail.
- **Per game:** Dunk Rush adds seeded gold balls and a sixth, faster hoop level; Cyber Reflex gold nodes 3, red −2, longer ramp; Neon Dash scores dodges and crystals (gold crystals 3, finishing +5) instead of distance; Gem Surge 1 a gem with cascade +1 a gem per step, 4-match +1, MEGA +3; Brick Blitz 1 a brick and a row, tough bricks and stars 3, board clear 5.
- **New game — Canopy Swing** (first-person 3D): swing through a jungle canopy above a river, tap to let go on the forward swing, catch the next vine. Every gap is generated with a proven release window (`lib/swing-physics.ts`) that narrows as you go; later vines sway. Bananas +1, golden idols 3, sunstones 5, perfect releases +1 and 5 in a row = ON FIRE. Your cuffs glow in the release window. Has its own cover art, cup (Canopy Swing Classic), quests and profile high score.
- **Saves carry over:** old high scores, recent scores, match history and live cup scores are rescaled to the new points on load; quest targets updated.
- **Launch splash:** logo, LOADING bar and scoring tips, server-rendered so it shows instantly, then fades once the app is ready (never blocks taps).

## 2026-11-04 — Full 3D avatars you can spin and zoom

- Wardrobe, store try-on ("On you") and profile now show your avatar in full 3D (`components/avatar/Avatar3DView.tsx`): drag with a finger or mouse to spin it all the way round (with inertia), pinch / mouse wheel / trackpad / +− buttons / double-tap to zoom toward the spot under your fingers, drag up and down to look over the body while zoomed, reset button. Unzoomed, vertical swipes still scroll the page. Arrow keys and +/− work when focused.
- Small avatars in lists (leaderboards, cups, match cards, header) are 3D stills rendered by one shared GPU context that shuts itself off when idle, so they never compete with a running game.
- Studio lighting with soft shadows and reflections on capable GPUs; weak GPUs get standard materials and 30 fps, and devices without WebGL 2 keep the 2D avatar.
- More detail on the 3D avatar: rounded eyes with irises and catch-lights, brows and mouth that follow the chosen expression, ears, nose, neck, rounded shoulders, a waistband with buckle, smoother hair and limbs.
- Chill Peace plays a real V-sign pose in 3D; equipped emotes play at rest. Trails swirl round the 3D avatar in their own style (bolts, flames, glitter, bubbles, falling code, rainbow ribbon, void shards).
- Product images regenerated with the new model.

## 2026-11-04 — Items look like their names, everywhere

- One feature table per item (`lib/item-looks.ts`) read by both the 3D model (which renders the shop images) and the 2D avatar (wardrobe, store try-on, profile, games), so the item you see in the shop is the item you see equipped.
- Tops: hoodies have hoods, drawstrings and a kangaroo pocket (Sub-Zero is sleeveless); tees and jerseys have short sleeves; Rival-01 and Inferno #99 carry their numbers; bombers and windbreakers get collars, zips and ribbed cuffs; Exo-Weave Vest has a glowing reactor and hex nanomesh; Vector Carbon Top is real carbon weave with conduits; Aurora is an actual long coat; Diamond Royale has a varsity collar and diamond crest.
- Bottoms: Court Rush are shorts, Prism Flex are slim leggings, cargos have pockets, joggers and raw denim have cuffs (denim with orange stitching), tech pants have armoured knee plates, Afterburner glows at the ankles.
- Shoes: high-tops have ankle collars, Grav-Boots are tall boots with glowing rings, cleats have studs, Retro Canvas has a cream toe cap, Laser-Trac has a glowing sole and swoosh, Magma Step glows through molten cracks, Void Walkers float on a hover pad.
- Hair & headwear: dreadlocks are beaded locs with gold bands, the ponytail and waves are visible, Twin Nova buns have orbit rings, the undercut has neon circuitry; snapbacks show their backwards brim, button and strap (Lava Flow has a flame print); beanies are cable knit; Obsidian Crown is jagged glass shards; aviators have teardrop lenses; Ruby Laser Shades and Prism Wrap Visor have their own frames.
- Back gear & trails: Plasma Light Wings are angular hard-light panels (Ember Phoenix keeps feathers); the katana has a scabbard; Jade Spirit Blade is a straight jian with tassel; the hoverboard hovers on glowing pads. Each trail has its own effect: lightning, flames, glitter, bubbles, falling code, rainbow ribbon, void rift.
- Equipping a hairstyle also takes its shop colour (change it after if you like); two new hair colours, Riot Magenta and Nova Sky.
- All 74 product images regenerated. A unit test fails if two items look identical or if a name promises a feature (hoodie, shorts, cleats, #99…) the item doesn't have. `/item-lab?view=compare` shows every image beside the avatar wearing it.

## 2026-11-04 — Wardrobe and avatar always in sync

- One slot map (`lib/avatar-slots.ts`) used by the wardrobe, store try-on, saving and loading, so an item always lands on the same slot and "equipped" means the same thing everywhere.
- Owned items equip and save the moment you tap them; body & face options save instantly too (no more Save button drifting out of sync).
- Locked items are preview-only: amber "Previewing" state, never saved, never shown as equipped; Unlock (or Unlock all) buys and equips, Reset clears previews. `equipCosmetic` refuses locked items, and a saved look containing a locked or unknown item is repaired on load.
- Every category visibly changes the avatar: Chill Peace now has its own peace-sign pose, equipped emotes play on the avatar at rest, and banners (new Banners tab) show as the backdrop behind your avatar in the wardrobe and on your profile.
- Store: "On you" try-on view in the item sheet, Equip now for owned items, and buying equips immediately.

## 2026-11-04 — Unique items with generated images

- 33 new uniquely named cosmetics (74 total), each with its own colours, print and finish: e.g. Seraph Halo, Bassline Studio Cans, Obsidian Warlord Crown, Aurora Holo Coat, Inferno Jersey #99, Void Walkers, Rocket Jetpack MK-II, Midnight Champion Cape, Ember Phoenix Wings, Rainbow Rush and Void Rift trails.
- Rarity drives look and price: one table (`RARITY`) for colours, glow, finish (matte → gloss → metal → chrome → holo) and price bands, enforced by a unit test along with unique ids and names.
- New shapes on both the 2D menu avatar and the 3D model: mohawk, twin buns, halo, headphones, round specs, cape, jetpack, feathered wings; fabric prints (camo, flames, circuit, checker, stars, stripes, denim, holo gradient) also show on your first-person sleeves.
- Every item has a generated product image (`public/items/<id>.webp`): its real 3D model, framed on the item, over a background seeded from the item's name and themed by rarity (god rays for legendary, holo foil for mythic). Regenerate with `node scripts/render-items.cjs` against a running build (`/item-lab` shows the contact sheet).
- Rewards tab: full Item Shop with featured strip, rarity filters and a detail sheet; Wardrobe cards, Season Road rewards and cup prizes show the images.
- 3D avatar fixes: hair no longer covers the eyes (visors and aviators were hidden inside it), Solar Puffs is two puffs, face has a mouth.

## 2026-11-02 — Brick Blitz: endless runs, power-ups, more balls, music

- No more 90-second clock: a run lasts until the wall reaches the red line with no shields left. Difficulty ramps more slowly, then tightens past row 45. +50 points per row survived.
- Start with 10 balls (was 5); "+3 balls" pickups; big volleys launch faster.
- Eight power-ups unlock one by one as you go deeper (each guaranteed on its debut row, then random): +3 balls (row 3), row laser (5), bomb (8), column laser (11), fireball (14), split (17), shield (20), freeze (24).
- Original synthwave background track, synthesized live; layers build as you survive deeper and peak when the wall is one row away. Follows the mute button and pauses when the app is in the background.
- Fixed bloom washing out the screen during long volleys (budgeted flashes, dimmer balls in big volleys, capped cuff glow in every first-person game).
- Bot opponents rescaled for the higher endless scores.

## 2026-11-01 — Phones wrongly told 3D was "not compatible"

- Removed the up-front WebGL check that could misfire on real phones and lock the game out; games now always try to start in 3D.
- The renderer retries with plainer graphics settings when a phone's driver refuses the first set.
- In compatibility mode a shader the GPU can't compile no longer ends the game.
- If 3D still fails, the help screen gives device-specific steps (iPhone, Android, in-app browsers), always offers Try again, and shows a short diagnostic code.

## 2026-11-01 — Full 3D, first person, full screen

- Every game is now full 3D with a first-person camera and your own avatar's arms (skin tone, shirt and accent colour) in view:
  - Neon Dash: run the road at eye height; jumps and slides move your view, lane changes lean it, footsteps bob it, hits shake it with a red edge flash.
  - Dunk Rush: hold the ball in your hands at the shot spot and flick it at the rim; hands follow through on each shot.
  - Cyber Reflex: stand on the platform and fire lasers from your hand at nodes that appear in front of you (layouts are seeded as screen fractions, so every phone sees the same drill).
  - Gem Surge: play at a 3D arcade cabinet with marquee, joystick and buttons; your hand taps a button on each swap.
  - Brick Blitz: rebuilt in 3D (it was canvas 2D). Stand behind the launcher, point down the lane to aim, watch volleys bounce through instanced 3D bricks with hit counts. Rules, seeding and scoring are unchanged.
- Removed the 2D "lite edition". GPU trouble now rebuilds the arena in 3D compatibility mode (up to 3 times, stake refunded each time), then offers Try again. Devices without WebGL 2 get a clear explanation instead of a 2D game.
- Full screen: matches enter browser full screen and lock portrait on Android; the app installs to the Home Screen as a full-screen portrait web app (manifest + Apple web-app tags, `viewport-fit=cover`), with a tip on iPhone Safari. New app icon.
- Arms render with cheap standard materials, one merged mesh per hand, drawn last so the world never clips through them.

## 2026-10-31 — 3D compatibility on every phone

- Engine checks what the GPU can really do on the live renderer: half-float render targets (bloom, reflections) and shader limits.
- Physical materials (clear coat, sheen, iridescence) are swapped for standard ones on medium/low tiers and weaker GPUs, so heavy shaders never compile on phones that can't run them. Animated glow and fades stay in sync.
- No float render targets → no post chain and no PMREM; an ambient fill light keeps scenes lit.
- Failure handling: WebGL create errors, scene setup errors, shader compile errors, repeated frame errors and a GPU context lost for more than 2.5s all report a failure. The match retries once in compatibility mode (low tier, no post, no reflections, default power preference), then falls back to the lite 2D edition. Any stake taken for the failed run is refunded.
- An error boundary around games catches crashes and stale code chunks after a deploy, offering Try again / Lite edition / Reload instead of a blank page.
- Audio context creation/resume and Brick Blitz resizing are hardened for iOS and older browsers.
- New `tests/e2e-compat.cjs`: all games on low/medium/high/safe, GPU loss → safe → lite fallback with refund, and no-WebGL devices.

## 2026-10-31 — Skill-app style shell

- New app shell: crown progress + crowns on the left, Rival Coins balance pill with "+" on the right, category chips (All / Live / Action / Puzzle / Sports / New / Popular), and a two-column grid of tall illustrated game cards.
- Original SVG cover art and mascots for every game (Bounce, Zip, Bolt, Pix, Glint) with chunky outlined titles; Lilita One + Nunito fonts self-hosted via @fontsource.
- Bottom bar: Results · Leagues · Play · Rewards · Profile. Results is a new match feed with cover thumbnails and net coins; Leagues holds the league ladder, Cups and Rankings; Profile holds Wardrobe. Red badges for claimable cups, pass tiers and quests.
- Mode sheet uses the cover art as its header and now sits above the tab bar.

## 2026-10-31 — Real-3D rendering upgrade + easy-to-hard difficulty

**Engine**
- Image-based lighting from a procedural neon studio (PMREM, built once) on every quality tier — PBR metals, glossy floors and gems now reflect real light.
- New post chain: GTAO ambient occlusion (high tier, opt-in per game) → bloom → ACES → FXAA (medium) → cinematic grade (contrast, saturation, vignette, soft fringing). Low tier gets a free CSS vignette.
- Soft PCF shadows sized per tier (PCFSoft was removed in three r18x).
- Avatars: rounded capsule limbs, hands, smoother head/torso, physical skin/fabric/hair sheen, clear-coated shoes.
- Dunk Rush: varnished clear-coat court, pebbled ball, metal rim, glass backboard, lit crowd and LED ribbon wall. Gem Surge: a distinct cut per colour with iridescent faceted gems. Reflex/Neon Dash: glossy floors, iridescent orbs and crystals.

**Difficulty — every game now starts easy and ramps up**
- Neon Dash: starts at about 40% of top speed with wide gaps and only spikes/crystals; arches join at ~10s, double-lane walls late. 3 shields instead of one-hit death.
- Dunk Rush: 5-level ladder — strong aim assist and a still hoop at first; the hoop moves and the help eases off as you score.
- Cyber Reflex: 1–2 slow nodes and no hazards at first, ramping to 5 fast nodes with hazards; perfect window tightens.
- Gem Surge: 4 gem types for the first 20s, then 5; idle hint pulses a valid swap; dead boards reshuffle.
- Brick Blitz: 5 starting balls, soft sparse rows early, full-strength walls from row ~14, one shield save.
- Tests: `tests/playtest.cjs` (novice bots incl. a reactive runner via `?debug`), `tests/shots.cjs` (per-tier screenshots).

## 2026-10-30 — Triumph-style modes, leagues and Brick Blitz

- **New game: Brick Blitz** — aim-and-launch brick breaker (drag to aim with bounce preview, release to fire a volley, grab +1 balls, seeded walls). Canvas 2D, so it runs on every phone.
- **Lobby rebuilt** like a skill-gaming app: league card, featured game, big game tiles, and a mode sheet per game with entry tiers (Free / 25 / 50 / 100 / 250 virtual coins).
- **Modes**: 1v1 (winner takes the pot), Live Arena (5 players, live leaderboard, top 3 paid), Streak (beat 3 rising targets for 5×), Blitz (every point pays coins), Practice.
- **Leagues**: crowns from 1v1 wins, arena podiums and completed streaks move you from Bronze to Champion.
- Entry is charged at GO, not on open; results show net coins, crowns, arena table and streak progress. Match history labels every mode.
- Tests: `tests/e2e-modes.cjs` covers stakes, arena/blitz/streak HUDs and payouts; unit checks for payouts and leagues.

## 2026-10-30: Full-screen, swipe-first, Triumph-style competition

### Games are now full screen and built for phones
- Every game fills the whole screen (safe-area aware), with a floating score bar: score, timer, clutch badge, and a live YOU-vs-rival bar. On Android, tapping play also enters true fullscreen.
- Each camera adapts to portrait or landscape while every player keeps the same seeded positions, so the match stays fair on any screen shape.
- New shared gesture system: swipes fire mid-gesture (instant lane changes), slash-to-hit, swipe-to-swap, tap fallbacks, forgiving touch zones for fingers, and vibration feedback on supporting phones.

### Competitive match flow
- VS card before every duel: your rating vs. your rival's, the rival's avatar, the score to beat, and the seed code.
- 3-2-1-GO countdown.
- Clutch time: the last 10 seconds of every round score ×2.
- Floating "+points" popups and banners (SWISH, ON FIRE, CASCADE ×3, CLUTCH TIME).
- A score breakdown on the results screen shows exactly where every point came from.

### Dunk Rush rebuilt as flick-to-shoot basketball
- Flick up from the ball to shoot; lean the flick to aim. A short aim arc helps while dragging.
- Easy to pick up: aim assist pulls good shots toward the rim, and the rim is generous. A clean swish works across about ±20% of swipe length and ±0.3 m of aim.
- Real rim and backboard bounces, bank shots, a perfect-swish window, rapid-fire balls.
- The hoop starts moving at 3 baskets and speeds up through 5 levels. The shot spot shifts on the shared seed, and the camera follows it.
- Scoring: basket 100, swish +50, bank +25, moving hoop +20/level, streaks ×2 (3 in a row) and ×3 (6 in a row), clutch ×2.
- Physics runs at a fixed rate, so shots behave identically on slow and fast phones.

### Other games
- Neon Dash: a fixed 60-second run with a +500 full-run bonus, tap to jump, speed lines, crystal popups.
- Cyber Reflex: slash across nodes, perfect-timing popups, a portrait overhead camera; the node ring is tighter for every player and nodes are bigger.
- Gem Surge: portrait layout with the board at full width, swipe-to-swap, cascade popups.
- Graphics: studio reflections on metals, gems and glass (medium/high quality), an arena crowd and light cones in Dunk Rush.

### Fixes
- The ready screen covered the close button, so a game couldn't be left before starting. Fixed.
- The app crashed when the browser blocks storage (sandboxed previews, some private modes). Fixed.

## 2026-10-27: Make the whole app work end to end

### Fixed
- **Tournament entry fees** were taken from coins without being saved, so they reverted on reload. Entries are now persisted.
- **Tournament runs** never reached the standings, and timers counted down to "Ending Soon" forever. Tournament matches also compared you against a score of 0, so every run was a "win".
- **Daily quests** counted points instead of baskets or combo, so "Sink 5 baskets" and "15x combo" completed on the first game. They never reset each day, and the countdown was hardcoded text.
- **Mute buttons** showed the opposite state (the icon said sound was on while muted) in the header and all eight games. The header and in-game buttons were also out of sync.
- **Wardrobe:** you could preview a locked item, press Save Appearance, and keep it without paying.
- **Rating changes** were random. They now use Elo against the rival's rating.
- **Match history** showed "Just now" for every past match.
- **Season tier** didn't update when XP came from quests.
- **3D avatars** ignored most cosmetics: 4 of 7 hairstyles, 3 of 5 hats, every pair of glasses (all rendered as the same visor), the katana, the skateboard, and the body type.
- **Rematch** left the finished game on screen instead of starting a fresh one.
- **Gem Surge combos** grew forever across moves. They now count cascade steps within a single move.
- **Mobile layout:** the game score bar text collided ("Practice0") and leaderboard names overlapped the tier badges.
- The results screen labelled tournament runs as "1v1 Ranked Duel", and Profile showed Dunk Rush scores as "BUCKETS".

### Added
- **Fair seeded matches.** Every duel and tournament uses one seed for lanes, gem boards and target spawns. The seed code is shown in the match header.
- **Skill-matched rivals.** A rival's rating sits near yours, and their score tracks your recent form in that game.
- **Live rival bar** during duels and tournament runs (ahead / even / behind).
- **Working tournaments.**
  - Registration and live windows, and entry fees.
  - Unlimited attempts while a cup is live; your best counts.
  - A bracket that fills in live.
  - Settlement: 1st 50% of the pool plus the exclusive cosmetic, 2nd 25%, 3rd 12%, top half a refund-plus.
  - Claimable prizes, and a fresh cup scheduled automatically when one ends.
- **Rotating daily quests** from a pool of 10, the same set for everyone each day, with a live reset countdown.
- **Settings** in Profile: graphics quality (auto / low / medium / high), sound, and reset progress.
- **2D fallback** when the device has no WebGL2.
- **Versioned saves.** Progress from the previous version migrates automatically.
- **Tests:** `npm run test:unit` runs 11 logic checks. `npm run test:e2e` runs 23 browser flows on desktop, mobile and no-WebGL.

### Performance
- Menu avatars no longer resize their canvas every frame. They animate at 30 fps and pause off-screen.
