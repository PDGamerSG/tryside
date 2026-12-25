// pnpm tsx tools/lab/range.mts: which hips each size of the rigid jean really serves, for the table on /stores. src/lab/range.test.ts checks it.
import { writeFileSync } from "node:fs";
import { hipRange } from "@/lab/range";

writeFileSync("src/data/jean-range.json", `${JSON.stringify(hipRange((path) => `public${path.split("?")[0]}`), null, 1)}\n`);
