# Open questions and known gaps

Honest list of what was not or could not be verified in the build environment (Linux, no macOS, no model files, no access to Wikimedia).

- **Packaged build verified on Linux** (`electron-builder --linux dir`): assets from `resources/`, better-sqlite3 from `app.asar.unpacked`, CSP, protocol and sandbox all behave. The same config targets macOS but a `.dmg` was not produced here.
- **macOS specifics untested**: `.dmg` packaging, Metal acceleration, native menu, `hiddenInset` title bar and Apple Silicon behavior. The app *was* launched under Electron 45 on Linux (Xvfb) and driven through CDP: preload bridge, sandbox isolation, profile creation, full reading flow and the `tarot-asset://` image protocol all worked.
- **Local AI is unproven with a real model.** The prompt, validator, fallback, download and cancellation logic are unit-tested with a fake transport, and `electron/workers/inference.ts` typechecks and builds, but it has not run a GGUF. Run `npm run bench -- model.gguf` and record results in `docs/BENCHMARKS.md`.
- **`fetch-assets.ts` never ran against the live API** (network blocked here). License filtering and file-name mapping are tested; the Commons category name and response shape may need adjustment.
- **Card text is draft** (`reviewStatus: "draft"` for all 78). Read through and promote cards to `reviewed`; the library shows the status.
- **Minor-card text is partly templated** (love/career/growth lines combine suit themes with keywords). Majors are fully hand-written.
- **Accessibility**: keyboard paths, labels, focus rings, reduced motion and non-color reversal cues are built in, but no screen-reader pass (VoiceOver) was done.
- **Not built**: Celtic Cross and other large spreads beyond the 7 MVP modes plus custom spreads, i18n beyond a small string table, iCloud/sync, encryption at rest.
- **Model catalog is empty by design** (needs real URLs and checksums from you).
- Decide: should the RWS deck be offered by default in Settings, or only after you run `npm run fetch:assets`? (Currently the latter.)

## Added in the second round
- **Web image search never ran live** (network blocked here). It is tested against a faked Commons API (license filter, portrait filter, host allowlist, unsafe-image rejection, offline errors). Commons query results for adult art (Kama Sutra miniatures, shunga) are unverified: expect to tune the preset queries in `electron/ipc/handlers.ts`.
- **Safety filter is keyword-based** and cannot guarantee every web image is appropriate. Review a built adult deck before keeping it, and delete cards you do not want in Deck studio.
- **Ollama was exercised only against a fake server** (streaming, cancel, errors, model pick). Structured output uses Ollama's `format` JSON schema, which needs a recent Ollama.
- Art decks built from web images have no printed card names, so the app overlays the name. Reversed art decks are rotated as a whole.
- Deck edits live outside profiles (`userData/decks`), so profile backups do not include custom decks.
- **Extra deck art is simple vector work** (shared card compositions re-skinned per deck, plus per-deck frames, motifs and couple pictograms). It is distinct and consistent but not hand-illustrated. Replace any card in Deck studio.
- Adult decks reuse six couple poses chosen per card; some poses read oddly at small sizes (the dip, the lying pose). Tweak `POSES` in `scripts/decks/adult.ts`.
