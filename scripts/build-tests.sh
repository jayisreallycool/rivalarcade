#!/bin/sh
set -e
rm -rf .test-build
npx tsc lib/server/engine.ts lib/server/social.ts lib/server/catalog.ts lib/server/push.ts lib/server/presence.ts lib/server/insights.ts lib/server/reminders.ts lib/server/referrals.ts lib/server/crews.ts lib/server/brackets.ts lib/server/replays.ts lib/coin-packs.ts lib/spin.ts lib/rivalrank.ts lib/server/store.ts lib/rng.ts lib/quests.ts lib/game-types.ts lib/cosmetics-catalog.ts lib/item-looks.ts lib/grapple-physics.ts lib/scoring.ts lib/season.ts --outDir .test-build --rootDir lib --module commonjs --target es2020 --skipLibCheck --esModuleInterop --moduleResolution node
