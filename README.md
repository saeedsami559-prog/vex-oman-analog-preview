# Oman Analog Explorer

**NASA Space Apps Challenge 2026 — Ibra**
Challenge: *Identify Earth Locations that Analog the Permanent Moon Base Locations and Mars*

## For judges (3 minutes)

Live site: https://vex-oman-analog-preview.vercel.app — on the home page choose **"I am a judge"**.

1. **One honest disagreement.** Scout → the Jebel Shams cell for the Moon: terrain rank #4 of 449, AI #301.
   The card *Why do the two opinions differ?* explains it from the stored values, and *What would change this
   decision?* shows the smallest change to the next verdict (checked by the same rules).
2. **The evidence, including what does not flatter us.** Trust → the AI tested with honest leave-one-out
   folds: Moon 8/10 sites in the top 10 %, Mars 3/10. A climate-only baseline does better than the model for
   both bodies, and we say so (`docs/ai-eval.md`, reproduce with `python -m analog.ai_eval`).
3. **How it would be checked on the ground.** `#/field` works offline: record first, the prediction stays
   hidden until you save, then *agrees / differs / cannot compare*. No field visits are recorded yet.

Every threshold is in one file (`web/src/data/rules.json`, shown on Methodology) and every data file has a
SHA-256 fingerprint you can verify in your browser (Sources). All thresholds are team assumptions until a
source is added; every number is from real data or labelled as an estimate.

An interactive website that compares Omani field sites with Mars landing regions (primary) and the
lunar south pole (secondary, terrain only), using NASA data and an open, adjustable similarity index.
Every score comes with a confidence value and every site card lists differences and data limits —
we never claim a site is "just like Mars".

| Oman site | Compared with | Why |
|---|---|---|
| Samail Ophiolite (Wadi Tayin) | Jezero Crater / Nili Fossae | serpentine + carbonate |
| Umm as Samim sabkha | Terra Sirenum chloride deposits | salts in a hyper-arid basin |
| Sharqiya (Wahiba) Sands | Nili Patera dune field | dune form |
| Dhofar desert (AMADEE-18) | — (all Mars targets) | reference site used to validate the index |
| Jebel Shams / Wadi Ghul | Lunar south pole (Shackleton rim) | slopes & relief only |

## How it works

```
NASA data ──► analysis/ (Python) ──► data/processed/sites.json ──► web/ (React, static)
               metrics + index          small JSON, in git          reads JSON only
```

* Python computes raw metrics **once** per site and writes JSON — no server, no database.
* The similarity formula exists in **both** Python (`analysis/src/analog/similarity.py`) and
  TypeScript (`web/src/lib/similarity.ts`) because users change weights in the browser.
  A parity test runs the same cases through both and fails if they ever differ.
* Terrain is compared on a **common 463 m grid** — mixing 30 m and 463 m data directly is misleading.

> **Status:** every metric value comes from a named NASA dataset via `python -m analog.compute`
> and carries its provenance (dataset, version, product IDs, dates). No values are written by hand.
> Values that cannot be computed yet are `null` with a reason in English and Arabic (for example
> Dhofar has no cloud-free EMIT pixels; chloride and Earth thermal inertia have no cited calibration). See `docs/data-sources.md`.

## Quick start

### 1 · Analysis (Python ≥ 3.11)

```bash
cd analysis
python -m venv .venv
.venv/Scripts/activate            # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
python -m analog.export           # (from analysis/, with src on PYTHONPATH — see below)
pytest
```

`python -m analog.export` needs `src/` on the path: either `pip install -e .` once, or run
`PYTHONPATH=src python -m analog.export` (PowerShell: `$env:PYTHONPATH="src"; python -m analog.export`).

### 2 · Website (Node ≥ 20)

```bash
cd web
npm install
npm run dev        # http://localhost:5173
npm test           # Python <-> TypeScript parity test
npm run build      # static site in web/dist
```

### 3 · Real data (Phase 1)

```bash
pip install -e ".[download]"      # earthaccess, rasterio, xarray
python -m analog.download.fetch --all --list-only          # coverage check for every site
python -m analog.download.fetch --site samail_ophiolite --product EMIT
```

Earth products need a free [NASA Earthdata Login](https://urs.earthdata.nasa.gov/). Put an Earthdata
user token in the git-ignored `.env.local` at the repo root as `EARTHDATA_TOKEN=...` (the older name
`ETHINA_LOGIN` also works); `analog.compute` passes it to earthaccess.
Mars/Moon products are searched through the PDS ODE REST API (no login).
**Decision point:** if EMIT or CRISM do not cover a site, change the site before more UI work.

### 4 · Terrain map layers (DEM, slope, drainage)

```bash
python -m analog.layers           # all Earth + Mars sites -> web/public/layers/<site>/
```

Reads the same NASADEM (30 m) and MOLA (463 m) DEMs as the scores, over a wider context window, and
writes elevation (hypsometric tint + hillshade), slope classes, and topographic drainage
(Priority-Flood fill + D8 flow accumulation) as PNG overlays plus a `meta.json` with the legend values.
Drainage shows where water *would* flow on today's surface, not where water is. No layers for the Moon.

### 5 · Field environment (NASA POWER, context only)

```bash
python -m analog.environment      # data/processed/environment/nasa_power/*.json -> web/public/data/environment.json
```

The six raw NASA POWER Climatology API answers (v2.10.1, Jan 2001 – Dec 2025, community RE) are kept
unchanged in `data/processed/environment/nasa_power/`; each output entry carries its exact request URL.
The script only adds rain per year (PRECTOTCORR × 365) and the coolest three-month window. These values
appear on site pages, in the Analog Atlas and in the mission plan. They are **not** part of the score:
there is no matching Mars climate source in the pipeline yet, and a POWER grid cell (0.5°–1°, roughly 50–100 km) is much
coarser than the analysis windows.

## Repository layout

```
oman-analog-explorer/
├── docs/              methodology.md · data-sources.md · sites.md
├── analysis/          Python — runs once, outputs JSON
│   ├── config/        earth_sites.yaml · target_sites.yaml · weights.yaml
│   ├── src/analog/    download/ · metrics/ (terrain, mineralogy, surface) · normalize · similarity · export
│   ├── notebooks/
│   └── tests/         incl. fixtures/parity_cases.json
├── data/
│   ├── raw/           not in git (large)
│   └── processed/     sites.json + metrics/ (small, in git)
├── web/               React + TypeScript + Vite
│   ├── public/data/   copy of sites.json
│   └── src/           pages/ · components/{map,charts,site,similarity}/ · lib/similarity.ts · i18n/{en,ar}.json · types/
└── presentation/      slides, video script, images
```

## Deploy

* **Vercel (live site):** `vercel.json` builds `web/`; `main` deploys to https://vex-oman-analog-preview.vercel.app and every branch gets a preview URL.

* **GitHub Pages:** `.github/workflows/deploy.yml` builds `web/` and publishes on every push to `main`
  (enable *Settings → Pages → Source: GitHub Actions*).
* **Firebase:** `cd web && npm run build && firebase deploy` (`firebase.json` points at `web/dist`).

## Team

| | Role |
|---|---|
| Abdulmunim | Data & analysis, project manager |
| Saeed | Frontend |
| Abdulrahman | Methodology & integration |
| Narjis | Story & presentation |

---

## VEX Scout: three views

`#/scout` has three tabs.

### Explore (Moon/Mars analogs)
All of Oman in 449 cells of ~27 km, scored against Mars and Moon terrain, with a WebGL drone over NASADEM terrain, Esri imagery and Overture buildings, a scan and a GO / CONDITIONAL / NO-GO decision.

### Check my land (`#/scout?tab=land&lat=..&lon=..`; the old `#/land` links redirect here)
- **Choose the plot:** tap the map (mouse or touch), paste coordinates (decimal or degrees-minutes-seconds), paste a Google Maps link (`@lat,lon`, `!3d..!4d..`, `?q=`, `/search/`, `/dir/`), or use your location. Short `maps.app.goo.gl` links are resolved by `api/resolve.mjs` (Google hosts only); if that fails, the page asks for coordinates.
- **The drone flies there** and scans the plot.
- **Report** (side panel; a bottom sheet on phones): a one-line verdict in plain words, the place (named only within 2.5 km, otherwise "23 km from Rustaq"), coordinates with a copy button, the AI score as "top X %", the factors pushing it up and down, flood/wadi, slope, road and heat checks, and the drone scan. Print and share links.
- **AI model** (`analysis/src/analog/land_model.py`): an explainable generalised additive model of where people in Oman have built, trained on 615,453 Overture buildings with terrain (NASADEM), wadis, surface water (JRC), heat (NASA MODIS) and access (OpenStreetMap, GeoNames) at ~217 m. Spatial 5-fold CV AUC 0.851 (gradient-boosting reference 0.868). Browser/Python feature parity is tested (`web/src/lib/land.test.ts`).
- A first screening from satellite data, **not a soil test or a permit**.

### Tower siting (`#/scout?tab=tower&lat=..&lon=..&h=45`)
Place a telecom tower (30 / 45 / 60 m). A Web Worker sweeps radial lines of sight over the NASADEM heightmap with Earth curvature and refraction (k = 4/3), paints the coverage on the map and under the drone, and reports the area, the share of the cell's buildings and GeoNames towns in sight, and road access and flood checks at the site. **Line of sight only, not a radio propagation model.**

The tower tab also has: example sites to start from; **Find the best sites** (the worker scores a grid of candidate sites by how many of the cell's buildings each one sees and lists the top three, kept apart); a **second tower** (place one of the best sites as a second antenna, or search for the site that sees the most of what the first one misses; the coverage, buildings and towns then count both towers); a **height curve** (share of buildings in sight at 15 to 100 m at this site); and the towns out of sight with a **ground profile** to each one (the ground with the Earth's curve, the line of sight, and where it is blocked).

### Building heights (JRC GHSL)
Only 974 of 615,453 Overture buildings have a mapped height. `analysis/src/analog/grid_heights.py` (GitHub Actions: push to `heights`, results on `heights-results`) reads the JRC GHS-BUILT-H R2023A average net building height (100 m, 2018) for Oman from the cloud-optimised GeoTIFF on AWS Open Data with HTTP range requests, and gives each footprint without a height `ANBH x clamp((area / median area in its pixel)^0.25, 0.7, 1.5)`, clamped to 3-250 m and rounded to 3.3 m storeys. Result: 974 real, 543,996 estimated, 70,483 default. The height byte uses encoding v2 (up to 251 m). The drone seats each building on the lowest ground under its footprint, removes the roof lumps the surface model puts into dense city ground, and draws buildings at their true height (terrain stays 1.6x exaggerated); towers above 20 m get glass facades and rooftop plant.

## Ask VEX: the AI assistant

VEX is a small SVG drone in the corner of every page (it can be made small or hidden; the choice is remembered). It blinks, follows the pointer, listens while you type and spins its rotors while it thinks. Tap it to chat in English or Arabic.

- `api/ask.mjs` (Vercel Function) sends the question, the page context (the project's own data, the current Scout cell, land report or tower report) and recent history to the AI and asks for a structured reply `{ answer, mood, point_to }` (Gemini: a JSON response schema; Claude: a forced tool call); the reply is validated (`api/_lib/vex.mjs`). As in the Smart Plant Pot, it uses **Google Gemini** when `GEMINI_API_KEY` is set (free tier available), otherwise Claude when `ANTHROPIC_API_KEY` is set. VEX acts out the mood (an excellent plot: sparkles; a wadi: a worried head-shake; a GO scan: an excited spin) and can fly to the element it talks about.
- **VEX does what you ask** (`web/src/lib/vexActions.ts`, tested): "Take me to Jebel Shams and show the hazard layer", "Take off and scan", "Show Mars near Nizwa", "Check the land in Nizwa with floods", "Put a tower in Ibra", "Open the atlas", "What did you do?". Plain commands in Arabic or English are understood in the browser without the AI (instant, and they work when the AI is busy); otherwise the AI may return the same `actions`, checked against a whitelist on the server and in the browser. Places come only from the project's sites and the GeoNames towns of Oman, never from coordinates the AI gives. VEX can open every page, go to a place in VEX Scout, switch Moon/Mars, the map layer and the colouring, fly the drone (take off, scan, photo, mark, survey, cinematic view, land, return home), and open Check my land or tower siting at a place. VEX can also move VEX Scout's start point ("make Nizwa the start point", "start from here", "back to the default"): by default Scout opens over Muscat (23.5752° N, 58.3633° E) and the drone takes off from that spot (`web/src/lib/scoutStart.ts`, kept in the visitor's browser). Each step done appears in the chat with ✅ and in a "What I did lately" list. It can only do what the visitor could do with a click in their own browser: nothing is sent to or changed on a server.
- **Words in step with the voice** (as Minty does in the Smart Plant Pot): with the voice on, an answer shows "…" while the child voice gets ready, then its words appear as the audio plays, never ahead of it (`speak` reports how much has been said); the speech bubble and the presentations work the same way. If the voice is not ready within 9 s, or not available, the words are typed out quickly instead.
- Safety and cost: 500-character question limit, 10 requests per minute per IP (per function instance), `max_tokens` 500, a 20 s timeout, the cheap model by default, no personal data sent, and a system prompt that ignores instructions inside user text. Every answer is labelled as AI-generated.

### VEX the screen pet (`web/src/lib/vexPet.ts`, `vexTalk.ts`)
Calm by design: VEX stays where it is and only moves when you ask.
- **Double-click (or double-tap) an empty spot** of the page and VEX flies there and stays; the spot is remembered between pages and visits. Double-clicks on text, buttons, maps or the drone view are left alone.
- **Pick it up** and carry it anywhere; shake it while carrying and it gets dizzy (spiral eyes). Tap it to open Ask VEX, missions and news.
- It **naps where it is** (eyes closed, slow rotors, "Zzz") when nobody moves for a while, and wakes up when you do.
- It **talks**: a word about each page, live notices (with their source), mission ideas and fun facts, in English and Arabic. When it explains a report it does not fly around: the part it talks about gets a glowing frame.
- "Free flight" can be switched off in the chat header; `prefers-reduced-motion` keeps VEX in its corner.
- (A first version chased the pointer and wandered by itself; testers found it distracting, so it was changed.)

### Fly it yourself, guided tours and VEX presenting
- **Oman in pixels** on the Check-my-land and Tower maps: the same ~27 km cells as VEX Scout, coloured for the page's purpose (built-up share from ESA WorldCover for land; mapped buildings from Overture for towers). Click a cell to zoom in; zoomed in, the grid fades so the plot or tower can be placed precisely. The drone views also carry Scout's Oman radar.
- **Phone and iPad:** the touch sticks of VEX Scout (Mode 2: left stick height and turn, right stick move and slide) show on touch screens and can be switched on anywhere with "Touch sticks"; a game controller works too. On phones the readout sits between the radar and the map, and the report sheet shrinks to a thin bar while the drone view is on screen.
- **Drone controls in Check my land and Tower siting** (`web/src/components/scout/DroneControls.tsx`): take off and land, hold 30/60/120/300 m, drone or chase camera, photo, scan, back to start, plus the keys and touch sticks of VEX Scout, and a small HUD.
- **Layers as in VEX Scout** on the Check-my-land and Tower maps and in their drones (`web/src/lib/mapLayers.ts`, tested): satellite, terrain (NASADEM height with hillshade), hazard map (slope and roughness, wadi channels from JRC surface water), slope classes and ESA WorldCover ground cover, each with its key. On the tower map the line-of-sight coverage can be shown over any layer, with the computed ~27 km cell outlined. With the touch sticks on, the Oman map moves to the top corner so it never covers a stick.
- **Inspect a point** (🔎) on the Check-my-land and Tower maps: tap anywhere in the cell to read its height, slope, hazard level, ground cover and surface water (the same pixels the layers are drawn from); on the Tower map it also says whether the tower sees that point and draws the ground profile to it. The tower can be **dragged** on the map, and its height set with a **slider** from 10 to 120 m; the coverage is recomputed when you let go.
- **Simulate a flash flood** on Check my land (`web/src/lib/flood.ts`, tested): raise the water above the wadi beds (0-10 m, or press play) and watch which ground it reaches on the map and under the drone; VEX warns when it reaches the plot. HAND method (height above the nearest drainage: D8 flow on the ~109 m NASADEM heightmap, beds where at least 40 pixels drain or Landsat saw water). **An illustration of exposure, not a flood forecast.**
- **Beat VEX** on Tower siting: VEX picks its best site in secret (same line-of-sight search as "Find the best sites"); the visitor places towers and the best share of buildings in sight counts; reveal to compare.
- **Share the result**: a 1080x1350 picture drawn in the browser (terrain relief, the coverage or flood, the numbers, the data note and a QR code back to the same place), sent with the phone's share sheet or downloaded.
- **How we compute line of sight**: an interactive diagram (tower height, distance, a hill) with the same rule as the viewshed, d²/(2kR) for the Earth's curve with k = 4/3; on the Tower tab and the Methodology page.
- **NASA live layers** on the Check-my-land and Tower maps (`web/src/lib/nasaGibs.ts`, tested), from NASA GIBS with no key: today's MODIS Terra true colour (any day back to 2000), GPM IMERG daily rain with **"When did it last rain here?"** (reads the IMERG colour classes from the GIBS colour map, last 60 days), VIIRS Black Marble night lights 2016, and a **Landsat time machine** (WELD/GLS annual mosaics 1985, 1990, 1995, 2000) with a divider you drag on the map against today's imagery.
- **Judges' tour** (`web/src/lib/judgeTour.ts`): one button on the home page, seven stops in about three minutes; the tour opens the flood simulation, the time machine and the night lights by itself. Built like the tours in our Mansoorah and Smart Plant Pot projects: a bar at the top (title, n/N, progress, back, pause, next, voice, full screen, close), a glowing green frame that glides to the part of the page each line is about, and VEX's speech bubble beside it. Every line is pre-recorded (`web/public/voice`), and the words appear as the voice says them; with the voice off they are typed out instead. Between stops a short card names the next one. Keys: arrows or PageUp/PageDown, Space to pause, F for full screen, Escape to stop.
- **VEX speaks and listens** (`web/src/lib/voice.ts`): answers and presentations read aloud in Arabic or English, and questions by voice. The voice is Gemini text to speech through `api/tts.mjs` (the same `GEMINI_API_KEY`; a cheerful child of about 12, voice `Leda`, override with `TTS_VOICE` / `TTS_MODEL`), cached at the edge per sentence; when it is off or over its free quota, the browser's Web Speech voice takes over, pitched younger. Off by default.
- **Game: Earth, Mars or the Moon?** (`/play`, `web/src/lib/analogGame.ts`, tested): ten real NASA images in grey (Landsat via GIBS for Earth, Viking MDIM 2.1 and LRO WAC via NASA Mars and Moon Trek); guess the world, then see it in colour.
- **Walk as an astronaut** in VEX Scout: land and walk on the terrain under the gravity of Earth (9.81), Mars (3.71) or the Moon (1.62 m/s²); a standing jump at 2.6 m/s reaches v²/2g: 0.34 m on Earth, 0.91 m on Mars, 2.09 m on the Moon.
- **NASA live** (`/live`): **Spot the Station** (the ISS's passes over seven Omani towns or your location for 5 days, computed in the browser with SGP4 from the current orbital elements served by `api/iss.mjs`: CelesTrak, then ARISS, then wheretheiss.at; visible = sun below −6° and the station in sunlight; a sky-dome drawing of each pass and calendar files with a 10-minute reminder), **Today on Mars** (Perseverance's newest raw images through `api/mars.mjs`, with the Omani site most like Jezero in our scores), **natural events near Oman** from NASA EONET, and **citizen science** in the spirit of GLOBE Observer (your photo beside NASA MODIS over the same spot that day; photos stay on the device, with a link to the official app).
- **Install as an app** (web manifest and icons; an install button where the browser offers it, a hint on iPhone) and a **bottom tab bar on phones**, as in the Smart Plant Pot; on phones the top row of links gives way to one Menu button, so there is a single navigation. The 3D views stop drawing when they are off screen, so taps on the maps answer at once.
- **Plot health 0-100** on Check my land: 100 minus 15 per caution and 40 per risk among the four checks (`plotHealth`, tested); a summary of the checks, not a price or the AI score.
- **Calendar files** (`web/src/lib/ics.ts`, tested), as in Mansoorah: ISS passes, and a nine-day field visit in each site's coolest NASA POWER window.
- **WhatsApp** in the share window, and **ratings of VEX's answers** (👍 / 👎 with a reason) kept on the device and summarised for the team on the About page with a JSON export. VEX's News tab also shows the next visible ISS pass over Muscat and the newest EONET event near Oman.
- **Can we trust the results?** (`/trust`): the analog AI's leave-one-out test on honest folds (Moon analogs: 8 of 10 in the top 10 % of Oman's cells when hidden; Mars: 3 of 10), next to simple baselines on the same folds with bootstrap intervals; a climate-only baseline does better than the model for both bodies, and we say so (`python -m analog.ai_eval`, `docs/ai-eval.md`) and the land model's spatial cross-validation (AUC 0.851), read live from the data files, with the method checks and the limits.
- **Plan a rover route** in VEX Scout (`web/src/lib/rover.ts`, tested): waypoints on the cell's hazard map, length, steepest point, share on slopes over 25°, drive time at Perseverance's top speed (152 m/h, NASA), and a safer route by A* that keeps under 25°.
- **For teachers** (`/learn`): a printable 45-minute lesson for Omani schools that uses the site; **privacy and AI use** (`/privacy`): what is kept (only in the browser) and sent where; **open data**: the 449 cells as GeoJSON (CC BY 4.0) on the Sources page.
- **Global judging pack**: [docs/space-apps-submission.md](docs/space-apps-submission.md) (project text, demo script, criteria map, checklist) and [docs/technical-note.md](docs/technical-note.md).
- **Oman in space** (For companies): the National Space Policy 2023-2033, Etlaq Spaceport in Duqm (Duqm-1, December 2024), the first national satellite, AMADEE-18 in Dhofar, with official sources; **Omani cells most like the lunar south pole** beside NASA's nine Artemis III regions (Atlas); **saved AI answers** to common questions (`public/data/vex-saved-answers.json`, made by the live assistant and reviewed by hand) for when the AI is busy; a badge for the team's global qualification on the home page.
- **Navigation map** in the corner of every drone view: north up and centred on the drone, with the satellite image, the real building footprints coloured by height (white low, yellow over 10 m, orange over 20 m), the plot or tower and a scale bar; it zooms out as the drone climbs. Click it for the whole cell.
- **Guided tours with a purpose** (`web/src/lib/tours.ts`): the drone circles each stop low with the camera on it, and VEX says why it matters. Land: the plot, the nearest neighbours, the wadi, the road, the steep ground, then the house up close. Tower: round the antenna, the farthest town in sight, the nearest town hidden behind the hills.
- **VEX presents the report** (`web/src/lib/narrate.ts`): line by line in a speech bubble typed out on its screen, flying to the part of the page each line is about: the verdict, the place, the score, the problems first, then the good news and the drone scan. The text is the report's own, not AI; "Ask VEX" adds the AI for follow-up questions. If you scroll during a presentation, VEX keeps talking but stops moving the page.

### Crew card (the sign-in)
Inspired by the Smart Plant Pot's sign-in card, but for a space app with no server (`web/src/lib/crew.ts`, `components/crew/CrewModal.tsx`): join with a call sign (a nickname), a role and a destination. The card shows a rank that rises with missions (Cadet, Drone pilot, Commander, Mission director), and finished missions unlock gear for VEX (space helmet, Oman flag, gold star, gold rotors), as Sprout's Minty unlocks accessories with badges. No password, no account: the card stays in this browser; a crew code (`VEX1-…`) carries it and the mission progress to another device.

### Missions and news (no server, no AI)
- **Missions** (`web/src/lib/missions.ts`): twelve small challenges across the site (first flight, a GO scan for the Moon, a Mars scan, a plot to build on, a plot in a wadi, a tower that sees half of its cell's buildings, three analog sites, a question to VEX, beat VEX at tower siting, raise the water to 5 m in the flood simulation, score 8/10 in the Earth-Mars-Moon game, jump higher than 1 m under the Moon's gravity). Pages report what the visitor did; VEX celebrates finished missions. Progress is saved only in the browser (no account, no personal data).
- **News** (`web/src/lib/notices.ts`): live notices calculated in the browser from the data and today's date, each with its source: Earth–Mars distance and radio delay (JPL mean orbital elements), tonight's Moon phase, this month's field-season temperatures at the analog sites (NASA POWER), and the visitor's progress. None is written by AI, and they work offline.
- **Notifications:** optional, local browser notifications when a mission is finished while the site is open in another tab. There is no push server.

### Switch the assistant on (free, with Gemini)
1. Get a free key at **Google AI Studio** (https://aistudio.google.com/apikey).
2. In Vercel: **Project → Settings → Environment Variables**, add `GEMINI_API_KEY` for Production (and Preview if you want it on preview links).
3. Redeploy. `GET /api/ask` then answers `{"enabled": true, "provider": "gemini", …}`.
   A variable added after a deployment only reaches the next one: if `GET /api/ask` still says `"enabled": false`, check that the variable is on **this** project (vex-oman-analog-preview), spelled exactly `GEMINI_API_KEY`, ticked for **Production**, and that the redeploy shows **Ready**. Without a key, VEX answers the common questions from its built-in answers.

Optional: `AI_MODEL` (default `gemini-3.5-flash-lite`, the same as the Smart Plant Pot); `AI_PROVIDER=claude` with `ANTHROPIC_API_KEY` to use Claude instead (default model `claude-haiku-5-5`). Without any key, VEX says the assistant is off and everything else works.

Note on the free tier: Google limits how many requests a free key can make per minute and per day (VEX then says it is busy), and Google may use free-tier prompts to improve its products, so the chat asks visitors not to type personal information. VEX itself sends only the question and the page's own data.

## For companies, demo mode and offline use
- `#/companies`: use cases for landowners, telecom, oil and gas and space, business-model ideas and a WhatsApp contact. Presented as a prototype looking for partners.
- Demo mode for events: add `?demo=1` (e.g. `#/?demo=1`) or hold the logo for 1.5 s. It preloads six showcase plots and the analog highlights, answers suggested questions from saved answers on weak Wi-Fi, starts a kiosk tour after 60 s without input, and shows a QR code (made in the browser) to the live site. The Present page shows the same QR code.
- `public/sw.js`: a service worker keeps the site working offline after the first visit (page network-first, hashed assets cache-first, data and atlases stale-while-revalidate; the API and map tiles are never cached).

## Data sources and licences

| Data | Use | Licence |
|---|---|---|
| NASA NASADEM, MODIS, EMIT, ASTER, MOLA, HiRISE, CRISM, TES, THEMIS, LOLA, Diviner | Similarity scores, terrain, heat | NASA open data |
| ESA WorldCover, Copernicus DEM | Land cover, backup elevation | CC BY 4.0 |
| JRC Global Surface Water | Floods and wadis | CC BY 4.0 |
| JRC GHS-BUILT-H R2023A (Pesaresi & Politis 2023, doi:10.2905/85005901-3A49-48DD-9D19-6261354F56FE) | Building heights (estimated) | CC BY 4.0 |
| Overture Maps buildings | Footprints, land model | ODbL 1.0 |
| OpenStreetMap | Roads | ODbL 1.0 |
| GeoNames | Place names | CC BY 4.0 |
| Natural Earth | Border, governorates | Public domain |
| Esri World Imagery (Maxar, Earthstar Geographics) | Imagery on maps and under the drone | Academic demonstration with attribution (shown on every map) |

## Use of AI

- **In the product:** the "Why this place?" panel is our own explainable k-nearest-neighbour model (k = 3, six NASA-derived features), and Check my land uses our own explainable additive model; neither is generative, and their inputs and validation are shown on the site. "Ask VEX" sends the question and the page's own data to Google Gemini (or Claude by Anthropic, if configured instead) and labels every answer as AI-generated, naming the model; it is told to answer only from that data and to say when it does not know.
- **In development:** parts of the code (Python pipeline, React/TypeScript website, WebGL drone view), interface text and documentation were written with the help of Claude (Anthropic). Commits made with AI assistance are marked `Co-Authored-By: Claude` in the Git history. The team chose the idea, the data sources and the design, and reviewed and tested the output.
- **Data:** no number on the site is AI-generated. Every value is computed from the cited datasets; building heights are estimates from JRC GHSL and are labelled as such.
- **AI-generated audio:** VEX's spoken voice is AI-generated speech from Google Gemini text-to-speech (`api/tts.mjs`). The site says so next to the voice button, on the Privacy page and in the guided tours, and each audio file carries it in its metadata (WAV `LIST/INFO` comment and an `x-ai-generated` response header). Without the AI, the browser's own built-in voice is used.
- The website contains no AI-generated images or video. The VEX character is drawn in SVG by hand-written code.

---

## بالعربية — البدء السريع

1. **التحليل:** داخل مجلد `analysis` أنشئ بيئة Python وثبّت المتطلبات، ثم شغّل `python -m analog.export` لإنتاج `data/processed/sites.json` ونسخه إلى الواجهة، ثم `pytest`.
2. **الواجهة:** داخل مجلد `web` شغّل `npm install` ثم `npm run dev` وافتح `http://localhost:5173`. الأمر `npm test` يتأكد أن معادلة TypeScript تعطي نفس نتائج Python.
3. **البيانات الحقيقية:** شغّل `python -m analog.compute` لحساب المقاييس من بيانات ناسا مع توثيق مصدر كل قيمة، ثم `python -m analog.export`. لا توجد أي قيم مكتوبة يدوياً؛ القيمة التي لا يمكن حسابها تظهر "غير متاحة" مع السبب. قراءة EMIT تحتاج رمز NASA Earthdata في ملف `.env.local` باسم `EARTHDATA_TOKEN` (أو `ETHINA_LOGIN`).
4. **طبقات التضاريس:** شغّل `python -m analog.layers` لإنتاج خرائط الارتفاع والانحدار والتصريف لمواقع عُمان والمريخ في `web/public/layers`.
