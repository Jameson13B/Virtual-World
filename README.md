# 🏕️ Virtual World

A phone-first idle city builder that grows when you go out into the real world.
You start with one road and a couple of buildings in the middle of nowhere, then
feed your town by scanning QR codes wherever you find them.

Its roads, buildings and rendering engine come from freeCodeCamp's
[Create a Virtual World with JavaScript](https://www.freecodecamp.org/news/create-a-virtual-world-with-javascript/) course.

## The game loop

```
📷 scan codes / 🎁 daily gift / 🏪 market
        ↓  🧱 materials
🛣️ draw your next road yourself: start it anywhere on a road, end it on open ground or on another road, and bend it into a curve if you like; each player's road network is unique
        ↓  new empty lots
🎒 the town sends the 🏠 homes, 🏪 businesses and 🏭 factories it needs (homes need jobs, shops need customers)
        ↓  you pick the empty lot for each one
🏗️ buildings go up
👥 people move in → 💰 taxes + shop income, 🧱 from factories → ⬆️ upgrades → bigger tiers
```

- **Maps:** a new town starts by picking its land: 🌲 Woodland, 🏖️ Beach, 🏞️ Grand River, ⛰️ Mountains, 🌊 Great Bay, 🛶 Lake Country or 🏝️ Islands. Each card previews the exact map you'll get, and 🎲 deals new ones, so two towns of the same type never match. Roads and lots stay on dry land, but a road can bridge up to 1,500 units of water and tunnel through up to 1,500 of rock. A road heading into a mountain is carried through to the far side as a ⛰️ tunnel option, and one heading out over water is carried to the far shore as a 🌉 bridge option; tunnels longer than 400 and bridges longer than 600 cost extra (a 1,500 one about twice a normal road). Towns from before maps existed stay on the classic flat forest.
- **Scanning:** what a code is for decides the reward. Wi-Fi codes give power and coins, contact cards bring families, product barcodes bring goods, and restaurant menus, parking meters, museums and social links each have their own flavor. The exact contents of a code decide the amounts and the rare drops, so the same sticker gives every player the same reward. Each code counts once per town, and URLs ignore `?query` strings so one restaurant's 30 table codes count as one.
- **Building:** empty lots don't build themselves. At the pace lots used to develop, the town adds whatever demand calls for to the bag (`City.plots`), never more than there are empty lots, and the player places each one by tapping an empty lot or from 🎒 Items ("Place them all for me" scatters them at random, each business matching the nearest one). Any finished building, special or station can be moved later for free: 🚚 Move or swap in its sheet, then tap an empty lot to move it there or another building to swap the two (levels and stored 💰/🧱 go along).
- **Rare drops:** parks, fountains, schools, clinics, fire stations, libraries, a Sky Tower, a stadium and a Ferris wheel. Place them on an empty lot, or on top of a home, shop or factory to replace it, to raise ✨ appeal, which makes the town grow faster. A placed special can go back in the bag at any time, or be sold (from its sheet or the bag) for a few minutes of 💰 income and a little 🧱, more for rarer ones.
- **Fire & police:** from Town on, emergencies break out while you play. Stations cost about 10 minutes of income to build in a small town, less each as the town needs more of them (√ of how many it takes to cover the town), plus a little for each one you already have. Level 2 (20 minutes of income) widens the coverage circle and responds faster; level 3 (45 minutes) adds a second vehicle and responds faster still. Upgrades get a little cheaper once a town needs more than 4 stations of a kind (about ¾ the price at 16).
- **Factories:** from Town (40 people) on, about 1 in 4 job buildings is a 🏭 factory. Factories fill up with 🧱 and show a 📦 crate to tap, a small boost on top of scanning.
- **Building lines:** every home starts as a 🏠 Cottage (6 people) and picks its line on its first upgrade: 🏡 House → Villa (10 → 14 people, upgrades 100/400 💰, and houses add up to +30% ✨ appeal when every home is a villa) or 🏘️ Townhouses → Apartments (14 → 30 people, upgrades 200/800 💰, more residents means more cars). A business is placed as a 🏪 shop (Corner shop → Market → Mall) or a 🏢 office (Small office → Office block → Office tower); both work the same and earn 💰, but only shops get shoppers. A finished building can 🔄 switch to the other line at the same level: homes pay the difference in upgrade costs (or get half of it back), shops and offices cost half of what went into upgrades (at least 50 💰). Buildings from before lines were auto-assigned (townhouses and apartments → apartment line, office tower → office, the rest → shop), so each of those switches once for free. The lot's `line` is saved per lot (`LINES` in city.js), and the 🎨 Zones view shades apartments and offices darker so neighborhoods stand out.
- **Traffic:** cars are residents on real trips that follow the phone's clock: home → work in the morning, errands at lunch, work → home in the evening, parks and specials at night. They pull out of one building and disappear into another. Bigger homes send out more drivers, and errands only go to shops, not offices. A shopper who stops at a shop spends 💰 (1 per shop level) into its bag. Tap a car to see who's driving and follow it. Stuck cars wait in line instead of jumping elsewhere, and they pull over for fire trucks, police and the 🚚 collector.
- **Removing roads:** tap a road to see the stretch between its intersections (lit up red) and remove it. Everything along it is bulldozed: homes, businesses, factories and specials go back in the 🎒 bag, upgrades give back half their cost, stations half their price, and what shops and factories held is collected. The road gives back half of what it would cost to build again, and signs at an intersection that's no longer one give back half theirs. A road can't go if it's the last one, if the rest of town would be cut off, or while the road being built joins it. Removals go in the road log (`{ rm: [x, y] }`, a point on the stretch), so replaying it rebuilds the town exactly.
- **Avenues:** from 🏙️ City on, tap a road and widen it into an avenue: two lanes each way, a double yellow line, and the same 🧱 as building the road new. It takes up the gap between the street and its lots, so the lots stay put (only an empty lot tucked inside a bend gets paved). Cars pick a lane per stretch: the inner one to turn left or U-turn, the outer one to turn right, and half of them each to go straight, changing lanes halfway along. A car turning right from the outer lane goes whenever its way is clear, cars in different lanes enter an intersection side by side, and where an avenue crosses streets without a sign, the streets give way as at a 2-way stop (with stop signs to show it). Widening is in the road log (`{ up: [x, y] }`) and each segment carries its `lanes`. Removing an avenue gives back half of the widening too.
- **Intersections:** wherever 3 or more roads meet. Without signs, drivers slow right down and hesitate when two roads both have cars, so busy ones back up (a 🚗 marker shows the jam). Tap one to add a 🛑 2-way stop (main road keeps moving), ✋ 4-way stop (everyone takes turns) or 🚦 traffic light (green follows the traffic: it stays with the busier side and turns as soon as that side empties). Each costs a few minutes of income plus a little 🧱; what's there already counts toward a better one, and a cheaper one (or removing it) gives back half the difference. A car only enters when there's room on the road ahead (its lane isn't already full), cars only turn around at dead ends and intersections, and a driver stuck at one for 15 s turns another way, so jams are queues, never knots. The 🚦 Traffic map view colors every intersection by how busy it is.
- **😊 Happiness:** for now it's all traffic: the share of driving time cars spend stuck (up to 20% is normal, 70% is miserable). Happy towns grow faster and pay more taxes (×1.1 at 100%, ×0.5 at 0%).
- **Tiers:** Hamlet → Village (10 people) → Town (40) → City (120) → Metropolis (400) → Megalopolis (1,000) → Metroplex (2,500) → Capital (5,000) → Global City (10,000).
- **Offline progress:** the town keeps working for 15 minutes after the player's last tap, open or closed, then rests until they're back.
- **Social:** your town's name is your username, so you're on the 🏆 world leaderboard automatically. Add friends and visit anyone's town by name or link (read-only). If two towns share a name, the newer one gets a number added (oakstead2). Each scan also tells you how many explorers have found that code before you.
- **Cloud save:** every player gets a silent account, so progress backs up automatically. Adding an email makes the town recoverable on a new phone.
- **Low-poly 3D look:** map views by zone, level, fire/police coverage and traffic, level badges and day & night (⚙️ Settings → Look & feel). Zooming out past the 3D view turns it into a flat 🗺️ map (zone colors, roads, emergencies, station reach circles) that zooms out far enough to see the whole area; tap it to fly back in. It needs WebGL; without it the game says so instead of starting.
- **Hidden extras:** in ⚙️ Settings, tap the version number 5 times. That unlocks driving around your town, typing a code to simulate a scan, fast-forwarding time, the sandbox editor and AI car training.

## Run it

```bash
cd ~/virtual-world && python3 -m http.server 8000
```

- **Desktop:** open http://localhost:8000. Live camera scanning works on `localhost`.
- **Phone on the same Wi-Fi:** open `http://<your-computer-ip>:8000`. Without HTTPS the live camera is blocked, so the scanner falls back to **📸 Take a photo**, which works everywhere.
- **Full live-camera experience:** host it on HTTPS (see below). It is also an installable app: use *Add to Home Screen*.

Without `js/game/config.js` filled in, everything works offline and the online features stay hidden.

## Go online (Netlify + Supabase)

**1. Supabase (accounts, leaderboard, friends, cloud saves)** – free tier is plenty.
1. Create a project at [supabase.com](https://supabase.com).
2. **SQL Editor** → paste all of `supabase/schema.sql` → **Run**. (Already set up? Run any new files in `supabase/migrations/` in order instead.)
3. **Authentication → Sign In / Providers** → turn on **Allow anonymous sign-ins** (Email stays on).
4. *(Optional, needs custom SMTP)* **Authentication → Emails → Magic link** → add `Your code: {{ .Token }}`, so players switching phones can type a code. Without it, players tap the **Sign in** link in the email instead, which works fine.
5. **Project Settings → API** → copy the **Project URL** and the **anon / publishable key** into `js/game/config.js`. The anon key is designed to be public; the row level security in `schema.sql` is what protects the data.

**2. Netlify (HTTPS hosting, so the live camera works on phones)**
- Quickest: open [app.netlify.com/drop](https://app.netlify.com/drop) and drag the `virtual-world` folder onto it. To update later, drag it onto the site's **Deploys** page again.
- Or put the folder in a GitHub repo and use **Add new site → Import from Git** for automatic deploys. `netlify.toml` already says there's no build step.

**3. Connect them:** in Supabase → **Authentication → URL Configuration**, set **Site URL** to your Netlify address (e.g. `https://your-town.netlify.app`) so email links come back to the game.

Notes: Supabase's built-in email sender only allows a few emails per hour – fine for testing, add your own SMTP before a real launch. Leaderboard numbers come from players' phones, so a determined cheater can fake them; scans are stored as hashes, which leaves room for server-side checks later.

## Code map

```
index.html, css/game.css     the game (phone UI)
js/game/terrain.js           map types: deterministic oceans, rivers, lakes, hills, mountains
js/game/layout.js            deterministic road growth + building lots
js/game/city.js              economy, tiers, specials, save/share codes
js/game/rewards.js           scan classification and rewards
js/game/lowpoly/             the 3D look, loaded with import() at boot:
  index.js, renderer.js        entry point; the scene, camera, lights, lots and lenses
  ground.js, roads3d.js        terrain, water, roads, bridges, tunnels, ghost roads
  models3d.js, kit.js          low-poly building models and the kit they're built with
  trees3d.js, vehicles3d.js    instanced forest (wildTreeAt), cars and trucks
  overlay.js                   bubbles, badges and labels drawn over the 3D view
js/game/scanner.js           camera scanning (BarcodeDetector or jsQR) + photo fallback
js/game/touch.js             pan / pinch / tap
js/game/online.js            Supabase: accounts, leaderboard, friends, cloud save
js/game/config.js            your Supabase URL + anon key (empty = offline)
js/game/mapview.js           the flat map the 3D look turns into when zoomed far out
js/game/game.js              loop, menus, sharing, extras
supabase/schema.sql          database tables + security rules
netlify.toml                 hosting config
vendor/jsQR.js               QR decoder (for iPhones, which lack BarcodeDetector)
vendor/supabase.js           supabase-js 2.45.4
vendor/three.module.min.js   three.js r169
sandbox.html + js/main.js    the original editor/driving/AI sandbox (hidden extra)
```

### How cities stay unique but shareable

The player draws each road: `CityLayout.planRoad()` checks it (it starts on a road, junctions keep roads at least 60°
apart and have at most 4, roads never cross and stay 230 apart, at most 1,000 over land plus 1,500 of bridge and 1,500
of tunnel, no buildings in the way) and `City.roadPlanCost()` prices it: land past 600, tunnel past 400, bridge past 600
and curves cost extra. A road ending partway along another splits it into a junction. A curve is a quadratic through
the bend handle, cut into straight pieces with no bend over ~30°. Every built road goes into a log (`layout.roads`, in
saves and share codes), and replaying it in order rebuilds the same lots, so paved lots keep their place in the save's
lot list. Older towns without the log are rebuilt from their segments, one road each.
Its geometry, and the terrain from the town's map type and seed, use only `+ - * /`, `sqrt` and `floor`, which give identical results on every device,
so a town rebuilt from a share code matches on any phone. Share codes also carry the road graph itself,
so future changes to the growth algorithm won't break old links.

### The renderer

game.js only talks to the renderer through `draw()`, `pickMarker()`, `lotAt()`, `choiceAt()`, `anchor()`, `borders` and `dispose()`;
`makeRenderer()` builds one from `lowpoly/index.js`. The classic top-down look was removed in favor of 3D.

### Reading feedback

Players send feedback from ⚙️ Settings → 💬 Send feedback (and get asked once after 10 minutes of play).
It lands in the `feedback` table: Supabase → **Table Editor → feedback**, or in the SQL Editor:

```sql
-- the look vote (from before the classic look was removed)
select prefers, count(*), round(avg(rating), 1) as avg_rating from public.feedback group by prefers;
-- newest messages
select created_at, prefers, rating, look, message, city_name, pop from public.feedback order by created_at desc limit 50;
```

Players can add feedback but can't read anyone's, including their own.

### Tuning

- **Pacing:** `City.roadCost()`, `#demand()` (demand formulas), `tick()` (growth rates, shop income), `factoryRate()` and `INDUSTRY_SHARE` (factories), and the `TIERS` and `SPECIALS` tables in `js/game/city.js`.
- **Maps:** the `TERRAIN_SHAPES` height functions, `BRIDGE_MAX` / `TUNNEL_MAX` and the `TERRAIN_COLORS` in `js/game/terrain.js`. Changing a shape moves the land under existing towns of that type, so add a new type instead.
- **Rewards:** the `SCAN_KINDS` and `URL_FLAVORS` tables in `js/game/rewards.js`.
