# Space Apps 2026 · global judging pack (Team VEX)

Everything the team needs for the global round: the project-page text, the demo script, the judging map and a
checklist. Numbers here come from the live site and its data files; update them if the data change.

Live site: https://vex-oman-analog-preview.vercel.app · Code: this repository (Apache-2.0)

---

## 1. Project page text (paste into the Space Apps project page)

**Title:** Oman Analog Explorer: VEX finds Mars and the Moon in Oman, and helps people here on Earth

**High-level summary (≈150 words):**
Oman Analog Explorer answers Challenge 10 by turning open NASA data into a working map of where Oman resembles
Mars and the Moon, and why. A transparent similarity index compares Omani sites with Mars and Moon targets on
terrain, minerals and surface properties (NASADEM, EMIT, ASTER, MODIS against MOLA, CRISM, THEMIS, TES, LOLA).
VEX Scout splits all of Oman into 449 cells of about 27 km, lets anyone fly a virtual drone over real terrain,
scan for GO / CONDITIONAL / NO-GO like a mission planner, plan a rover route around hazards and even walk under
Mars or Moon gravity. The same data then helps families and engineers in Oman: check a plot for floods, slope,
road access and heat; site a telecom tower by line of sight; watch NASA rain, night lights and a Landsat time
machine. VEX, a friendly drone, explains everything in Arabic and English. Every number is traceable to its
source; limits are stated.

**ملخص بالعربية:**
يجيب مستكشف النظائر العُماني عن التحدي العاشر بتحويل بيانات ناسا المفتوحة إلى خريطة تبيّن أين تشبه عُمانُ
المريخ والقمر ولماذا: مؤشر تشابه شفاف على التضاريس والمعادن والسطح، و VEX Scout الذي يقسّم عُمان إلى 449
مربعاً ويتيح الطيران بدرون افتراضي والفحص بقرار «جاهز / مشروط / غير جاهز» وتخطيط مسار مركبة والمشي بجاذبية
المريخ والقمر. ثم تساعد البيانات نفسها الناس في عُمان: فحص الأرض قبل البناء، واختيار موقع برج الاتصالات،
وطبقات ناسا الحية. ويشرح VEX كل شيء بالعربية والإنجليزية.

**Space agency data used:** NASADEM (NASA LP DAAC) · EMIT L2A (NASA JPL) · ASTER (NASA/METI) · MODIS MCD43A3 /
MOD11A1 and MODIS Terra true colour (NASA) · NASA POWER climatology · GPM IMERG rain, VIIRS Black Marble, Landsat
WELD/GLS mosaics (NASA GIBS) · MGS MOLA, MRO CRISM, HiRISE, Mars Odyssey THEMIS, MGS TES (NASA / USGS / PDS) · LRO
LOLA, LRO WAC (NASA) · Viking MDIM 2.1 (NASA Mars Trek) · Perseverance raw images (NASA/JPL) · NASA EONET ·
Copernicus DEM and ESA WorldCover (ESA).

**Other data:** Overture Maps buildings (ODbL), JRC GHSL building heights and JRC Global Surface Water (CC BY 4.0),
OpenStreetMap roads (ODbL), GeoNames places (CC BY), CelesTrak orbital elements, Esri imagery for display.

**Use of AI (disclosure):** AI tools helped write code and text. In the product: an explainable GAM scores land
(spatial cross-validation AUC 0.851), a k-nearest-neighbour model gives a second opinion on analog terrain
(leave-one-out tested), and Google Gemini answers questions; every AI answer is labelled and checked against the page's data. VEX's
spoken voice is AI-generated speech (Google Gemini text-to-speech): the site says so next to the voice button and
in the tours, and each audio file says so in its metadata. No AI-generated images or video. Details: /#/privacy and /#/about.

## 2. Demo (public link, no login): video of 30 seconds or less, or the 7-slide deck

**2026 rule (Judging & Awards Guide, Project Submission Guide):** the demo is a video of **30 seconds or less**
or a slide deck of **at most 7 slides** (title and intro included). Projects that exceed these limits are not
eligible for global judging. English, or another language with English subtitles. The safe choice is the 7-slide
deck at /#/present. If you record a video, keep it to this 30-second script, with English subtitles. If VEX's
voice is used in the video, add the on-screen note "AI-generated voice (Google Gemini)".

| Time | Screen | Narration |
|---|---|---|
| 0:00 | Home, the planets | "We are Team VEX, UTAS Al Musannah." |
| 0:02 | Challenge title | "Challenge: Earth analogs for the Moon and Mars." |
| 0:05 | Twin slider: Samail vs Nili Fossae | "Oman Analog Explorer finds Mars and the Moon in Oman." |
| 0:10 | VEX Scout scan, then the similarity map | "NASA terrain, mineral and climate data score 449 cells of Oman, and every number is traceable." |
| 0:20 | Check my land, then QR code | "The same data checks a plot for floods and siting. Next: field checks with real teams." |

## 3. How the project meets each criterion

| Criterion | Where the judges see it |
|---|---|
| Impact | Check my land, tower siting, flood simulation, For companies, lesson for schools (/#/learn), open GeoJSON data |
| Creativity | VEX the talking drone guide, astronaut walk with real jump physics, Earth-Mars-Moon game, time machine |
| Validity | /#/trust (leave-one-out, spatial CV), /#/methodology (weights, sensitivity), /#/sources, 300+ automated tests |
| Relevance | Challenge 10 answered on /#/about; NASA data at the core of every page |
| Presentation | Judges' tour, bilingual, phone-first, installable app, 7-slide deck (/#/present) or a 30-second video |

## 4. Team checklist before submission

- [ ] Record the demo video with the Judges' tour; upload publicly; paste the link.
- [ ] Field evidence: visit one top site (Samail or Jebel Shams); log photos in NASA live → citizen science; add 3 to the deck.
- [ ] Two or three short quotes from real users (a landowner, an engineer, a teacher), with permission.
- [ ] Optional DOI: upload the GeoJSON from /#/sources to Zenodo (free) and add the DOI to the README.
- [ ] Optional: upgrade the Gemini key to Tier 1 so the live voice never runs out during judging.
- [x] Checked the 2026 guides: demo is a video of 30 seconds or less or 7 slides at most; public links with no login; AI-generated audio acknowledged.
