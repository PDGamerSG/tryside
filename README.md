# Tryside

**The crash test for clothes.** Try it at [tryside.onrender.com](https://tryside.onrender.com).

Most virtual try-ons show one still photo. Clothes fail when you move: trousers pinch when you sit, shirts ride up when you reach.

Tryside puts a garment on a test dummy with your measurements, runs five everyday moves in every size, and tells you which one to buy. The [Clothsy AI try-on API](https://clothsyai.fabricvton.com/docs/api) then shows the garment on your own photo.

![Two sizes of the same jean sit down. The rings at the hip of size M are red](docs/screens/compare.jpg)

Built for HackTheFashion Global'26, Try-On Commerce track.

## What you can do

- **Test a garment in motion.** Walk, sit, reach, bend and climb, in every size, in the browser. The size advice comes in a few seconds, before the cloth is fully drawn. Slow replay shows the worst moment.
- **Read the rings.** Engineers print small circles on sheet metal to see where it stretches ([circle grid analysis](https://en.wikipedia.org/wiki/Circle_grid_analysis)). We print them on clothes. A round ring is easy cloth, an oval one is stretched, a red one pulls. Stretch is drawn up to 8 times larger than it is, and the page says so.
- **Compare two sizes** side by side in the same move, and drag along the stretch trace to any moment.
- **Swap the dummy for a 3D person** if you prefer.
- **Use a photo of any garment.** The colour and print are cut out of your picture and put on the 3D cloth. Add the size chart and every size is tested.
- **See it on yourself, beside the test.** The Clothsy picture stands next to the moving dummy: how it looks, and how it moves. A slider compares it with your own photo. One consented photo is reused for every garment. Each result shows how long it took and how closely its colour matches the product photo.
- **Pick the size you usually wear** if you have no tape measure, and get an estimate. Or try **another fabric** in the same cut, to see why rigid and stretch denim need different sizes.
- **Keep the result** as one picture to save or send.
- **Ask about the fit,** by typing or speaking, in English and ten Indian languages.
- **Add it to a store** with one button and one script tag. The button carries the garment's own measurements, fabric and photo, so nothing has to be set up first. Ratings can be saved through the API.

## Run it

Needs Node 20 or later and pnpm.

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

The movement test works with no keys at all. Add keys to `.env.local` to switch on the rest:

| Key | Turns on |
|---|---|
| `CLOTHSY_API_KEY` | Photo try-on. Sign in at [app.clothsyai.fabricvton.com](https://app.clothsyai.fabricvton.com/login), open Developer API |
| `ANTHROPIC_API_KEY` | Reading garment photos and size charts, detailed result check, natural answers |
| `SARVAM_API_KEY` | Speech in and out |
| `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD` | Keeping test statistics after a restart |
| `TRYSIDE_API_KEYS` | The store API |

With a key missing, its feature is off. The app never shows a stand-in result as a real one.

```bash
pnpm test
pnpm typecheck
pnpm lint
```

## Put it online

Any host that runs Next.js works. On Render, choose New, then Blueprint, and pick this repository: [render.yaml](render.yaml) holds the settings and asks for the keys. Leave a key empty to keep its feature off. The region is Virginia because Clothsy's API runs next to it, and every try-on makes several calls there.

The plan in that file costs $7 a month and stays awake. Set `plan: free` to pay nothing: the server then sleeps after 15 minutes without visitors and takes about a minute to wake.

Photos are held only in server memory. If a restart or a second server loses one, the browser sends it again under the same request id, so the shopper sees nothing and pays once.

## How the rating works

1. **Your body.** The dummy is reshaped until a virtual tape measure reads your height, chest, waist and hip.
2. **The body in motion.** A line drawn on the skin at each tape position gets longer as the body bends. When our test body sits down, the hip line grows 8.9%. A study that scanned 25 women found 7.0%. [All comparisons](docs/measured.md), including where we are off.
3. **The garment.** Each size's real circumference is compared with that moving girth. The difference is how far the cloth has to stretch.
4. **The fabric.** Rigid denim gives about 7% before it stops. Jersey gives far more. The same gap can be fine in one and impossible in the other.
5. **The verdict.** Free, snug, pulls or too small, for each move. If no size works, the answer is "None of these fits", with the closest size and any fabric that would work. If measurements are missing, it is "Not sure". If two sizes are nearly as good, it names one and says it is close.

A cloth simulation moves a plain sheet in the garment's shape, draws the drape and measures how far hems ride up. It does not decide the verdict, so a bigger size can never come out tighter than a smaller one. The garment you see, with its collar, pockets and folds, is pinned to that sheet point by point and follows it.

## How Clothsy is used

- **Upload once:** the photo's image id is cached and reused for every garment that visit.
- **Early upload:** choosing a photo sends it and the garment side by side. When a garment's page opens, its picture goes ahead, so only the shopper's photo is left to send. The shopper's photo never goes before their own click.
- **Honest time:** "Ready in" counts from the moment the shopper chose the photo or pressed the button.
- **No double charges:** one idempotency key per click.
- **Outfits:** the next garment is worn over the finished picture.
- **Limits respected:** starts are queued at 12 a minute, and some credits are always kept back.
- **Checked results:** colour is compared with the product photo by CIEDE2000, and changes outside the garment are measured. When it can't be measured, it says so.

The code is in [`src/server/clothsy.ts`](src/server/clothsy.ts), [`tryon.ts`](src/server/tryon.ts) and [`verify.ts`](src/server/verify.ts).

## Store API

```bash
curl -X POST https://YOUR-HOST/api/v1/fit \
  -H "Authorization: Bearer $TRYSIDE_API_KEY" \
  -H "Content-Type: application/json" \
  -d @report.json
```

`GET /api/v1/fit?garmentId=...` returns saved ratings.

## Limits

- Ratings are estimates. Fabric values are engineering estimates, not lab measurements, and results have not yet been compared with real people wearing real clothes.
- There are four garment shapes: tee, shirt, trousers and dress. A garment photo sets colour and print, not the exact cut.
- The cloth drawing favours stability over exact physics. It uses reduced gravity, so ride-up is probably understated, and sleeves do not collide with the shirt body. Where the body squeezes cloth hard, as on a raised shoulder, the drawing shows it smoother than real cloth would bunch. Small changes in measurements can move a drawn hem by a couple of centimetres on larger bodies.
- Skin and muscle are not simulated, so the change in girth comes from the skeleton's movement alone. The waist does not widen when sitting, though it does on real people, so a waistband can feel tighter than we say. [Measured figures](docs/measured.md).
- Photos, queues and limits are held in one server process.

What each claim here rests on is in [docs/claims.md](docs/claims.md).

## Project layout

| Path | What is there |
|---|---|
| `src/body` | Body shaping, moves, girth measurement |
| `src/sim` | Cloth simulation |
| `src/cloth` | Pins modelled garments to the simulated cloth |
| `src/fit` | Fabrics, ratings, recommendation |
| `src/lab` | Browser workers and state |
| `src/components` | 3D stage and interface |
| `src/server`, `src/app/api` | Clothsy, accuracy check, reading, graph, voice, store API |
| `tools/blender`, `tools/wear` | Scripts that generate the dummy, the person, the patterns and the garments |
| `tools/pictures` | Takes the site's own pictures from the live test |

## Licence

Third-party assets and credits are listed in [docs/assets.md](docs/assets.md).

Code is MIT. Scripts in `tools/blender` that import MPFB are GPL-3.0-or-later. The dummy is a measuring body made with [MPFB](https://extensions.blender.org/add-ons/mpfb/) from CC0 MakeHuman assets, and most garments are CC0 MakeHuman clothes, refitted and recoloured. The 3D people are [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) characters (MIT). Product photos are taken from the running test.
