# AGENTS.md

Notes for AI coding agents working **on this repository**. (To *use* the tool
in another project, see README.md → Install.)

## What this is

`jlcpcb-skill-mcp` picks JLCPCB/LCSC parts for KiCad designs. One Node.js
binary is three things:

- an MCP server on stdio (no arguments) — `src/server.ts`, tools in `src/tools/`
- a CLI (`setup`, `doctor`, and one command per tool) — `src/cli/`
- the carrier of the agent skill in `skills/jlcpcb-parts/`, which the server
  also serves as MCP prompts/resources (`src/guide.ts`)

## Commands

```bash
npm install
npm run typecheck     # tsc --noEmit
npm test              # vitest; no network — everything is stubbed or fixture-driven
npm run build         # dist/ (used by the repo's own .mcp.json)
npm run bundle        # dist-plugin/index.mjs — the shipped artifact
npm run demo          # live end-to-end run against the real parts API
```

## Rules

- **Rebuild and commit the bundle.** `dist-plugin/index.mjs` is committed on
  purpose: `npx github:…`, the Claude plugin and the Gemini extension run it
  directly, with no build step. After any change under `src/`, run
  `npm run bundle` and commit the result in the same change.
- **One skill, one copy.** `skills/jlcpcb-parts/` is the source of truth.
  `.claude/skills/jlcpcb-parts` and `.agents/skills/jlcpcb-parts` are symlinks
  to it; do not replace them with copies.
- **Versions move together.** `src/version.ts`, `package.json`,
  `.claude-plugin/plugin.json` and `gemini-extension.json` carry the same
  version; `tests/version.test.ts` enforces it.
- **Client config locations go stale.** `src/cli/setup.ts` encodes where each
  AI tool keeps its MCP servers and skills. Check the tool's current
  documentation before changing an entry, keep the README tables in step,
  and add a case to `tests/cli/setup.test.ts`.
- **Docs media are generated.** Demos are VHS tapes in `docs/*.tape`
  (`vhs docs/demo.tape`; they expect `jlcpcb-parts` on `PATH` and a sample
  board in `~/jlc-demo/esp32c3-sensor`, e.g. a copy of
  `tests/fixtures/kicad/kicad10-variant.kicad_sch` plus an empty
  `.kicad_pro`). Diagrams come from `scripts/make-diagrams.py`.
- **stdout is the MCP protocol** in server mode. Diagnostics go to stderr.
- **Never assume the working directory.** MCP clients start the server from
  the project, from `$HOME` or from `/`. Resolve user paths through
  `src/paths.ts` (`resolveExisting`, `pickSchematic`), never `process.cwd()`
  directly.
- **Unknown stock is not zero stock.** A part the data source returns without
  a stock figure is `stockUnknown: true`; it is kept, warned about and shown
  as "unknown". Do not turn it back into a hard filter.
- **Tool output is a contract**: one text block, a one-line summary, a blank
  line, then fenced compact JSON (`ok()` in `src/tools/common.ts`). The CLI
  and the tests parse it.
- **Adding a supported AI tool** means one entry in `CLIENTS` in
  `src/cli/setup.ts` (config file, entry shape, skill folder, detection
  directory) plus a row in the README tables and a case in
  `tests/cli/setup.test.ts`. Check the tool's current documentation first —
  these locations change.

## Layout

| Path | Contents |
|---|---|
| `src/kicad/` | `.kicad_sch` / BOM CSV parsing, value parsing |
| `src/jlc/` | parts data clients: live API, local DB, hosted Worker |
| `src/engine/` | ranking, suggestion flow, cost |
| `src/tools/` | MCP tool definitions |
| `src/cli/` | `setup` (per-tool config writers), `doctor`, CLI rendering |
| `src/guide.ts`, `src/paths.ts` | skill text as prompts/resources; path resolution |
| `skills/jlcpcb-parts/` | the agent skill (SKILL.md + references) |
| `worker/` | Cloudflare D1 catalog API |
| `CONTRACTS.md`, `docs/*-notes.md` | module contracts, live API findings |
