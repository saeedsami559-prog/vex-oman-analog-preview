# VEX upgrade: nine improvements (prompt for Claude Code)

## Objective
Implement the nine improvements below in Oman Analog Explorer / VEX Scout. The site already has many
features. This upgrade is about **evidence and focus**: proving the results, explaining disagreements, and
letting a visitor find the point within a minute. The project will be entered in an AI competition and may
be shown to companies, so judges must be able to check every claim.

## Repository and branch (hard limits)
- Work ONLY in `saeedsami559-prog/vex-oman-analog-preview`, on the branch `vex-upgrade-9` (it exists and holds this file).
- NEVER push to, or open a PR in, any other repository, including `Abdulmnom/NASA-Oman-Analog-Explorer`.
- Never commit to, merge into, or force-push `main`. The owner (Saeed) reviews the branch and merges it himself.
- Leave the other branches (`*-results`, `grid`, `power`, ...) alone.

## Starting state (checked 26 Dec 2026, main at 4ae2b82)
- `web/`: React 18 + TypeScript + Vite, HashRouter, Leaflet, Recharts, plain CSS in `web/src/styles.css`. 349 tests pass, build passes.
- `analysis/`: Python, 67 tests pass. `api/`: Vercel functions. English and Arabic (RTL) in `web/src/i18n/{en,ar}.json`.
- Already present. Extend these, do not rebuild them:
  - GO / CONDITIONAL / NO-GO: `decide()` and `preScreen()` in `web/src/lib/scout.ts`
  - AI opinion and reasons: `web/src/lib/scoutAi.ts`, `components/scout/AiExplain.tsx`, trained in `analysis/src/analog/scout_ai.py`
  - Judges' tour: `web/src/lib/judgeTour.ts`; trust page: `pages/Trust.tsx`; flight log: `lib/missionLog.ts`
  - Offline service worker: `web/public/sw.js`; live distances and light speed: `web/src/lib/orbits.ts`
  - Page list: `web/src/lib/pages.ts`; metric provenance: `analysis/src/analog/provenance.py`
  - `lib/fieldNotes.ts` is descriptive text about sites, NOT field observations. Do not mix the two.

## Rules for all nine
1. Read the relevant code first. If part of an item already exists, extend it and say so in the final report.
2. Never invent data, sources, field observations, citations or test results. Unknown stays "not available", with a reason.
3. Published scores, ranks and verdicts must not change, except where item 3 explicitly allows it.
4. Every new string exists in both `en.json` and `ar.json`, in natural Arabic. Check RTL, dark and light themes, 375 px and 1440 px, keyboard use and visible focus.
5. Keep the current visual style. No new runtime dependency unless an item cannot be done without it; explain any you add.
6. Put logic in `web/src/lib/` with unit tests, and keep components thin. Smallest complete change; no unrelated refactoring.
7. No secrets in code. No new tracking. Field data stays on the device unless the user exports it.

## Work, in this order

### A. Item 7: one rules file
- Create one JSON file that both the web app and Python read. Move into it the thresholds of `decide()` (15% / 50% rank, 40% / 15% safe ground, 1% / 5% footprint, 450 km, 3% water), the 10° and 25° slope limits, and the AI bands (60 / 35, match 0.5, differ 0.8).
- Each rule: `id`, value(s), unit, meaning in EN and AR, `basis` = `"sourced"` or `"team_assumption"`, and `source` (title + URL) when sourced.
- Mark a rule `sourced` only after opening the source and confirming it supports that number. Otherwise use `team_assumption`. An honest assumption is better than a weak citation.
- Show the rule ID and its basis beside each criterion in Scout, and the full table on Methodology.
- Done when: no duplicate of these numbers is left in the code, a test validates the file's structure, tests cover each threshold at, just below and just above its limit, and a test proves that every cell's verdict is unchanged for Moon and Mars.

### B. Item 9: data fingerprints
- A script generates a manifest of the published data files (`web/public/data/*.json` and the grid atlases): path, bytes, SHA-256, dataset source, and generation date where recorded. Write "not recorded" where it is unknown.
- Show it on Sources with a "Verify in my browser" button that recomputes the hashes with Web Crypto and reports match / mismatch.
- Add a check command and a test that fail when a data file changes without the manifest. Text in the UI must say what this proves: the file is unchanged since the manifest was made, not that the data is correct.
- Regenerate it LAST, after any item that changes data.

### C. Item 3: a stronger, honest AI test
Known result: when each known analog site is hidden, 8 of 10 Moon sites land in the top 10% of Oman's cells, but only 3 of 10 Mars sites do.
- Fix the evaluation first: in `enrich()` the mean and standard deviation include the hidden example. Recompute them per fold without it, and report before and after.
- Compare the current model (k = 3, six features) with simple baselines on identical folds: random, terrain only, climate only, and nearest single example. Report for each body: median percentile, share in the top 10%, and a bootstrap interval. State clearly that n = 10 is small.
- Analyse the failures (Atacama, Lanzarote, Supramonte, HI-SEAS, Death Valley). One hypothesis to test, not assume: "Mars analog" mixes different kinds of place (desert, cave, lava, habitat), so one similarity score may not suit all of them.
- Do NOT tune features, k or weights to raise this number, and do not drop failing sites. If a pre-stated change is clearly better on the same folds, describe it as a proposal in the report and leave the live model as it is; the owner decides.
- Only the validation figures may change in the published data. Show the comparison on Trust, including any baseline that beats our model, and correct every page, pitch line and saved assistant answer that repeats an outdated figure.
- Done when: one command reproduces the table with a fixed seed, and tests prove the hidden example never influences its own fold.

### D. Item 2: "Why do the two opinions differ?"
- When the rules and the AI disagree on a cell, show a short card: what each one measures, the two or three facts behind the gap, and what a field team should check there to settle it.
- Main case: the Jebel Shams cell ranks #4 of 449 for the Moon on terrain but #301 in the AI opinion. The terrain rank uses slope, roughness and relief against the lunar target; the AI also uses climate and compares with places experts chose on Earth. Build the explanation from the cell's stored values, not hard-coded text.
- Rank and verdict are different things: never present a high rank as a GO. When they agree, say so in one line.
- Add a map filter "opinions differ". Test agreement, disagreement in both directions, and missing AI data.

### E. Item 6: "What would change this decision?"
- For each criterion that is not a pass, show its current value, the limit, and the gap in plain words. Then state the smallest set of criteria that would have to change to reach the next verdict.
- Call `decide()` to verify every statement; do not write a second copy of the logic.
- Separate what can change (choosing another spot, access planning) from what cannot (terrain, rank). Never suggest that a team can "fix" terrain.
- Property test: applying the stated change through `decide()` always gives the promised verdict, for every cell.

### F. Item 4: readiness calendar
- For a selected cell, a 12-month strip: suitable / caution / not suitable, with the reason for each month on tap and as text. Add a month selector that colours the Oman map.
- Use the NASA POWER climatology already in the repo (`data/processed/grid/nasa_power_cells.json`; `env.t2m_monthly` and `env.wind_monthly` in the grid). Inspect which other monthly values exist before designing the rules.
- Put the thresholds in the rules file from item A, with the same `basis` honesty. Heat limits need particular care: monthly mean temperature is not daytime peak, so say so and never present this as a safety clearance.
- Label it "typical climate, 2001-2025, not a forecast", and note the coarse POWER grid. Keep it consistent with the existing "best months" text. It does not change the GO / NO-GO verdict.

### G. Item 1: field check mode (the most important item)
- A mobile-first page at `#/field`, linked from Scout, Mission and the flight log, that works with no signal after it has been opened once.
- Flow: choose a cell or use GPS → record observations → save → compare.
- Record: time, position and GPS accuracy, slope (typed in; device tilt optional), ground type, roughness, vegetation or buildings, signs of water, access, photos, free notes, observer name (optional).
- **Observe before you see:** hide the site's prediction until the observation is saved, so the record is not biased. Then show predicted vs observed for each item: agrees / differs / cannot compare. Say that one point is not a 27 km cell.
- Store in IndexedDB (photos resized), not localStorage. Export and import JSON, plus CSV and a printable report. Warn before export that the file contains exact location and photos. Handle denied GPS, a full disk and a page reload in the middle of a form.
- Precache what this page needs in `sw.js`, bump its `VERSION`, and show "ready offline" only when the files really are cached.
- Trust gets a "Field checks" section that says "No field visits recorded yet" until real, reviewed records are added to a data file in the repo. Any demo record must be labelled as a demo and never counted.
- Include a one-page field protocol (EN + AR): how to choose points, how many, what to photograph, basic desert safety.

### H. Item 8: fly with Mars delay
- An optional "Mars delay" switch in the drone view. Commands take effect after the one-way light time from `orbits.ts`, and the picture returns after another one-way delay. Show the command queue and a countdown.
- Include time compression (for example ×60) and always show the factor beside the real delay. Add a Moon option using the Moon distance.
- Off by default; normal flight, autopilot, scan and the judges' tour must behave exactly as before. Test the queue with a fake clock, including switching it off in mid-flight.

### I. Item 5: three clear paths on Home
- Below the hero, three choices: **Judge** (the tour, Trust, the disagreement card), **Company** (check land, tower siting, For companies), **Student / teacher** (lesson, game, NASA live). Each shows at most three steps.
- Move the 15-card directory into a collapsed "All pages" section. No page or existing link is removed.
- Add a "For judges" section at the top of the README: live link, a 60-second walkthrough, the evidence, the known limits, and how to run the tests.
- Add the new features to the judges' tour only if it stays near three minutes. If you touch the tour, keep its tests passing and do not leave new lines without a matching voice in either language.

## Permissions
- Go ahead without asking: read, edit and create files in this repo, install the existing dependencies, run tests and builds, commit, and push to `vex-upgrade-9`.
- Stop and ask Saeed: anything touching `main` or another repo, deleting pages or data, paid services or new keys, changing published scores or the live AI model.
- If one item is blocked, record why, finish the others, and do not fake a result.

## Verification
- After each item: `cd web && npm test && npm run build`, and `cd analysis && PYTHONPATH=src python -m pytest -q` when Python or data changed. Then one commit per item, named `Item N: ...`, and push.
- At the end, open the built site in a browser and check Home, Scout, Trust, Sources, Methodology and Field in English and Arabic, on phone and desktop widths, with no console errors. Test Field with the network off.

## Final report
Write `docs/upgrade-9-report.md` in Arabic and give the same summary in chat: a table of the nine items (done / partly / blocked), what already existed, before-and-after AI test figures, test counts, assumptions that need a source, and what Saeed must do himself (field visit, review, merge). Claim only what a command or a browser check showed.
