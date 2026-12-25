<p align="center">
  <img src="docs/images/icon.png" width="96" height="96" alt="">
</p>

<h1 align="center">jlcpcb-skill-mcp</h1>

<p align="center">
  Pick JLCPCB/LCSC parts for a KiCad board with the <b>assembly cost</b> in the ranking.<br>
  An MCP server, a command line and an agent skill in one program.
</p>

<p align="center">
  <b>English</b> · <a href="README.ko.md">한국어</a> · <a href="https://hulryung.github.io/jlcpcb-skill-mcp/">Docs site</a>
</p>

![A KiCad schematic turned into a costed JLCPCB BOM from the shell](docs/demo.gif)

## Quick start

Needs Node.js 18 or newer.

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup
```

That registers the MCP server and installs the part-selection skill in every AI coding tool it finds on your machine. Restart the tool, open your board's folder and ask:

> Pick JLCPCB parts for this board, 20 boards.

You get a BOM with an LCSC number per line, the tier, stock and price at your quantity, the cost including loading fees, and a list of the lines that still need your eyes.

No AI tool at hand? The same program works from the shell:

```bash
npx -y github:hulryung/jlcpcb-skill-mcp suggest ~/dev/my-board --qty 20
```

## What it does

It is not a search box. It automates part *selection*:

- **Tier before price.** Basic parts first, then Preferred, then Extended, because an Extended part costs a one-time $3 loading fee per unique part.
- **Stock that survives the order.** Stock is checked against 5× your production need; a part the data source reports no stock figure for is shown as *unknown*, never as zero.
- **The price you will pay.** Costs use the price break your order quantity actually hits.
- **Reads KiCad directly.** `.kicad_sch` from KiCad 6 to 10 (hierarchical sheets followed), BOM CSV exports, DNP flags, existing LCSC fields, and KiCad 10 design variants.
- **Says when it is unsure.** An IC or connector matched only by text is flagged `needs_review` instead of being accepted.
- **Makes the part usable.** A chosen part's symbol, footprint and 3D model go into the project's KiCad libraries, with a pin/pad check.

![Tiers and loading fees: basic $0, preferred $0 on Economic PCBA, extended $3 per unique part](docs/images/tiers.svg)

## How it works

![Five steps: analyze, suggest, review, cost, import](docs/images/workflow.svg)

![One program serves AI tools over MCP and the shell, reads the KiCad project, queries parts data and drives the kicad-lcsc-manager import engine](docs/images/how-it-works.svg)

Inside a real Claude Code session, one request drives the skill and the tools end to end (recorded with 0.2):

![A Claude Code session picking parts through the plugin](docs/demo-claude.gif)

## Install

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup                  # every detected tool
npx -y github:hulryung/jlcpcb-skill-mcp setup cursor codex     # only these
npx -y github:hulryung/jlcpcb-skill-mcp setup --dry-run        # show what would change
npx -y github:hulryung/jlcpcb-skill-mcp setup --list           # every supported tool and its files
npx -y github:hulryung/jlcpcb-skill-mcp setup --remove         # take it out again
npx -y github:hulryung/jlcpcb-skill-mcp doctor                 # check the install
```

![setup --dry-run and doctor](docs/demo-setup.gif)

`setup` writes each tool's config in that tool's own format. Existing entries are kept, and a file it changes gets a one-time `.bak`. It also installs a copy under `~/.local/share/jlcpcb-parts-mcp`, so the server starts at once and offline. Run it again to update.

### Supported tools

| Tool | `setup` id | MCP server registered in | Skill installed to |
|---|---|---|---|
| Claude Code | `claude` | via `claude mcp add` (or the plugin, below) | `~/.claude/skills` |
| OpenAI Codex (CLI, IDE) | `codex` | `~/.codex/config.toml` | `~/.agents/skills` |
| Cursor | `cursor` | `~/.cursor/mcp.json` | `~/.cursor/skills` |
| GitHub Copilot (CLI, VS Code) | `copilot` | `~/.copilot/mcp-config.json` | `~/.copilot/skills` |
| Google Antigravity (`agy`, app, IDE) | `antigravity` | `~/.gemini/config/mcp_config.json` | `~/.gemini/config/skills` |
| Gemini CLI | `gemini` | `~/.gemini/settings.json` | `~/.gemini/skills` |
| OpenCode | `opencode` | `~/.config/opencode/opencode.json` | `~/.config/opencode/skills` |
| Devin (desktop, CLI) | `devin` | `~/.config/devin/mcp_config.json` | `~/.config/devin/skills` |
| Cline (CLI) | `cline` | `~/.cline/data/settings/cline_mcp_settings.json` | `~/.cline/skills` |
| Zed | `zed` | prints the snippet for `settings.json` | `~/.agents/skills` |
| Claude Desktop | `claude-desktop` | `claude_desktop_config.json` | none |
| Windsurf (legacy file) | `windsurf` | `~/.codeium/windsurf/mcp_config.json` | none |
| VS Code workspace (legacy file) | `vscode` | `.vscode/mcp.json`, project scope | `.github/skills` |

These locations follow each tool's documentation as of December 2026. Three things changed this year:

- **Antigravity** keeps servers in its own `mcp_config.json`, not in the `settings.json` Gemini CLI used.
- **VS Code** now reads the Copilot files (`~/.copilot/mcp-config.json`, a workspace `.mcp.json`). `.vscode/mcp.json` belongs to the Local harness, which VS Code's documentation marks for removal in February 2027. Use `copilot`.
- **Windsurf** is documented as Devin Desktop and reads Devin's files. Use `devin`. The `windsurf` id still writes the old file for installs that have not moved.

A tool without a skill system still gets the selection rules: the server ships them as the MCP prompt `pick_parts` and the resource `jlcpcb://guide/part-selection`.

### Share it with a team

Commit the configuration to the board's repository, and everyone who opens it gets the server and the skill:

```bash
cd ~/dev/my-board
npx -y github:hulryung/jlcpcb-skill-mcp setup all --scope project
```

This writes `.mcp.json` (Claude Code, Copilot), `.cursor/mcp.json`, `.codex/config.toml`, `.agents/mcp_config.json` (Antigravity), `.gemini/settings.json`, `opencode.json`, `.devin/mcp_config.json`, and the skill in `.agents/skills`, `.claude/skills`, `.github/skills` and `.cline/skills`. Project files start the server with `npx -y github:hulryung/jlcpcb-skill-mcp`, so they hold no machine-specific path. Name the tools you want instead of `all` to write fewer files.

### Other ways to install

**Claude Code plugin** (skill and MCP server, updated from the `/plugin` menu):

```
/plugin marketplace add hulryung/jlcpcb-skill-mcp
/plugin install jlcpcb-parts@jlcpcb-tools
```

Use either the plugin or `setup claude`. With both, the same tools may be listed twice.

**Gemini CLI extension** (Antigravity imports it with `agy plugin import gemini`):

```bash
gemini extensions install https://github.com/hulryung/jlcpcb-skill-mcp
```

**By hand, any MCP client.** It is a plain stdio server:

```json
{
  "mcpServers": {
    "jlcpcb-parts": { "command": "npx", "args": ["-y", "github:hulryung/jlcpcb-skill-mcp"] }
  }
}
```

**From a checkout:** `npm install && npm run build`, then `node dist/index.js setup` registers that checkout.

## Use it from the command line

Every tool is also a command, so an agent that only has a shell can use them, and so can you:

```bash
jlcpcb-parts suggest ~/dev/my-board --qty 50          # whole-BOM suggestion with cost
jlcpcb-parts suggest board.kicad_sch --qty 50 --json  # the exact JSON the MCP tool returns
jlcpcb-parts analyze ~/dev/my-board --variant Lite    # the BOM of one KiCad 10 variant
jlcpcb-parts passives resistor 10k --package 0603
jlcpcb-parts search "USB-C 16pin" --tier basic
jlcpcb-parts part C25804
jlcpcb-parts alternatives C51118
jlcpcb-parts cost C25804:4 C14663:3 C51118 --qty 10
jlcpcb-parts import C25804 C7593 --project ~/dev/my-board
jlcpcb-parts guide                                    # the part-selection rules
```

`jlcpcb-parts` stands for `npx -y github:hulryung/jlcpcb-skill-mcp`. With no arguments the same command is the MCP server. A path may be a `.kicad_sch`, a BOM `.csv`, a `.kicad_pro` or the project directory.

On a terminal the output is laid out in aligned, coloured tables. Piped to a file or read by an agent it is Markdown, as before (`JLCPCB_PLAIN=1` forces Markdown, `NO_COLOR` is honoured).

## Working with KiCad

KiCad is not an MCP client, so the integration is your AI tool next to KiCad: open the board's directory in the tool and ask it to pick parts. Ask it to write the LCSC fields into the schematic and it edits the file. **After a schematic edit, press F8 in KiCad (Update PCB from Schematic).** For a hierarchical design pass the root sheet or the project directory; sub-sheets are followed.

![A KiCad 10 design variant, then parts imported into the project libraries](docs/demo-kicad.gif)

### KiCad 10 design variants

A KiCad 10 schematic can define variants: builds of one board that fit different parts. `analyze_kicad` lists the variants it finds. Pass one as `variant` (or `--variant Lite`) and the BOM follows that build: its DNP flags, its in-BOM flags and its field overrides such as a different value or LCSC number. Without it you get the base design. The result matches KiCad's own `kicad-cli sch export bom --variant`.

### Importing parts into the project

`import_part_to_kicad` (or `jlcpcb-parts import`) fetches a part's symbol, footprint and 3D model (STEP and WRL), writes them under the project's `libs/lcsc/` and registers the libraries in the project's `sym-lib-table` and `fp-lib-table`.

- **It only adds what is missing.** A part imported earlier is reported as `already_present` and its symbol and footprint are kept, including edits you made since. Pass `overwrite` to replace them.
- **It checks the result.** Each part comes back with a pin/pad comparison ("33 pins, 33 pads") and the engine's warnings, such as pins without pads or a part that has no 3D model.
- **It shares the pipeline of the KiCad plugin.** The work is done by [kicad-lcsc-manager](https://github.com/hulryung/kicad-lcsc-manager) 0.11 or newer, run headless, so parts imported here and from the plugin's dialog land in the same libraries.

It needs:

- the kicad-lcsc-manager plugin. Install it from KiCad's Plugin and Content Manager; it is found in KiCad's plugin folder for any installed KiCad version, in a checkout next to this one, or where `KICAD_LCSC_MANAGER` points;
- a Python 3. The one on `PATH` is used, else the interpreter KiCad ships (`JLCPCB_PYTHON` overrides);
- a project with a `.kicad_pro` file.

`jlcpcb-parts doctor` reports which engine and Python it found.

## MCP tools, prompts and resources

| Tool | Purpose |
|---|---|
| `search_parts` | Free-text search with package, tier and minimum-stock filters |
| `search_passives` | Parametric R/C search; understands `"10k"`, `"4k7"`, `"100nF"` |
| `get_part` | Detail by LCSC number: price breaks, attributes |
| `find_alternatives` | Same-spec substitutes, ranked by tier, stock and price |
| `analyze_kicad` | `.kicad_sch` or BOM CSV to grouped BOM lines; DNP, LCSC fields and variants honoured |
| `suggest_bom_parts` | Whole-BOM matching, ranking and cost (the core tool) |
| `estimate_assembly_cost` | Component cost and loading fees for a chosen part list |
| `import_part_to_kicad` | Symbol, footprint and 3D model into a KiCad project's libraries |

| Prompt or resource | Purpose |
|---|---|
| prompt `pick_parts` (`path`, `board_qty`) | The full selection workflow as a ready-made request; a slash command in clients that list MCP prompts |
| prompt `find_substitute` (`lcsc`, `reason`) | Find a cheaper-to-assemble or better-stocked replacement for one part |
| resource `jlcpcb://guide/part-selection` | The selection rules, for clients without skills |
| resource `jlcpcb://guide/heuristics` | Economic vs Standard PCBA, E-series substitution, derating |

- **Read-only by default.** Every lookup is annotated read-only, so a client that supports it can run them without a confirmation prompt. Only `import_part_to_kicad` writes files.
- **Structured output.** Each tool declares an output schema and returns its result both as text (a one-line summary and the JSON) and as `structuredContent`. Set `JLCPCB_STRUCTURED_OUTPUT=0` in the server's environment if your client shows both and you want the text only.
- **Sized for large BOMs.** `suggest_bom_parts` answers in a compact form, about 0.5 kB per BOM line. Pass `detail: "full"` for every candidate with scores and reasons.
- **Paths.** Absolute paths always work. A relative path is tried against the server's working directory, `$JLCPCB_PROJECT_DIR` and the workspace roots the client reports, because tools start MCP servers from different directories.

## Parts data

By default the server queries the public [jlcsearch](https://github.com/tscircuit/jlcsearch) API by tscircuit, with nothing to configure. There are two alternatives.

<details>
<summary><b>Hosted catalog on Cloudflare D1</b> (no download)</summary>

A [Cloudflare Worker](worker/) serves the full in-stock JLCPCB catalog (about 693k parts). Point the server at it during setup:

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup --api-url https://jlcpcb-parts-api.dkkang7484.workers.dev
```

This is the same as setting `JLCPCB_API_URL` in the server's environment. The KiCad file tools still run locally; only the parts data comes from D1, and `get_part` asks live jlcsearch for fresh stock and the preferred tier. To deploy your own, run `npm run build:d1-db` and follow [worker/README.md](worker/README.md). It fits the D1 free plan (about 330 MB of 500 MB).

</details>

<details>
<summary><b>Local parts database</b> (offline search over the full catalog)</summary>

```bash
npm run db:update      # downloads about 830 MB, expands to about 4.9 GB in ~/.cache/jlcpcb-parts/
```

This needs the `unzip` command and Node 22 or newer (for the built-in `node:sqlite`). The server finds the database on start and switches to hybrid mode: search runs offline over the full catalog, and `get_part` still asks the live API for fresh stock and the preferred-tier flag. The download is a snapshot from [bouni/kicad-jlcpcb-tools](https://github.com/bouni/kicad-jlcpcb-tools), rebuilt daily, so stock figures are approximate until that final live check.

- It refreshes when older than 7 days (`npm run db:update -- --force` forces it).
- `JLCPCB_PARTS_DB=/path/to/parts-fts5.db` overrides the location.
- The catalog distinguishes Basic from Extended only. Preferred Extended still comes from the live API on `get_part`.

</details>

## Selection rules

1. **Hard filters.** Out-of-stock parts are dropped. Resistance must match within ±0.5%, capacitance within ±5%. The package must match: exactly for passives, by prefix for ICs with a review flag. The tolerance must be at least as tight as requested.
2. **Scoring.** Tier (basic +100, preferred +60, extended +0), then stock adequacy (+25 and a depth bonus), then price (+15), then tolerance (+3).
3. **Cost.** The loading fee counts once per unique extended part, however many lines reuse it.

The full doctrine, with per-component guidance and the output format, is the skill in [skills/jlcpcb-parts](skills/jlcpcb-parts/SKILL.md).

## Limitations

- jlcsearch is an **unofficial** mirror of JLCPCB data. Stock and prices are snapshots. **Check each part with `get_part` right before you order.**
- The mirror currently returns no stock figure for many parts, common Basic passives included. They are kept and marked *stock unknown*. Check them on JLCPCB.
- Text matching for ICs and connectors is a convenience. Verify the MPN and the datasheet; `needs_review` is that signal.
- Schematics from KiCad 6 to 10 and common BOM CSV exports are supported. A sheet used several times in a hierarchy is counted once per use, under each use's own references; KiCad 6 files carry no such data, so there it is counted once and a warning says so.
- This is an unofficial project, not affiliated with JLCPCB or LCSC.

## What's new in 0.4

- **KiCad 10**: schematics saved by KiCad 10 and its design variants (`variant`, `--variant`).
- **Import, reworked for kicad-lcsc-manager 0.11 and 0.12**: finds the plugin where KiCad installs it, adds only what is missing unless `overwrite` is set, reports the pin/pad check and warnings, uses KiCad's Python when none is on `PATH`, and refuses a folder without a project file instead of scattering libraries.
- **Tools that moved**: Google Antigravity, the Cline CLI and Zed's skills are set up; VS Code and Windsurf legacy files are labelled as such.
- **MCP structured output** on every tool, and terminal-friendly tables in the command line.
- `doctor` reports the import engine and Python it found.

## Development

```bash
npm install && npm run build
npm test          # the test suite (vitest, no network)
npm run demo      # live end-to-end demo
npm run smoke     # stdio smoke test of the built server
npm run bundle    # refresh dist-plugin/index.mjs; commit it with any server change
```

`dist-plugin/index.mjs` is the committed, dependency-free bundle that `npx github:…`, the Claude plugin and the Gemini extension all run, so rebuild and commit it whenever `src/` changes. Notes for coding agents working on this repository are in [AGENTS.md](AGENTS.md).

- **Layout:** `src/kicad` (parsers), `src/jlc` (parts data clients), `src/engine` (ranking, cost), `src/tools` (MCP tools), `src/cli` (setup, doctor, command line), `skills/` (the agent skill), `worker/` (the D1 catalog API).
- **Reference:** module contracts in [CONTRACTS.md](CONTRACTS.md), live API findings in [docs/jlcsearch-api-notes.md](docs/jlcsearch-api-notes.md).
- **Media:** the demos are [VHS](https://github.com/charmbracelet/vhs) tapes (`vhs docs/demo.tape`, also `demo-setup` and `demo-kicad`); the diagrams come from `python3 scripts/make-diagrams.py docs/images`.

## Credits

- Parts data: [tscircuit/jlcsearch](https://github.com/tscircuit/jlcsearch); upstream pipeline [yaqwsx/jlcparts](https://github.com/yaqwsx/jlcparts).
- Import engine: [kicad-lcsc-manager](https://github.com/hulryung/kicad-lcsc-manager).

MIT License
