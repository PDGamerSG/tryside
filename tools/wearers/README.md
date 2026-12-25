# Checking the advice on real people

Nobody has yet worn a real garment beside its test. This is how to do it, with 3 to 8 adults and one or two garments each.

1. Print [`sheet.pdf`](sheet.pdf), one page for each person and garment.
2. **Measure.** Tape the person's chest, waist and hip in underwear or thin clothes. Lay the garment flat, measure its width at each place on the sheet, and double it. Write no names: use A, B, C.
3. Copy the numbers into `wear-test/tests.csv`, one line for each garment. `example.csv` shows the columns, with made-up numbers. Leave the five `felt` columns empty.
4. **Predict before anyone gets dressed:** `pnpm tsx tools/wearers/predict.mts`. It writes `wear-test/predictions.json` with the time, and never changes a prediction it has already made.
5. **Wear.** The person walks, sits, reaches up, bends down and climbs a step, and says for each: free, snug, pulls or too small. They must not see the prediction first.
6. Fill in the `felt` columns and `worn_at`, then run `pnpm tsx tools/wearers/compare.mts`. It writes `src/data/worn.json`, and the accuracy page shows every line, misses included.

`wear-test/` stays on your machine. Only the letter, the garment, and what was said and felt are published. No measurements are.

A garment with a different cut from ours still counts: the test only uses its measurements and fabric. Fabrics: cotton-jersey, cotton-poplin, rigid-denim, stretch-denim, linen, silk-satin, wool-suiting, rib-knit.
