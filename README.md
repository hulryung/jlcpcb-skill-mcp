# jlcpcb-skill-mcp

**English** | [한국어](README.ko.md) | [📖 Docs site](https://hulryung.github.io/jlcpcb-skill-mcp/)

An MCP server, CLI and agent skill that picks JLCPCB/LCSC parts for your KiCad circuit with **assembly cost in mind** — for Claude Code, Codex, Cursor, GitHub Copilot, Gemini CLI, OpenCode, Windsurf and any other tool that speaks MCP or can run a shell command.

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup   # registers the server + skill in the AI tools you have
```

> 📖 **Docs & install guide:** https://hulryung.github.io/jlcpcb-skill-mcp/

Not just search — it automates part *selection*:

- **Basic > Preferred > Extended tier priority** — Extended parts carry a $3 loading fee per unique part (Basic is free; Preferred Extended is waived on Economic PCBA)
- **Stock risk checks** — verifies stock covers 5–10× your production need
- **Quantity-tiered pricing** — costs are computed at the price break your order quantity actually hits
- **KiCad integration** — parses `.kicad_sch` schematics / BOM CSVs directly and matches lines to LCSC part numbers
- **Package consolidation hints** — flags the same value scattered across 0603/0805 to save reel changes

Data comes from the public [jlcsearch](https://github.com/tscircuit/jlcsearch) API by tscircuit.

## Demo

One command takes the example ESP32-C3 board from schematic to a costed, tier-aware BOM (live data):

![Demo — suggesting JLCPCB parts for the example ESP32-C3 board](docs/demo.gif)

And the same thing inside a **real Claude Code session** — one natural-language request ("Search for parts and pick the right ones for this board, for a 20-board production run.") drives the skill + MCP tools end to end:

![Demo — a live Claude Code session picking parts via the plugin](docs/demo-claude.gif)

(Also available as MP4: [script demo](docs/demo.mp4) · [session demo](docs/demo-claude.mp4). Re-render with `vhs docs/demo.tape` / `vhs docs/demo-claude.tape`.)

## Install

Needs Node.js 18+. One command registers the MCP server **and** the part-selection skill in every AI tool it finds on your machine:

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup
```

It detects the tools you have, writes each one's config in its own format (existing entries are kept; files it changes get a one-time `.bak`), and installs a copy under `~/.local/share/jlcpcb-parts-mcp` so the server starts instantly and offline. Rerun it to update. Then restart the tool and ask:

> Pick JLCPCB parts for this board, 20 boards.

Name tools explicitly, preview, or undo:

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup cursor codex     # only these
npx -y github:hulryung/jlcpcb-skill-mcp setup --dry-run        # show what would change
npx -y github:hulryung/jlcpcb-skill-mcp setup --list           # every supported tool and its files
npx -y github:hulryung/jlcpcb-skill-mcp setup --remove         # take it out again
npx -y github:hulryung/jlcpcb-skill-mcp doctor                 # check the install and the data source
```

### Supported tools

| Tool | `setup` id | MCP server registered in | Skill installed to |
|---|---|---|---|
| Claude Code | `claude` | via `claude mcp add` (or the plugin, below) | `~/.claude/skills` |
| OpenAI Codex (CLI / IDE) | `codex` | `~/.codex/config.toml` | `~/.agents/skills` |
| Cursor | `cursor` | `~/.cursor/mcp.json` | `~/.cursor/skills` |
| GitHub Copilot (CLI, VS Code agent) | `copilot` | `~/.copilot/mcp-config.json` | `~/.copilot/skills` |
| VS Code workspace | `vscode` | `.vscode/mcp.json` (project scope) | `.github/skills` |
| Gemini CLI | `gemini` | `~/.gemini/settings.json` | `~/.gemini/skills` |
| OpenCode | `opencode` | `~/.config/opencode/opencode.json` | `~/.config/opencode/skills` |
| Windsurf | `windsurf` | `~/.codeium/windsurf/mcp_config.json` | — |
| Devin (desktop / CLI) | `devin` | `~/.config/devin/mcp_config.json` | `~/.config/devin/skills` |
| Claude Desktop | `claude-desktop` | `claude_desktop_config.json` | — |
| Cline, Zed | `cline`, `zed` | prints the snippet to paste | — |

Tools without a skill system still get the selection rules: the server ships them as the MCP prompt **`pick_parts`** and the resource `jlcpcb://guide/part-selection`, and summarizes them in its server instructions.

These file locations follow each tool's documentation as of December 2026; run `setup --list` to see exactly what would be touched on your machine. If a config file is not plain JSON (comments), `setup` leaves it alone and prints the entry to add by hand.

### Share it with a team (project scope)

Commit the configuration to the board's repository so everyone who opens it gets the server and the skill:

```bash
cd ~/dev/my-board
npx -y github:hulryung/jlcpcb-skill-mcp setup all --scope project
```

This writes `.mcp.json` (Claude Code, Copilot), `.cursor/mcp.json`, `.codex/config.toml`, `.vscode/mcp.json`, `.gemini/settings.json`, `opencode.json`, `.devin/mcp_config.json`, and one shared skill copy in `.agents/skills` (plus `.claude/skills` and `.github/skills`). Project files start the server with `npx -y github:hulryung/jlcpcb-skill-mcp`, so they contain no machine-specific paths. Pick fewer tools by naming them instead of `all`.

### Other ways to install

**Claude Code plugin** — skill + MCP, updated from the `/plugin` menu:

```
/plugin marketplace add hulryung/jlcpcb-skill-mcp
/plugin install jlcpcb-parts@jlcpcb-tools
```

**Gemini CLI extension** — skill + MCP:

```bash
gemini extensions install https://github.com/hulryung/jlcpcb-skill-mcp
```

**By hand, any MCP client** — it is a plain stdio server:

```json
{
  "mcpServers": {
    "jlcpcb-parts": { "command": "npx", "args": ["-y", "github:hulryung/jlcpcb-skill-mcp"] }
  }
}
```

**From a checkout** (for development): `npm install && npm run build`, then `node dist/index.js setup` registers that checkout. The repository's own `.mcp.json`, `.claude/skills` and `.agents/skills` make the server and skill available when you open this directory in Claude Code, Codex or Cursor.

## Use it without MCP (command line)

The same binary is a CLI, so an agent that only has a shell — or you — can use every tool directly:

```bash
jlcpcb-parts suggest ~/dev/my-board --qty 50          # whole-BOM suggestion + cost, as Markdown
jlcpcb-parts suggest board.kicad_sch --qty 50 --json  # the exact JSON the MCP tool returns
jlcpcb-parts analyze bom.csv
jlcpcb-parts passives resistor 10k --package 0603
jlcpcb-parts search "USB-C 16pin" --tier basic
jlcpcb-parts part C25804
jlcpcb-parts alternatives C51118
jlcpcb-parts cost C25804:4 C14663:3 C51118 --qty 10
jlcpcb-parts import C25804 C7593 --project ~/dev/my-board
jlcpcb-parts guide                                    # the part-selection rules
```

`jlcpcb-parts` here stands for `npx -y github:hulryung/jlcpcb-skill-mcp`; with no arguments the same command is the MCP server. Paths may be a `.kicad_sch`, a BOM `.csv`, a `.kicad_pro` or the project directory.

## Working alongside KiCad

KiCad itself is not an MCP client, so the integration is "your AI tool next to KiCad": open the board's directory in the tool and ask it to pick parts. The skill runs `analyze_kicad` → `suggest_bom_parts` → resolves review lines → estimates cost; ask it to write LCSC fields into the schematic and it edits the file for you. **After schematic edits, press F8 in KiCad (Update PCB from Schematic).** For hierarchical designs pass the root sheet (or the project directory) — sub-sheets are followed automatically.

## Parts data source

By default the server queries the public [jlcsearch](https://github.com/tscircuit/jlcsearch) API — nothing to configure. Two alternatives:

**Hosted catalog API on Cloudflare D1 (zero download).** A [Cloudflare Worker](worker/) serves the full in-stock JLCPCB catalog (~693k parts). Point the server at it during setup:

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup --api-url https://jlcpcb-parts-api.dkkang7484.workers.dev
```

(equivalent to setting `JLCPCB_API_URL` in the server's environment). The KiCad file tools still run locally; only the parts data comes from D1, and `get_part` proxies live jlcsearch for fresh stock + preferred tier. Deploy your own with `npm run build:d1-db` + the runbook in [worker/README.md](worker/README.md) — it fits the D1 **free plan** (~330 MB < 500 MB).

**Local parts database (optional).** You can instead run against a **local copy of the full JLCPCB catalog** — no rate limits, no dependency on a third-party mirror, and complete results (the live mirror caps some queries at 100 rows).

```bash
npm run db:update      # downloads ~830 MB, expands to ~4.9 GB at ~/.cache/jlcpcb-parts/
```

Requires the `unzip` CLI and Node ≥ 22 (built-in `node:sqlite`). The server auto-detects the DB on start and switches to **hybrid mode**: search runs offline over the full catalog, while `get_part` still hits the live API for fresh stock and the preferred-tier flag before you commit to a part. The download is a snapshot (from [bouni/kicad-jlcpcb-tools](https://github.com/bouni/kicad-jlcpcb-tools), rebuilt daily) so stock figures are approximate until that final live check — always re-verify before ordering.

- Refreshes when older than 7 days (`npm run db:update -- --force` to force).
- `JLCPCB_PARTS_DB=/path/to/parts-fts5.db` overrides the location.
- The catalog DB distinguishes only Basic vs Extended (not Preferred); preferred-extended detection still comes from the live API on `get_part`. Basic detection matches the live data (verified 13/13 on real boards).

## MCP tools (8), prompts and resources

| Tool | Purpose |
|---|---|
| `search_parts` | Free-text search (package / tier / min-stock filters) |
| `search_passives` | Parametric R/C search — understands `"10k"`, `"4k7"`, `"100nF"` notation |
| `get_part` | Detail lookup by LCSC number (price breaks, attributes) |
| `find_alternatives` | Same-spec substitutes, ranked by tier/stock/price |
| `analyze_kicad` | `.kicad_sch` / BOM CSV → grouped BOM lines (DNP and LCSC fields honored) |
| `suggest_bom_parts` | Whole-BOM matching + ranking + cost (the core tool) |
| `estimate_assembly_cost` | Component cost + loading fees for a chosen part list |
| `import_part_to_kicad` | Fetch a part's symbol + footprint + 3D model into a KiCad project's libraries, registered and ready to place (via [kicad-lcsc-manager](https://github.com/hulryung/kicad-lcsc-manager) + python3) |

All lookups are annotated read-only, so clients that support it can run them without a confirmation prompt; only `import_part_to_kicad` writes files. `suggest_bom_parts` answers in a compact form by default (about 0.5 kB per BOM line) so a large BOM fits in one response; pass `detail: "full"` for every candidate with scores and reasons.

| Prompt / resource | Purpose |
|---|---|
| prompt `pick_parts` (`path`, `board_qty`) | The full selection workflow as a ready-made request — shows up as a slash command in clients that list MCP prompts |
| prompt `find_substitute` (`lcsc`, `reason`) | Find a cheaper-to-assemble or better-stocked replacement for one part |
| resource `jlcpcb://guide/part-selection` | The selection rules (same text as the skill) for clients without skills |
| resource `jlcpcb://guide/heuristics` | Reference: Economic vs Standard PCBA, E-series substitution, derating |

**Paths.** File tools accept a `.kicad_sch`, a BOM `.csv`, a `.kicad_pro` or the project directory. Absolute paths always work; relative ones are tried against the server's working directory, `$JLCPCB_PROJECT_DIR` and the workspace roots the client reports — tools launch MCP servers from different directories, so this is what makes "the schematic in this repo" work everywhere.

## Example run (real output)

The bundled example board `examples/esp32c3-sensor` (ESP32-C3 + AMS1117 + USB-C + 15 passives), for a 20-board run:

```bash
npm run demo
```

| Refs | Qty | Value | Pkg | LCSC | Tier | Stock | Unit | Status |
|---|---|---|---|---|---|---|---|---|
| J1 | 1 | USB-C | — | C165948 | extended | 336,394 | $0.16 | preassigned |
| U2 | 1 | AMS1117-3.3 | SOT-223 | C6186 | **basic** | 1,490,681 | $0.15 | preassigned |
| U1 | 1 | ESP32-C3 | QFN-32 | C2838500 | extended | 8,750 | $1.55 | needs_review |
| R1 R2 | 2 | 10k | 0603 | C25804 | **basic** | 37,165,617 | $0.0008 | matched |
| R3 R4 | 2 | 5.1k | 0603 | C23186 | **basic** | 7,571,904 | $0.0009 | matched |
| C1 C2 | 2 | 100nF | 0603 | C14663 | **basic** | 81,299,425 | $0.0022 | matched |
| … | | | | | | | | |

```
Components $39.05 + Loading fees $9.00 (3 extended parts × $3) = $48.05  ($2.40/board)
needs review: U1 (IC matched via text — verify footprint), SW1 (switch matched via text)
```

(Figures are from when the example was recorded.) Passives all land on basic-tier parts; low-confidence matches (IC text search, package prefix match) are flagged `needs_review` instead of being silently accepted.

## Selection rules (encoded in the engine + skill)

1. **Hard filters**: out-of-stock dropped; resistance ±0.5% / capacitance ±5% value match; package match (exact for passives, prefix-tolerant for ICs with a review flag); tolerance at least as tight as requested
2. **Scoring**: tier (basic +100 / preferred +60 / extended +0) → stock adequacy (+25 plus depth bonus) → price (+15) → tolerance (+3)
3. **Cost**: the loading fee counts once per unique extended part (no double-charging a part reused across lines)

## Limitations & caveats

- jlcsearch is an **unofficial** mirror of JLCPCB data. Stock and prices are snapshots — **re-verify with `get_part` right before ordering**.
- The mirror currently returns no stock figure for many parts, including common Basic passives. Those are kept and marked **stock unknown** (never shown as 0); check them on JLCPCB before ordering.
- Text matching for ICs/connectors is a convenience — always verify the MPN and datasheet (`needs_review` is that signal).
- Supports KiCad 6–9 `.kicad_sch` files and common BOM CSV exports.

## Development

```bash
npm install && npm run build
npm test          # full test suite (vitest)
npm run demo      # live end-to-end demo
npm run smoke     # stdio smoke test of the built server
npm run bundle    # refresh dist-plugin/index.mjs — commit it with any server change
```

`dist-plugin/index.mjs` is the committed, dependency-free bundle that `npx github:…`, the Claude plugin and the Gemini extension all run, so it must be rebuilt and committed whenever `src/` changes. Agent-facing contributor notes are in [AGENTS.md](AGENTS.md).

Layout: `src/kicad` (parsers) · `src/jlc` (API client) · `src/engine` (ranking/cost) · `src/tools` (MCP tools) · `src/cli` (setup, doctor, command line) · `skills/` (the agent skill) — module contracts in `CONTRACTS.md`, live API findings in `docs/jlcsearch-api-notes.md`.

## Credits

- Data: [tscircuit/jlcsearch](https://github.com/tscircuit/jlcsearch), upstream data pipeline [yaqwsx/jlcparts](https://github.com/yaqwsx/jlcparts)
- Unofficial project, not affiliated with JLCPCB/LCSC.

MIT License
