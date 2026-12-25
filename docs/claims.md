# What each claim rests on

Every claim we make in public, where to check it, and what is still open. "Test" means a test that runs on every change.

| Claim | Evidence | State |
|---|---|---|
| A bigger size never comes out tighter | Test: "never rates a bigger size tighter, for every garment and move" in `src/body/demand.test.ts` | Checked |
| The early answer never disagrees with the full one | Tests in `src/fit/early.test.ts` | Checked |
| The dummy takes on your measurements | Test in `src/lab/defaults.test.ts`: chest, waist and hip come within 1.5 cm for every usual size. More shapes in `src/body/body.test.ts` | Checked |
| Hips grow 8.9% when our test body sits, and 7.0% in a study | [measured.md](measured.md), with sources | Checked, women only |
| Waists grow 1% to 8% when people sit, and ours does not | [measured.md](measured.md). The answer carries a note when it could matter | Known gap |
| The advice is right for real people | Nobody has tested it yet. The method is in [tools/wearers](../tools/wearers/README.md) | **Open** |
| Most people keep the letter they usually wear | Test: `src/lab/letters.test.ts`, 34 of 39 today. The charts are for our own sample garments, and we set them this way. The rigid jean runs small on purpose | Checked, for our samples only |
| Which hips each size of the sample jean serves, on /stores | Test: `src/lab/range.test.ts` compares the table with the engine | Checked |
| Fabric limits, such as 7% for rigid denim | Engineering estimates in `src/fit/fabrics.ts`, not lab measurements | Estimate |
| Waist and hip for a usual size | The chest comes from the EN 13402-3 ranges. The rest is our estimate, in `src/lab/defaults.ts`, and the page says so | Estimate |
| 53% of 100 US clothing companies name size or fit as the reason for returns | [Coresight Research, 2023](https://coresight.com/research/the-true-cost-of-apparel-returns/) | Published by others |
| One click never pays twice | Tests: "charges once for the same key" in `src/server/clothsy.test.ts`, "charges once for a double click" in `src/app/api/routes.test.ts` | Checked against a stand-in |
| No photo is sent before consent and age are confirmed | Test: "sends nothing before consent and age are confirmed" in `src/app/api/routes.test.ts` | Checked against a stand-in |
| Location data is removed from photos | Test: "removes EXIF and GPS" in `src/server/photo.test.ts` | Checked |
| Photo try-on works, how fast, and how true its colours are | `tools/proof` measures it. No real try-on has been run yet, so we publish no number | **Open** |
| A store hears the size and nothing about the body | `public/widget.js` and `src/components/lab/report.tsx`: the only messages carry a size | Read the code |
