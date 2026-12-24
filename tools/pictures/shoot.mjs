// node tools/pictures/shoot.mjs <playwright-core path> <site> <list.json>: photographs /studio on a clear background.
// Each entry: { "out": "x.png", "query": "garment=…&move=…", "width": 900, "height": 1200, "scale": 2 }
import { readFileSync } from "node:fs";
const [core, site, list] = process.argv.slice(2);
const { chromium } = await import(`${core}/index.mjs`);
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu"] });
const jobs = JSON.parse(readFileSync(list, "utf8"));
await Promise.all([0, 1, 2].map(async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const page = await browser.newPage({ viewport: { width: job.width ?? 900, height: job.height ?? 1200 }, deviceScaleFactor: job.scale ?? 2 });
    page.on("pageerror", (e) => console.log("ERROR", job.out, e.message));
    page.on("console", (m) => m.type() === "error" && console.log("LOG", job.out, m.text().slice(0, 700)));
    await page.goto(`${site}/studio?${job.query}`);
    await page.addStyleTag({ content: "html,body{background:transparent!important} nextjs-portal{display:none}" });
    await page.waitForSelector("[data-ready=true]", { timeout: 120_000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: job.out, omitBackground: true });
    console.log(job.out);
    await page.close();
  }
}));
await browser.close();
