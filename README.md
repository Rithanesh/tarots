# Tarot Desktop

**Tarot Desktop** is an offline-first tarot reading and journaling app for macOS and Windows built with Electron, React, TypeScript, Tailwind CSS, and SQLite. It works completely offline out of the box with no accounts, no analytics, and no cloud required — and optionally connects to local AI models (Bionic Studio, LM Studio, Ollama, other OpenAI-compatible servers, or local `.gguf` files) or optional BYOK cloud API keys for personalized readings, daily reflections, and follow-up chat.

> Readings are for reflection and entertainment, not medical, legal, financial, or mental-health advice.

---

## What It Does

- **Guided Tarot Readings** — Choose from built-in spreads (*Card of the Day*, *Yes / No Tendency*, *Ask a Question*, *Love*, *Relationship*, *Two Choices*, *Month Ahead*) or create your own custom spreads (1–12 positions).
- **Interactive Shuffle & Card Picking** — Press and hold to riffle-shuffle a layered deck stack, then draw cards using **Fan**, **Arch** (curved arc fan), or **Grid** layouts (with a quick **Pick random** helper). Reveal cards one by one or all at once on a responsive, non-overlapping spread board.
- **Rich 78-Card Library** — Every card (22 Major Arcana, 56 Minor Arcana) includes canonical IDs shared across all decks, 6–8 descriptive keywords, upright and reversed meanings (short / medium / long), love, career, growth, symbolism, and reflection questions. Search, filter by suit/arcana/favorites, and save personal notes.
- **Optional Local AI Readings & Chat** — Automatically writes personalized readings, **Card of the Day** reflections, and multi-turn follow-up chat whenever a local model is connected. Includes a **Read / Re-read with AI** button on every reading and daily card, live token streaming, safety & prompt-injection guards, strict validation, and seamless offline fallback.
- **Multi-Profile & Private Storage** — Separate SQLite database per profile with optional PIN lock (UI lock), soft-delete undo, reading history with `AI` / `Rules` badges, and reading pattern insights.
- **Journal & Exports** — Linked reading journal with full-text search (FTS5) and tags, plus Markdown and PDF export and zip profile backup/restore.
- **Deck Studio** — Switch between bundled decks (*Arcana Original*, *Botanical Garden*, *Art Deco Gilt*) or clone a deck to customize individual card artwork and backs with your own images. Every deck follows the exact canonical card IDs from `src/data/cards.json`.

---

## How to Run It

### Requirements
- **Node.js** 20+ and **npm**
- **macOS** (for building the `.dmg`) or **Windows 10/11 x64** (recommended for building native `.exe` installers with `better-sqlite3` and `node-llama-cpp`)

### Commands

```bash
# Install dependencies
npm install

# Start in development mode (renderer hot-reloads; restart after editing electron/ or shared/)
npm run dev

# Run typechecking, unit/UI tests, and content validation
npm run typecheck
npm test
npm run validate

# Build production bundles
npm run build

# Regenerate card data or bundled deck artwork (already committed)
npm run gen:cards
npm run gen:deck
npm run gen:decks

# Rebuild multi-resolution icons (.ico, .icns, sidebar PNG) from build/icon.png
npm run build:icons

# Package unsigned macOS .dmg installers into release/
npm run dist:mac

# Package Windows x64 NSIS installer and portable .exe into release/ (run on Windows or via GitHub Actions)
npm run dist:win
npm run dist:win:nsis
npm run dist:win:portable
```

> First launch of an unsigned build:
> - **macOS:** right-click the app in Finder and choose **Open**.
> - **Windows:** click **More info → Run anyway** on the SmartScreen prompt.
> - **CI:** pushing a `v*` tag (or running the *Build Desktop Installers* workflow manually) builds both macOS and Windows installers natively via GitHub Actions (`.github/workflows/build.yml`).

---

## Connecting a Local AI Model (Optional)

Tarot Desktop works fully offline without AI. To enable personalized AI readings, daily reflections, and follow-up chat, open **Settings → AI model**:

1. **Bionic Studio**
   - Open Bionic Studio Settings → **Local Models → Local Model API**.
   - Toggle **Local API server** **ON** and copy the **Base URL** (ends in `/v1`, e.g. `http://127.0.0.1:1234/v1`).
   - Keep **Just-in-time model loading** **ON** (or load a chat model in **Library / Loaded Instances**).
   - Leave **CORS** **OFF**. *(Optional: enable **Redact request content in logs** under Logs.)*
   - Back in Tarot Desktop, click **Scan again** — or paste the URL under **Connect manually → Server base URL**, click **Test connection**, then **Save**.
2. **LM Studio** — Load a chat model, start the Local Server on `http://127.0.0.1:1234`, and click **Scan again**.
3. **Ollama** — Install from `ollama.com`, run `ollama pull llama3.2:3b` (or `qwen2.5:7b`), and click **Scan again**.
4. **Other OpenAI-compatible servers** (`llama-server`, LocalAI, Jan, vLLM) — Enter the server's `/v1` base URL (plus an optional API key) under **Connect manually**.
5. **Local `.gguf` file** — Import or download a `.gguf` model with SHA-256 verification to run directly in-app via `node-llama-cpp`.

---

## Project Layout

| Area | Path |
|---|---|
| 78 card records, spreads, card-pair combinations | `src/data/` |
| Card data generator & deck artwork scripts | `scripts/` |
| Shuffle (crypto RNG), state machine, template reader, safety checks | `shared/engine/` |
| Typed Zod-validated IPC schemas & channel list | `shared/ipc.ts`, `shared/channels.ts` |
| Profile manager, SQLite DB, readings, journal (FTS5), insights | `electron/services/profiles.ts`, `profileSession.ts`, `db.ts` |
| Local AI transports (Ollama, OpenAI-compatible, `node-llama-cpp`), prompts, validation | `electron/services/ai/`, `electron/services/models.ts`, `electron/workers/inference.ts` |
| Deck manager, custom artwork & image safety | `electron/services/decks.ts`, `imageFetcher.ts`, `imageSafety.ts` |
| Backup/restore & Markdown/PDF export | `electron/services/backup.ts`, `shared/export.ts` |
| React UI (Home, New Reading, Reading Flow, Readings, Journal, Card Library, Spreads, Settings) | `src/` |
| Automated test suite (124 tests) | `tests/` |

---

## Privacy & Security

- All data lives locally in `~/Library/Application Support/Tarot Desktop/` (separate folder per profile; models in `models/`).
- No accounts, telemetry, or cloud sync. Network access only happens when you explicitly start a download, search for card images, or point to a local/network AI server.
- Renderer runs with `contextIsolation: true`, `sandbox: true`, no Node access, strict CSP, and blocked navigation/new windows.
- Every IPC channel is strictly Zod-validated; the renderer cannot pass raw SQL or file paths.
- Backups are zip archives with manifest checksums and path-traversal protection (PINs are excluded).

See `docs/DECISIONS.md`, `docs/OPEN_QUESTIONS.md`, `docs/BENCHMARKS.md`, `docs/ART_CREDITS.md`, and `docs/DATA_CREDITS.md` for more details.
