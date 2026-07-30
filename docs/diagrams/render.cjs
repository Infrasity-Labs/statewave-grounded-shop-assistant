const path = require("path");
const puppeteer = require("puppeteer-core");

const CHROME_PATH =
  "C:\\Users\\jyolsna maria joemon\\.cache\\puppeteer\\chrome\\win64-151.0.7922.47\\chrome-win64\\chrome.exe";

async function render(htmlFile, pngFile, width) {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: "new",
  });
  const page = await browser.newPage();
  await page.setViewport({ width, height: 800, deviceScaleFactor: 2 });
  await page.goto("file://" + path.resolve(htmlFile), { waitUntil: "networkidle0" });
  await page.screenshot({ path: pngFile, fullPage: true });
  await browser.close();
  console.log("wrote", pngFile);
}

(async () => {
  await render(path.join(__dirname, "architecture.html"), path.join(__dirname, "..", "images", "architecture.png"), 1520);
  await render(path.join(__dirname, "chat-sequence.html"), path.join(__dirname, "..", "images", "chat-sequence.png"), 1180);
})();
