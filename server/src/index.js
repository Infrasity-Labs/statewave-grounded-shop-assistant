import "dotenv/config";
import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import chatRoutes from "./routes/chat.js";
import opsRoutes from "./routes/ops.js";
import { completionMode } from "./completion.js";
import "./store.js"; // triggers first-boot ingestion if needed

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const PORT = process.env.PORT || 4000;

const app = express();
app.use(express.json());

app.use(chatRoutes);
app.use(opsRoutes);

// Serve the widget package's browser JS directly as static ES modules —
// no bundler needed to clone-and-run this demo.
app.use("/vendor/chat-widget", express.static(join(ROOT, "packages", "chat-widget", "src")));

app.use(express.static(join(ROOT, "public")));

app.get("/healthz", (req, res) => res.json({ ok: true, completionMode }));

app.listen(PORT, () => {
  console.log(`\nGreenHaven grounded shop assistant demo running:`);
  console.log(`  Storefront:  http://localhost:${PORT}/`);
  console.log(`  Ops console: http://localhost:${PORT}/ops.html`);
  console.log(`  Completion mode: ${completionMode}${completionMode === "offline-rule-based" ? " (set OPENROUTER_API_KEY in .env for real generation)" : ""}`);
  if (!process.env.OPS_API_KEY) {
    console.warn(
      "  WARNING: OPS_API_KEY is not set — /api/ops/* is UNAUTHENTICATED. " +
        "Fine for a local demo, set OPS_API_KEY before exposing this beyond localhost.\n"
    );
  } else {
    console.log("  Ops routes: authenticated (OPS_API_KEY set)\n");
  }
});
