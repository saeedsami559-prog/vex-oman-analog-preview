# Oman Analog Explorer: technical note

Team VEX, University of Technology and Applied Sciences, Al Musannah · NASA Space Apps Challenge 2026, Challenge 10

## 1. Question
Which places in Oman resemble the Moon's south-pole base regions and Mars landing sites, how strongly, and on what
evidence; and can the same open data serve people in Oman?

## 2. Data
Earth: NASADEM (30 m), Copernicus DEM (backup), EMIT L2A (60 m), ASTER, MODIS albedo and land-surface temperature,
NASA POWER climatology (2001-2025), ESA WorldCover 2021, JRC Global Surface Water, Overture buildings, JRC GHSL
heights, OpenStreetMap roads. Mars: MGS MOLA (463 m), MRO CRISM, HiRISE DTMs, THEMIS, TES. Moon: LRO LOLA. Live
layers from NASA GIBS (MODIS, GPM IMERG, VIIRS Black Marble, Landsat WELD), NASA Trek, EONET, CelesTrak. Every
dataset is listed with product ID, resolution and licence on the Sources page; missing values stay missing.

## 3. Methods
**Similarity index.** Terrain (slope, roughness, relief), mineralogy (serpentine, carbonate, chloride, olivine
indicators) and surface (albedo, thermal inertia) criteria are normalised on fixed ranges at a common 463 m scale
and combined with user-adjustable weights; a confidence value drops when data are missing or resolutions differ.
A weight-sensitivity test enumerates every weight combination on a 0.1 grid and reports how stable the ranking is.

**VEX Scout.** Oman is split into 449 cells of 0.25° (about 27 km). Each cell is scored against the Mars targets
and the lunar south pole on terrain; a decision rule gives GO / CONDITIONAL / NO-GO from science rank (top 15 %
pass) and safe ground (share under 10° slope, 40 % pass). A k-nearest-neighbour model on terrain and climate,
trained on places space agencies used for analog work, gives a second opinion.

**Check my land.** A generalised additive model (explainable, per-feature curves) trained on 615,453 mapped
buildings learns what built-on land looks like; fixed rules check floods and wadis (JRC water, drainage), slope,
road access (OSM) and heat (MODIS LST). The flood illustration uses HAND (height above the nearest drainage) on a
D8 flow network.

**Tower siting.** Radial line-of-sight sweep on NASADEM with the Earth's curvature and standard refraction
(k = 4/3); coverage, buildings and towns in sight; a grid search for the best sites; ground profiles.

**Spot the Station.** SGP4 on the current two-line elements; a pass is visible when the sun is below −6° at the
observer and the station is outside the Earth's cylindrical shadow.

## 4. Validation
* Analog AI, leave-one-out on honest folds (the feature scale and the cell scores are recomputed without the
  hidden site): each known analog site is hidden and scored against all 449 cells. Moon analogs: 8 of 10 land in
  the top 10 % (median percentile 97.2); Mars analogs: 3 of 10 (median 54.8), so the Mars second opinion is weaker
  and is shown as such. On the same folds a climate-only baseline does better (Moon 9 of 10, Mars 5 of 10); with
  n = 10 the bootstrap intervals overlap widely. Full table: docs/ai-eval.md, live on /#/trust.
* Land model, 5-fold spatial cross-validation by 1° blocks: AUC 0.838, 0.779, 0.869, 0.872, 0.897 (mean 0.851);
  a gradient-boosting reference reaches 0.868.
* Method checks and more than 300 automated tests run on every change (scores, decisions, viewshed, flood, orbits,
  AI reply validation), with type checking and a full build.

## 5. Limits
Orbital screening only (30-463 m pixels); not a soil test, engineering study or permit; line of sight is not a
radio model; building heights are estimated; the AI assistant can err and is labelled. Field visits are the next
step to confirm or correct the scores.

## 6. Reuse
Code under Apache-2.0. The 449 cells are downloadable as GeoJSON (CC BY 4.0) from the Sources page.
