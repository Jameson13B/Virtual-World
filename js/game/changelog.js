// ---------------------------------------------------------------------------
// "What's new": player-facing notes, newest first. Bump VERSION in game.js and
// add an entry here for every deploy with changes players would notice.
// ---------------------------------------------------------------------------
"use strict";

const CHANGELOG = [
  {
    version: "0.20.0",
    notes: [
      "🛣️ Avenues! From City on, tap a road and widen it to two lanes each way. Your lots stay right where they are",
      "🚗 Cars pick their lane: the inner one to turn left, the outer one to turn right, and right turns go whenever the way is clear",
      "🛑 Where an avenue crosses streets, the streets give way to it, so traffic on a busy main road keeps moving",
    ],
  },
  {
    version: "0.19.0",
    notes: [
      "🚜 Remove roads: tap any road to see the stretch between its intersections and remove it. You get half its 🧱 back",
      "🎒 Homes, businesses, factories and specials along it go back in your bag to place again, upgrades give back half their cost and stations half their price",
      "🔗 A road can go as long as the rest of town stays joined up",
    ],
  },
  {
    version: "0.18.3",
    notes: [
      "🚚 The collector now empties both sides of a road in one pass, so it doesn't drive every road twice",
    ],
  },
  {
    version: "0.18.2",
    notes: [
      "🗺️ Fixed: zooming out to the flat map froze the game while a new road was being built",
    ],
  },
  {
    version: "0.18.1",
    notes: [
      "🔭 The 3D view now stays on a little longer as you zoom out before turning into the flat map",
    ],
  },
  {
    version: "0.18.0",
    notes: [
      "🏡 Homes pick a path: every home starts as a cottage, and its first upgrade makes it a 🏡 House → Villa (fewer people, but a nicer town ✨) or 🏘️ Townhouses → Apartments (lots more people, and more cars)",
      "🏢 Businesses can be a 🏪 shop (Corner shop → Market → Mall) or an 🏢 office (Small office → Office block → Office tower) – you choose when you place one. Both earn 💰; only shops get shoppers",
      "🔄 Change your mind? Switch any finished building to the other path at the same level. Townhouses, apartments, shops and office towers built before this update switch once for free",
      "🎨 The Zones view shades apartments and offices darker, so your neighborhoods stand out",
      "🐢 Towns grow a little slower: new homes take longer to fill up, especially in big towns, and new buildings arrive a bit less often",
    ],
  },
  {
    version: "0.17.0",
    notes: [
      "🛣️ Draw your own roads! Tap the road bar, tap one of your roads to start from, then tap where the new road should go. Drag the yellow dots to adjust it",
      "🔀 Join roads anywhere: start or end a road partway along another one to make a new junction",
      "〰️ Curved roads: tap Curve and drag the white dot to bend your road. Curves cost a little more 🧱",
      "📏 Roads can run up to 1,000 over land, plus bridges and tunnels. Longer roads cost more, and the banner tells you why a road can't go somewhere",
    ],
  },
  {
    version: "0.16.7",
    notes: [
      "🧊 3D is now the only look – thanks for all the feedback! Classic mode has been retired",
    ],
  },
  {
    version: "0.16.6",
    notes: [
      "🗺️ Zoom out past the 3D view and it turns into a flat map that keeps going, so you can see your whole town and the land around it. Tap anywhere on the map to fly back in",
      "🚒 Placing a fire or police station shows the whole town, with a circle for each station's reach. On the map, tap a lot to build there",
      "🚚 The collector has an amber light bar now: cars pull over for it, and it gets right of way at intersections (after fire trucks and police)",
    ],
  },
  {
    version: "0.16.5",
    notes: [
      "🚒 Station upgrades cost a little less in very big towns: once a town needs more than 4 stations of a kind to cover it, levels 2 and 3 get cheaper (about ¾ the price at 16)",
    ],
  },
  {
    version: "0.16.4",
    notes: [
      "🌉 Bridges work like tunnels now: a road heading out over water is carried on to the far shore, across up to 1,500 of water (it was 600). Look for 🌉 Bridge in your road choices. Bridges longer than 600 cost extra 🧱, up to about twice a normal road",
      "🚒 Fire and police stations cost less in big towns: the bigger the area to cover, the less each station costs, and each one you build raises the price far less than before",
    ],
  },
  {
    version: "0.16.3",
    notes: [
      "⛰️ Roads can tunnel right through mountains now: a road heading into the rock comes out on the far side, through up to 1,500 of rock (it was 400). Look for ⛰️ Tunnel in your road choices. Tunnels longer than 400 cost extra 🧱, up to about twice a normal road",
    ],
  },
  {
    version: "0.16.2",
    notes: [
      "🚦 Traffic lights follow the traffic: green stays with the busier side until its queue has gone through, turns quickly when that side empties, and never leaves anyone on red for more than about 25 s. Cars on green don't slow for the line, and queues pull away faster",
      "💰 Changing an intersection's control now counts what you already paid toward a better one, and a cheaper one or removing it gives back half the difference",
    ],
  },
  {
    version: "0.16.1",
    notes: [
      "🚗 Fixed traffic locking up for good: cars no longer turn around in the middle of a road or pull into a road that's already full, a car waiting for space doesn't hold up the cars that would make it, and drivers stuck for a while turn another way",
      "🏘️ Road choices now include roads inside town that join two roads, not just roads that grow the town outward. A road inside town can pave over a few empty lots, never buildings",
      "🌆 From Metropolis on, you get 4 roads to choose from",
    ],
  },
  {
    version: "0.16.0",
    notes: [
      "🚦 Intersections! Tap where roads meet to add a 🛑 2-way stop, ✋ 4-way stop or 🚦 traffic light",
      "🚗 Traffic is real now: no more cars jumping away when they're stuck. Busy intersections without signs back up, and a 🚗 marker shows where",
      "😊 New happiness stat (top bar): smooth traffic keeps people happy, so they move in faster and pay more taxes. Jams do the opposite",
      "🚒 Cars pull over for fire trucks and police, who get right of way at every intersection",
      "🗺️ New 🚦 Traffic map view shows how busy every intersection is",
    ],
  },
  {
    version: "0.15.0",
    notes: [
      "🚒 Fire & police stations are much cheaper to build and upgrade",
      "⬆️ Level 2 stations cover a bigger area and respond faster. Level 3 adds a second truck or car and responds faster still",
      "💸 Don't want a special building? Sell it for a little 💰 and 🧱, from its sheet or from 🎒 Items",
    ],
  },
  {
    version: "0.14.1",
    notes: [
      "🔢 The top bar fits on every phone again: big numbers are shortened (1.2K, 45.6M) instead of cut off",
      "👥 The population chip shows how full your homes are with a little bar (orange when full). Tap it for the exact numbers",
    ],
  },
  {
    version: "0.14.0",
    notes: [
      "🚗 Your residents now have real days! Cars pull out of homes, drive to work, run errands and head home, following your phone's clock",
      "🌅 Mornings are for the commute, middays for errands, and at night people head out to parks and specials",
      "🛍️ Shoppers matter: everyone who stops at a shop spends 💰 there, so its bag fills faster while you play",
      "👆 Tap a car to see who's driving, where they live and work, and follow them home",
    ],
  },
  {
    version: "0.13.2",
    notes: [
      "🚚 Rearrange your town: tap any building, then Move or swap to send it to an empty lot or trade places with another building. Levels and savings go along, and it's free",
    ],
  },
  {
    version: "0.13.1",
    notes: [
      "💤 Your town now rests 15 minutes after your last tap (was 1 hour) – it grows when you're playing",
    ],
  },
  {
    version: "0.13.0",
    notes: [
      "🏗️ You decide where your town builds! New homes, shops and factories now land in 🎒 Items instead of building themselves",
      "🟩 Tap any empty lot to pick what goes there, or place them from 🎒 – your town still decides what it needs",
      "✨ In a hurry? \"Place them all for me\" in 🎒 builds everything on random empty lots",
    ],
  },
  {
    version: "0.12.1",
    notes: [
      "💬 Tell us what you think! ⚙️ Settings → 💬 Send feedback: pick your favorite look, rate the game and leave a note",
    ],
  },
  {
    version: "0.12.0",
    notes: [
      "🧊 Try the new 3D look! Turn it on in ⚙️ Settings → Look & feel, and switch back any time. Tell us which one you like better",
      "🏙️ In 3D every home, shop and factory has its own shape per level, with sunshine, shadows, rivers, bridges and snowy mountains",
      "🔍 New map views (3D look): tap 🗺️ to color your town by zone or by level, or see where fire and police reach",
      "⬆️ Little badges show each building's level, and a green arrow means you can upgrade it right now",
      "🌗 Day and night follow your clock in 3D: windows and street lamps light up after dark",
      "✨ A fresh, cleaner look for menus and buttons, coins that fly to your wallet, and optional sounds (⚙️ Settings)",
    ],
  },
  {
    version: "0.11.0",
    notes: [
      "🚒🚓 Fire & police! From Town on, 🔥 fires and 🦹 robberies break out while you play. Build stations (tap 🛡️ at the top) and their trucks and cars race to help",
      "🔥 A fire nobody puts out costs the building a level, and a small one burns down. Robbers walk off with a shop's 💰",
      "💸 Stations cost upkeep: covering your whole town takes about 20% of your income. Upgrades add vehicles and a faster response",
      "🛡️ Good coverage raises ✨ appeal – from City on, poor coverage lowers it",
      "🚒 A Fire Station from a scan is now a free level-2 fire station",
      "💤 Your town only runs while you play, and for 1 hour after your last tap – even if the app is left open",
    ],
  },
  {
    version: "0.10.0",
    notes: [
      "🗺️ Pick your land when you start a new town: Woodland, Beach, Grand River, Mountains, Great Bay, Lake Country or Islands",
      "🌊 Towns can grow beside oceans, rivers and lakes, with sandy beaches, rolling hills and snowy peaks",
      "🌉 Roads can bridge rivers and channels, and tunnel through mountains",
      "🎲 Every map is one of a kind – start two Beach towns and you'll get two different coastlines",
      "🌲 Your current town keeps its forest exactly as it is",
    ],
  },
  {
    version: "0.9.1",
    notes: [
      "🏡 New homes: a cottage with a picket fence grows into a row of townhouses, then an apartment block with solar panels",
      "🏪 New shops: a corner shop with a striped awning becomes a supermarket with its own parking lot, then a glass office tower",
    ],
  },
  {
    version: "0.9.0",
    notes: [
      "🛣️ You choose where roads go! When you have enough 🧱, pick one of 2 ghost roads on the map – each shows how many new lots it opens",
      "🏙️ From City on, you get 3 roads to choose from",
      "⏸️ Road building waits for your pick, even while you're away – your 🧱 keeps piling up meanwhile",
    ],
  },
  {
    version: "0.8.0",
    notes: [
      "🏭 Factories! From Town on, some job buildings become factories that make 🧱 – tap their 📦 crates (the 🚚 collector grabs them too)",
      "🏟️ Special buildings got real 3D models: a spinning Ferris wheel, splashing fountain, Sky Tower with a revolving restaurant, a stadium doing the wave and more",
      "✨ Tap a special building for its new info card",
      "🎒 Place specials on top of homes and shops to replace them, or send a placed special back to your bag",
      "💰 Big numbers now read 1.2M and 3.4B instead of piling up as thousands of K",
      "🌙 Your town keeps growing for 1 hour while you're away (was 3) – check in more often",
      "🏪 Shops earn coins half as fast, so they take about twice as long to fill up",
    ],
  },
  {
    version: "0.7.0",
    notes: [
      "📷 Scans and the 🎁 daily gift now grow with your town – a scan is worth about a third of a road at any size",
      "🌉 Three new tiers past Megalopolis: Metroplex (2,500 people), Capital (5,000) and Global City (10,000), each with a big 🧱 reward",
    ],
  },
  {
    version: "0.6.3",
    notes: [
      "💰 A shop's money bag appears once it's a quarter full, so every tap is worth it",
    ],
  },
  {
    version: "0.6.2",
    notes: [
      "🚚🚚 Megalopolis towns hire two collectors at once – they start on opposite sides of town",
    ],
  },
  {
    version: "0.6.1",
    notes: [
      "🏪 The market now restocks every 6 hours – check in more often for more materials",
      "🚚 The collector is easier to spot: a green armored truck with a gold halo, and a 🚚 button that follows it",
    ],
  },
  {
    version: "0.6.0",
    notes: [
      "🚚 Hire the collector in 🏪 Market: it drives past every shop and collects the 💰 for you (keeps 15%). Unlocks at Town",
      "🔄 Twist with two fingers to rotate the map – tap 🧭 to point north again",
    ],
  },
  {
    version: "0.5.0",
    notes: [
      "⚖️ Steadier growth: people move in more gradually, and each new road costs a bit more than the last",
      "🏪 The market now has a daily stock – one road's worth of materials, restocked every day",
      "⬆️ Upgrades cost more and unlock at Town (40 people) and City (120 people)",
    ],
  },
  {
    version: "0.4.0",
    notes: [
      "🏆 Tap your tier badge (Hamlet, Village, …) to see the next milestone",
      "✨ Tap ✨ to see what appeal does and how to raise it",
      "🚗 Traffic now grows with your roads – big towns get up to 60 cars",
      "📰 This little \"What's new\" note, also in ⚙️ Settings",
    ],
  },
  {
    version: "0.3.3",
    notes: [
      "📱 iPhone Home Screen app: taps land where you tap, and the bottom bar fits the screen",
    ],
  },
  {
    version: "0.3.0",
    notes: [
      "🔑 New phone? Sign in with a 6-digit code from your email",
      "🏆 The leaderboard shows each town once, starting at 10 people",
    ],
  },
];

// -1, 0 or 1, comparing "1.2.3"-style versions.
function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}
