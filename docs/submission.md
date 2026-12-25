# Devpost submission

**Name:** Tryside

**Tagline:** The crash test for clothes: see if it still fits when you sit, reach, bend, climb and walk.

**Track:** Try-On Commerce

**Start here:** https://tryside.onrender.com/judge, three things to try in three minutes

**Live site:** https://tryside.onrender.com

**Code:** https://github.com/PDGamerSG/tryside

## Inspiration

A pair of jeans can match your tape measure and still be impossible to sit down in. Try-on pictures show how clothes look while you stand still. Size charts say whether the numbers match. Nobody shows what happens when you move, and size or fit is the top reason clothes bought online come back: 53% of 100 US clothing companies named it, ahead of colour at 16% ([Coresight Research, 2023](https://coresight.com/research/the-true-cost-of-apparel-returns/)). Tryside checks both.

Cars get crash tests. We gave one to clothes. Engineers print small circles on sheet metal to see where it stretches, so our clothes have rings too.

## What it does

Pick a garment, or add a photo of any garment with its size chart. Set your height, chest, waist and hip, or pick the size you usually wear. A test dummy takes on your measurements, wears every size, and walks, sits, reaches, bends and climbs. Rings printed on the cloth stay round where it is easy, stretch into ovals where it pulls, and turn red where the size pulls. You can stand two sizes side by side and watch one fail where the other does not.

Then you get a plain answer: "Get L. M pulls at the hip when you climb stairs." If no size works, it says "None of these fits", names the closest, and offers another fabric when one of its sizes would work. If a measurement is missing, it says "Not sure". If two are nearly as good, it names one and tells you it is close.

The advice comes in 1 to 5 seconds on a laptop, before the cloth is fully drawn. It appears only when no hem could still change it.

Then Clothsy AI shows the garment on your own photo, and the picture stands beside the moving dummy: how it looks, and how it moves. A try-on picture is the same whatever size you order, so both halves are needed. While it is being made, the test keeps running. You can add a second piece and see the whole outfit, switch the fabric, and save the result as one picture.

Stores add all of this to a product page with one button and one script tag. The window asks one question, "What size do you usually wear?", and ends in "Choose XL", which selects that size on the store's page. The store learns the size and nothing about the body.

## How we used the Clothsy AI try-on API

- One photo upload is reused for every garment and outfit in the visit.
- Choosing a photo uploads it and the garment side by side. When a garment's page opens, its picture goes ahead, so only your photo is left to send. Your photo never goes before your own click.
- The time we show counts from the shopper's action, uploads included.
- Outfits are chained: the finished picture becomes the person photo for the next garment.
- One idempotency key per click, so nobody is charged twice.
- Starts are queued to stay within 12 a minute, and a few credits are always kept back.
- Every result is checked. We measure the garment's colour against the product photo and show the difference, and we time each stage.
- Bad photos are refused before they cost a credit.

## How we built it

The dummy is reshaped until a virtual tape measure matches yours. We tried game characters first, and they looked like game characters. A shop mannequin keeps your eye on the garment, and nobody has to look at a copy of themselves. A line on the skin at each tape position gets longer as the body bends. We compare that with each size's real circumference and the fabric's stretch. A cloth simulation in web workers moves a plain sheet, and a modelled garment with collar, pockets and folds is pinned to it by up to 21,000 points. Built with Next.js, three.js and the Clothsy SDK.

## What went wrong

Our first version let the cloth simulation decide the verdict. It rated size L tighter than M. Real-time contact forces were too noisy to base a purchase on, so we moved the verdict to body geometry we could check by hand, and wrote a test that a bigger size can never come out tighter.

Then shoppers had to wait 12 seconds for the advice, because it stood in line behind 25 cloth runs it hardly needed. We measured first and drew second, and a test checks that the early answer never disagrees with the full one.

## Limits

Ratings are estimates and have not yet been compared with real people in real clothes. That is the next step, along with more garment shapes.

We did compare the moving body with published measurements. When our female dummy sits down, her hips grow 8.9%. A study that scanned 25 women found 7.0%. The waist is where we fall short: ours stays still, and real ones widen by 1% to 8%. [The full comparison](https://tryside.onrender.com/accuracy) is in the repository, and so is [the evidence for each claim here](https://github.com/PDGamerSG/tryside/blob/main/docs/claims.md).

---

# If no real try-on has run by the deadline

Nothing in the text above may promise what a visitor cannot see. Leave out the paragraph that starts "Then Clothsy AI shows the garment", and use this in place of "How we used the Clothsy AI try-on API":

> ## How we used the Clothsy AI try-on API
>
> The integration is built, and tested against a stand-in for the API. No real try-on has run yet, so we show none and claim no speed or accuracy. The code reuses one photo upload for every garment, sends one idempotency key per click, queues starts within 12 a minute, keeps a few credits back, chains outfits, and checks each picture's colour against the product photo. Each of these has a test.

If Claude, Neo4j or Sarvam are switched on by then, add one sentence for each that a visitor can really use.

# Before submitting

- [ ] Clothsy key in `.env.local`, real try-ons run, real latency and colour results added above
- [ ] Remove any service from "How we built it" that was not switched on
- [x] Deployed link
- [ ] Clothsy key added in Render, under Environment
- [ ] Demo video, 1 to 3 minutes, public on YouTube: script, footage and scenes are ready, the recording and the try-on pictures are missing
- [ ] Try-on photo of a consenting adult
