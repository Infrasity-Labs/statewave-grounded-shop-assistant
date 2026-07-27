# statewave-multi-agent-shared-context

**Multiple agents, one source of truth.**

![Multi-agent shared context banner](docs/images/statewave-grounded-shop-assistant-banner.png)

[![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-blue)](#requirements)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-green)](#license)

> **Part of the Statewave ecosystem:** [Server](https://github.com/smaramwbc/statewave) · [Python SDK](https://github.com/smaramwbc/statewave-py) · [TypeScript SDK](https://github.com/smaramwbc/statewave-ts) · [Connectors](https://github.com/smaramwbc/statewave-connectors) · [Docs](https://github.com/smaramwbc/statewave-docs) · [Examples](https://github.com/smaramwbc/statewave-examples) · [Website + demo](https://statewave.ai) · [Admin](https://github.com/smaramwbc/statewave-admin)
>
> 📋 **Issues & feature requests:** tracked centrally on [`smaramwbc/statewave`](https://github.com/smaramwbc/statewave/issues), Issues are disabled on this repo so all reports funnel to one place.

---

# Statewave Grounded Shop Assistant

A runnable use case for **Statewave**: a grounded product advisor and support
assistant for a fictional garden & outdoor-living store ("GreenHaven"), plus
an internal **Ops Assistant** that closes the loop on content gaps.

Every answer the shopper-facing assistant gives is grounded in retrieved
evidence (Episodes -> compiled Subjects) and cited back to its source. If the
assistant can't find grounded evidence for a question, it says so instead of
guessing, and the gap is automatically logged so the content team can fix it.

The whole demo runs **with zero setup and no API key**, using a deterministic
offline responder. Add a `GEMINI_API_KEY` to get real LLM-generated answers
instead.

## Why this exists

This repo mirrors the real Statewave integration contract (`Episode` ->
`compileSubject` -> `getContext` -> grounded completion -> `resolveCitations`)
using a local, self-contained implementation, so you can see the whole
pattern end-to-end without a Statewave server or any external service:

- **Grounded answers only.** The model is instructed to answer strictly from
  retrieved evidence and to say it doesn't know rather than hallucinate.
- **Every claim is citable.** Citation IDs returned by the model are
  validated against the evidence that was actually retrieved; unknown IDs are
  dropped and flagged as a warning.
- **Content gaps are a first-class object.** When the shopper assistant can't
  answer, a `Coverage gap` episode is written automatically. The Ops
  Assistant reads those gaps (plus the product catalog and FAQs) so the
  content team can ask "what needs fixing this week?" and get a grounded,
  cited answer, then resolve the gap from the same UI.
- **Append-only memory.** Nothing is mutated in place. Ingesting an updated
  product, or resolving a coverage gap, appends a new `Episode` with the same
  `sourceId`; `compileSubject` keeps only the newest episode per source, so
  updates supersede facts instead of duplicating or editing history.

## How it works

```
catalog.json ─┐
service-      ├─▶ ingestion job ─▶ Episodes ─▶ compileSubject ─▶ Memories
content.json ─┘                   (StatewaveStore, persisted to db.json)

shopper message ─▶ getContext(readSubjects, query) ─▶ evidence + citation IDs
                 ─▶ system prompt + evidence block ─▶ completionFn (Gemini | offline)
                 ─▶ parse {answer, grounded, citationIds}
                 ─▶ validate citationIds against retrieved evidence
                 ─▶ resolveCitations ─▶ { answer, grounded, citations, warnings }
                 ─▶ (if ungrounded) write an ops:coverage-gaps episode
```

**Subjects** used in this demo:

| Subject | Written by | Read by |
|---|---|---|
| `shop:products` | ingestion job (`catalog.json`) | shopper + ops assistants |
| `faq:service` | ingestion job (`service-content.json`) | shopper + ops assistants |
| `content:guides` | ingestion job (`service-content.json`, `guide-*` docs) | shopper assistant |
| `ops:coverage-gaps` | shopper route, on an ungrounded answer | ops assistant, `/api/ops/gaps` |
| `shop:conversations` | shopper route, every turn | (audit trail) |
| `ops:conversations` | ops route, every turn | (audit trail) |

## Project layout

```
packages/
  statewave-core/   Local implementation of the Statewave memory-runtime
                     contract: Episodes -> compiled Subjects -> getContext().
                     Content-hash idempotent, JSON-file persisted.
  chat-core/         Framework-independent grounded-chat engine: retrieval,
                     prompt construction, citation validation. LLM-agnostic
                     via a completionFn, this repo wires up Gemini and an
                     offline rule-based fallback (packages/chat-core/src/completion/).
  chat-widget/       Drop-in vanilla-JS chat UI, served as a static ES module,
                     no bundler required to clone-and-run this demo.
server/
  src/index.js       Express app: serves the storefront, the ops console,
                      the widget's static JS, and both /api/* route groups.
  src/routes/chat.js  Shopper-facing /api/chat, the only part of the repo
                      that holds an LLM key; writes coverage gaps on misses.
  src/routes/ops.js   Ops-facing /api/ops/chat, /api/ops/gaps, and gap
                      resolution.
  src/ingest/run.js   Reads catalog.json + service-content.json, writes
                      Episodes. Safe to re-run (deduped by content hash).
  data/               catalog.json, service-content.json (source content) and
                      db.json (generated store, gitignored, rebuilt on boot).
public/
  index.html          Storefront demo page, mounts the shopper chat widget.
  ops.html            Internal Ops console, mounts the ops chat widget.
```

## Getting started

Requires Node.js 18+.

```bash
npm install
npm run dev
```

Then open:

- **Storefront:** http://localhost:4000/
- **Ops console:** http://localhost:4000/ops.html

On first boot, if the store is empty, the ingestion job runs automatically,
there's no separate setup step. On every boot after that it's a no-op
(everything is already ingested and deduped).

That's it, no API key required. The assistant runs in
`offline-rule-based` completion mode by default, which is deterministic and
good enough to see grounding, citations, and the coverage-gap loop in action.

### Enabling real LLM-generated answers

```bash
cp .env.example .env
```

Then set in `.env`:

```
GEMINI_API_KEY=your-key-here
GEMINI_MODEL=gemini-2.0-flash   # optional, this is the default
```

Restart `npm run dev`. The server logs which completion mode is active, and
`GET /healthz` reports it too.

### Re-running ingestion manually

```bash
npm run seed
```

Useful after editing `server/data/catalog.json` or
`server/data/service-content.json`, re-run to pick up the changes. Rows are
deduplicated by content hash, so unchanged rows aren't re-ingested.

## API reference

| Method & path | Purpose |
|---|---|
| `POST /api/chat` | Shopper-facing grounded chat turn. |
| `POST /api/ops/chat` | Ops-facing grounded chat turn (reads coverage gaps too). |
| `GET /api/ops/gaps` | Dashboard listing of open/resolved coverage gaps. |
| `POST /api/ops/gaps/:sourceId/resolve` | Marks a coverage gap resolved. |
| `GET /healthz` | Liveness check; reports the active completion mode. |

**`POST /api/chat` / `POST /api/ops/chat` request body:**

```json
{
  "sessionId": "optional, generated if omitted",
  "message": "Do you have anything for full shade?",
  "readSubjects": ["optional override of the default subjects"],
  "retrievalConfig": { "globalMaxTokens": 2000 }
}
```

**Response:**

```json
{
  "answer": "…",
  "grounded": true,
  "citations": [
    { "evidenceId": "S1", "subject": "shop:products", "sourceId": "PLT-001", "label": "Hosta 'Blue Mouse Ears'", "snippet": "…" }
  ],
  "warnings": [],
  "evidenceCount": 4
}
```

`grounded` is only `true` when the model both claimed groundedness *and* at
least one citation survived validation against the retrieved evidence.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | *(unset)* | When set, answers are generated by Gemini. When unset, the offline rule-based responder is used, the whole demo still works. |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini model to use when `GEMINI_API_KEY` is set. |
| `PORT` | `4000` | Port the demo server listens on. |

See `.env.example`.

## Notes on the data

`server/data/db.json` is the generated, persisted store (`.gitignore`d),
delete it to force a clean re-ingestion from `catalog.json` and
`service-content.json` on next boot.

## License

Apache-2.0
