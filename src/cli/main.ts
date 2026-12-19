/**
 * Command-line mode. With no arguments the binary is the stdio MCP server;
 * with a command it is a CLI for setup and for agents that only have a shell.
 * Tool commands go through the real MCP server in-process, so their behavior
 * and output are identical to what an MCP client gets.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer, dataSourceLabel } from "../server.js";
import { heuristicsGuide, selectionGuide, skillSourceDir } from "../guide.js";
import { REPO, SERVER_NAME, VERSION } from "../version.js";
import { renderMarkdown, toTerminal } from "./render.js";
import { checkEngine, findPython } from "../tools/import-part.js";
import {
  CLIENTS,
  DEFAULT_SPEC,
  detectClients,
  findClient,
  installCopy,
  planLaunch,
  runSetup,
  type Action,
  type ClientDef,
  type Runner,
  type Scope,
  type SetupEnv,
} from "./setup.js";

const BIN = "jlcpcb-parts";

const HELP = `${BIN} ${VERSION} — JLCPCB/LCSC part selection for KiCad (MCP server + CLI)

Usage:
  ${BIN}                         start the MCP server on stdio (what AI tools run)
  ${BIN} setup [clients...]      register the server + skill in your AI tools
  ${BIN} doctor                  check the install, the data source and each tool
  ${BIN} <command> [...]         run one tool from the shell

Setup:
  setup                          configure every detected tool (user scope)
  setup cursor codex             configure the named tools
  setup all --scope project      write project files (.mcp.json, .cursor/, .agents/skills, ...)
  setup --list                   list supported tools and what would be touched
  options: --scope user|project  --dry-run  --remove  --no-skill  --no-mcp
           --runner auto|node|npx  --spec <npx spec>  --api-url <url>  --env KEY=VALUE

Tools (add --json for machine-readable output):
  analyze <path> [--variant NAME]              BOM lines of a .kicad_sch / BOM .csv / project dir
  suggest <path> [--qty N] [--full] [--variant NAME]
                                               pick parts for the whole BOM, with cost
  search <query> [--package P] [--tier T] [--min-stock N] [--limit N]
  passives <resistor|capacitor> <value> [--package P] [--limit N]
  part <C-number>                              tier, stock, price breaks, attributes
  alternatives <C-number> [--limit N]          ranked substitutes
  cost <C-number>[:qty] ... --qty N            component cost + loading fees
  import <C-number> ... --project <dir>        symbol/footprint/3D into a KiCad project
  call <tool> ['<json args>']                  call any MCP tool by name
  tools                                        list MCP tools
  guide [--heuristics]                         print the part-selection guide

Environment:
  JLCPCB_API_URL       hosted catalog API instead of the public jlcsearch API
  JLCPCB_PARTS_DB      local catalog database (see README)
  JLCPCB_PROJECT_DIR   base directory for relative paths
  JLCPCB_PLAIN=1       print Markdown even on a terminal (NO_COLOR is honoured too)
`;

function fail(message: string): never {
  process.stderr.write(`${BIN}: ${message}\n`);
  process.exit(2);
}

type Flags = Record<string, string | boolean | string[] | undefined>;

function parse(
  argv: string[],
  options: NonNullable<ParseArgsConfig["options"]>,
): { values: Flags; positionals: string[] } {
  try {
    const parsed = parseArgs({
      args: argv,
      options: { json: { type: "boolean" }, help: { type: "boolean", short: "h" }, ...options },
      allowPositionals: true,
    });
    return { values: parsed.values as Flags, positionals: parsed.positionals };
  } catch (e) {
    fail(`${(e as Error).message} (see \`${BIN} --help\`)`);
  }
}

function int(value: unknown, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) fail(`--${flag} expects a positive integer, got "${String(value)}"`);
  return n;
}

// ---------------------------------------------------------------------------
// Tool commands
// ---------------------------------------------------------------------------

interface ToolResult {
  isError: boolean;
  summary: string;
  data: unknown;
}

async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const server = buildServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: `${SERVER_NAME}-cli`, version: VERSION });
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

export function splitToolText(text: string): { summary: string; data: unknown } {
  const m = /^([\s\S]*?)\n\n```json\n([\s\S]*)\n```\s*$/.exec(text);
  if (!m) return { summary: text, data: undefined };
  try {
    return { summary: m[1], data: JSON.parse(m[2]) };
  } catch {
    return { summary: text, data: undefined };
  }
}

async function callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  return withClient(async (client) => {
    const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 });
    const blocks = (res.content ?? []) as Array<{ type: string; text?: string }>;
    const text = blocks.map((b) => b.text ?? "").join("\n");
    return { isError: res.isError === true, ...splitToolText(text) };
  });
}

async function runTool(name: string, args: Record<string, unknown>, json: boolean): Promise<number> {
  const clean = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
  let res: ToolResult;
  try {
    res = await callTool(name, clean);
  } catch (e) {
    res = { isError: true, summary: (e as Error).message, data: undefined };
  }
  if (res.isError) {
    if (json) process.stdout.write(`${JSON.stringify({ error: res.summary })}\n`);
    else process.stderr.write(`${res.summary}\n`);
    return 1;
  }
  if (json) {
    process.stdout.write(`${JSON.stringify(res.data ?? { summary: res.summary }, null, 2)}\n`);
    return 0;
  }
  const markdown = res.data === undefined ? "" : renderMarkdown(name, res.data);
  // A person at a terminal gets aligned, coloured tables; a pipe (an agent,
  // a file) gets the Markdown as before. JLCPCB_PLAIN=1 forces Markdown.
  const tty = process.stdout.isTTY === true && !process.env.JLCPCB_PLAIN;
  const color = tty && !process.env.NO_COLOR && process.env.TERM !== "dumb";
  const body = tty && markdown ? toTerminal(markdown, { color, width: process.stdout.columns }) : markdown;
  const summary = color ? `\u001b[1m${res.summary}\u001b[0m` : res.summary;
  const text = `${summary}\n${body ? `\n${body}\n` : ""}`;
  // On a terminal, paths under the home directory read better as ~/…
  const home = os.homedir();
  process.stdout.write(tty && home.length > 1 && process.platform !== "win32" ? text.split(home + path.sep).join("~/") : text);
  return 0;
}

async function toolCommand(cmd: string, argv: string[]): Promise<number> {
  switch (cmd) {
    case "analyze": {
      const { values, positionals } = parse(argv, { variant: { type: "string" } });
      if (positionals.length !== 1) fail("usage: analyze <path> [--variant NAME]");
      return runTool("analyze_kicad", { path: positionals[0], variant: values.variant }, values.json === true);
    }
    case "suggest": {
      const { values, positionals } = parse(argv, {
        qty: { type: "string", short: "n" },
        "stock-multiple": { type: "string" },
        candidates: { type: "string" },
        full: { type: "boolean" },
        variant: { type: "string" },
      });
      if (positionals.length !== 1) fail("usage: suggest <path> [--qty N] [--variant NAME]");
      return runTool(
        "suggest_bom_parts",
        {
          path: positionals[0],
          variant: values.variant,
          board_qty: int(values.qty, "qty"),
          stock_multiple: int(values["stock-multiple"], "stock-multiple"),
          max_candidates: int(values.candidates, "candidates"),
          detail: values.full ? "full" : undefined,
        },
        values.json === true,
      );
    }
    case "search": {
      const { values, positionals } = parse(argv, {
        package: { type: "string", short: "p" },
        tier: { type: "string" },
        "min-stock": { type: "string" },
        limit: { type: "string" },
      });
      if (positionals.length === 0) fail("usage: search <query> [--package P] [--tier basic|preferred|extended]");
      return runTool(
        "search_parts",
        {
          query: positionals.join(" "),
          package: values.package,
          tier: values.tier,
          min_stock: int(values["min-stock"], "min-stock"),
          limit: int(values.limit, "limit"),
        },
        values.json === true,
      );
    }
    case "passives": {
      const { values, positionals } = parse(argv, {
        package: { type: "string", short: "p" },
        limit: { type: "string" },
      });
      const kind = { r: "resistor", c: "capacitor", res: "resistor", cap: "capacitor" }[positionals[0]] ?? positionals[0];
      if (positionals.length !== 2 || (kind !== "resistor" && kind !== "capacitor")) {
        fail("usage: passives <resistor|capacitor> <value> [--package 0603]");
      }
      return runTool(
        "search_passives",
        { kind, value: positionals[1], package: values.package, limit: int(values.limit, "limit") },
        values.json === true,
      );
    }
    case "part": {
      const { values, positionals } = parse(argv, {});
      if (positionals.length !== 1) fail("usage: part <C-number>");
      return runTool("get_part", { lcsc: positionals[0] }, values.json === true);
    }
    case "alternatives": {
      const { values, positionals } = parse(argv, { limit: { type: "string" } });
      if (positionals.length !== 1) fail("usage: alternatives <C-number> [--limit N]");
      return runTool(
        "find_alternatives",
        { lcsc: positionals[0], limit: int(values.limit, "limit") },
        values.json === true,
      );
    }
    case "cost": {
      const { values, positionals } = parse(argv, { qty: { type: "string", short: "n" } });
      if (positionals.length === 0 || values.qty === undefined) {
        fail("usage: cost <C-number>[:qty_per_board] ... --qty <boards>");
      }
      const parts = positionals.map((p) => {
        const [lcsc, q] = p.split(":");
        return { lcsc, qty_per_board: q === undefined ? 1 : (int(q, "qty_per_board") as number) };
      });
      return runTool("estimate_assembly_cost", { parts, board_qty: int(values.qty, "qty") }, values.json === true);
    }
    case "import": {
      const { values, positionals } = parse(argv, {
        project: { type: "string" },
        include: { type: "string" },
        overwrite: { type: "boolean" },
        "manager-path": { type: "string" },
      });
      if (positionals.length === 0 || !values.project) fail("usage: import <C-number> ... --project <kicad project dir>");
      return runTool(
        "import_part_to_kicad",
        {
          lcsc: positionals,
          project_dir: values.project,
          include: typeof values.include === "string" ? values.include.split(",").map((s) => s.trim()) : undefined,
          overwrite: values.overwrite === true ? true : undefined,
          manager_path: values["manager-path"],
        },
        values.json === true,
      );
    }
    case "call": {
      const { values, positionals } = parse(argv, {});
      if (positionals.length < 1 || positionals.length > 2) fail(`usage: call <tool> ['{"json":"args"}']`);
      let args: unknown = {};
      if (positionals[1] !== undefined) {
        try {
          args = JSON.parse(positionals[1]);
        } catch (e) {
          fail(`arguments are not valid JSON: ${(e as Error).message}`);
        }
      }
      if (typeof args !== "object" || args === null || Array.isArray(args)) fail("arguments must be a JSON object");
      return runTool(positionals[0], args as Record<string, unknown>, values.json === true);
    }
    case "tools": {
      const { values } = parse(argv, {});
      const tools = await withClient(async (c) => (await c.listTools()).tools);
      if (values.json) {
        process.stdout.write(`${JSON.stringify(tools, null, 2)}\n`);
      } else {
        for (const t of tools) process.stdout.write(`${t.name}\n    ${(t.description ?? "").split(". ")[0]}.\n`);
      }
      return 0;
    }
    case "guide": {
      const { values } = parse(argv, { heuristics: { type: "boolean" } });
      const text = values.heuristics ? heuristicsGuide() : selectionGuide();
      if (text === null) fail("the heuristics reference is not included in this install");
      process.stdout.write(`${text.trimEnd()}\n`);
      return 0;
    }
    default:
      fail(`unknown command "${cmd}" (see \`${BIN} --help\`)`);
  }
}

// ---------------------------------------------------------------------------
// setup
// ---------------------------------------------------------------------------

function realEnv(): SetupEnv {
  return { home: os.homedir(), cwd: process.cwd(), platform: process.platform, env: process.env };
}

function selfPath(): string {
  return fileURLToPath(import.meta.url);
}

/** The package root when this code is the self-contained bundle (dist-plugin/index.mjs). */
function bundleRoot(): string | null {
  const self = selfPath();
  return path.basename(path.dirname(self)) === "dist-plugin" ? path.dirname(path.dirname(self)) : null;
}

/** The script clients should run: the entry point next to this module. */
function entryScript(): string {
  const self = selfPath();
  if (bundleRoot()) return self;
  // Built layout: dist/cli/main.js → dist/index.js. Under tsx (src/) there is no runnable entry.
  const built = path.join(path.dirname(path.dirname(self)), "index.js");
  return existsSync(built) ? built : self;
}

function onPath(cmd: string): boolean {
  const probe = process.platform === "win32" ? "where" : "which";
  return spawnSync(probe, [cmd], { stdio: "ignore" }).status === 0;
}

const MARK: Record<Action["status"], string> = {
  written: "✓ written",
  unchanged: "= up to date",
  removed: "✓ removed",
  absent: "- not present",
  "would-write": "~ would write",
  "would-remove": "~ would remove",
  manual: "! manual step",
  failed: "✗ failed",
};

/** A path under the home directory shown as ~/…, so the output stays short. */
function tilde(p: string): string {
  const home = os.homedir();
  if (process.platform === "win32" || !home || home === "/") return p;
  return p === home ? "~" : p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p;
}

/** ANSI styling, applied only when writing to a colour terminal. */
function ink(code: string, text: string): string {
  const on = process.stdout.isTTY === true && !process.env.NO_COLOR && !process.env.JLCPCB_PLAIN && process.env.TERM !== "dumb";
  return on ? `\u001b[${code}m${text}\u001b[0m` : text;
}

const MARK_INK: Record<Action["status"], string> = {
  written: "32",
  unchanged: "2",
  removed: "32",
  absent: "2",
  "would-write": "33",
  "would-remove": "33",
  manual: "36",
  failed: "31",
};

function printActions(actions: Action[], clients: ClientDef[]): void {
  for (const c of clients) {
    const mine = actions.filter((a) => a.client === c.id);
    process.stdout.write(`\n${ink("1", c.label)}\n`);
    if (mine.length === 0) process.stdout.write("  (nothing to do for this scope)\n");
    for (const a of mine) {
      const what = a.kind === "mcp" ? "MCP server" : "skill     ";
      const where = a.path ? ` ${tilde(a.path)}` : "";
      const firstLine = a.detail?.split("\n")[0];
      process.stdout.write(`  ${ink(MARK_INK[a.status], MARK[a.status])}  ${what}${where}${firstLine && a.path ? ` — ${firstLine}` : ""}\n`);
      const rest = a.path ? a.detail?.split("\n").slice(1) : a.detail?.split("\n");
      for (const line of rest ?? []) process.stdout.write(`      ${line}\n`);
    }
  }
}

async function setupCommand(argv: string[]): Promise<number> {
  const { values, positionals } = parse(argv, {
    client: { type: "string", multiple: true },
    scope: { type: "string" },
    runner: { type: "string" },
    spec: { type: "string" },
    "api-url": { type: "string" },
    env: { type: "string", multiple: true },
    "no-skill": { type: "boolean" },
    "no-mcp": { type: "boolean" },
    "dry-run": { type: "boolean" },
    remove: { type: "boolean" },
    list: { type: "boolean" },
  });
  const e = realEnv();
  const scope = (values.scope ?? "user") as Scope;
  if (scope !== "user" && scope !== "project") fail(`--scope must be "user" or "project"`);
  const runner = (values.runner ?? "auto") as Runner;
  if (!["auto", "node", "npx"].includes(runner)) fail(`--runner must be auto, node or npx`);

  if (values.list) {
    const detected = new Set(detectClients(e).map((c) => c.id));
    process.stdout.write("Supported tools (id — name):\n");
    for (const c of CLIENTS) {
      const mcpFile = c.mcp(scope, e)?.file;
      const skillDir = c.skills(scope, e);
      const mcp = mcpFile ? tilde(mcpFile) : "(manual / other scope)";
      const skills = skillDir ? tilde(skillDir) : "(none — uses the MCP prompt/resource)";
      process.stdout.write(
        `\n  ${c.id} — ${c.label}${detected.has(c.id) ? "  [detected]" : ""}\n    MCP:   ${mcp}\n    skill: ${skills}\n`,
      );
    }
    return 0;
  }

  const requested = [...positionals, ...((values.client as string[] | undefined) ?? [])]
    .flatMap((s) => s.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  let clients: ClientDef[];
  if (requested.includes("all")) {
    clients = CLIENTS;
  } else if (requested.length > 0) {
    clients = requested.map((id) => findClient(id) ?? fail(`unknown tool "${id}" — run \`${BIN} setup --list\``));
  } else {
    clients = detectClients(e);
    if (clients.length === 0) {
      process.stdout.write(
        `No supported AI tool was detected in ${e.home}.\nName the ones you use, e.g. \`${BIN} setup cursor codex\`, or see \`${BIN} setup --list\`.\n`,
      );
      return 1;
    }
    process.stdout.write(`Detected: ${clients.map((c) => c.label).join(", ")}\n`);
  }

  const extraEnv: Record<string, string> = {};
  if (typeof values["api-url"] === "string") extraEnv.JLCPCB_API_URL = values["api-url"];
  for (const pair of (values.env as string[] | undefined) ?? []) {
    const eq = pair.indexOf("=");
    if (eq <= 0) fail(`--env expects KEY=VALUE, got "${pair}"`);
    extraEnv[pair.slice(0, eq)] = pair.slice(eq + 1);
  }

  const dryRun = values["dry-run"] === true;
  const remove = values.remove === true;
  const plan = planLaunch({
    runner,
    scope,
    spec: (values.spec as string | undefined) ?? DEFAULT_SPEC,
    self: entryScript(),
    node: process.execPath,
    bundleRoot: bundleRoot(),
    tmp: os.tmpdir(),
    extraEnv,
    e,
  });
  if (plan.install && !dryRun && !remove) installCopy(plan.install.from, plan.install.to);

  // After a copy, install the skill from the stable copy rather than the npx cache.
  const skillSource =
    plan.install && !dryRun && !remove ? path.join(plan.install.to, "skills", "jlcpcb-parts") : skillSourceDir();

  const actions = runSetup(
    {
      clients,
      scope,
      launch: plan.launch,
      skillSource,
      mcp: values["no-mcp"] !== true,
      skill: values["no-skill"] !== true,
      dryRun,
      remove,
    },
    e,
  );

  // Claude Code keeps user-scope servers in a file it rewrites itself: go through its CLI.
  if (scope === "user" && values["no-mcp"] !== true && clients.some((c) => c.id === "claude") && onPath("claude")) {
    const idx = actions.findIndex((a) => a.client === "claude" && a.kind === "mcp");
    const entry: Action = { client: "claude", kind: "mcp", status: "written", detail: "via `claude mcp`" };
    if (dryRun) {
      entry.status = remove ? "would-remove" : "would-write";
    } else {
      const rm = spawnSync("claude", ["mcp", "remove", "--scope", "user", SERVER_NAME], { stdio: "ignore" });
      if (remove) {
        entry.status = rm.status === 0 ? "removed" : "absent";
      } else {
        const envArgs = Object.entries(extraEnv).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
        const add = spawnSync(
          "claude",
          ["mcp", "add", "--scope", "user", SERVER_NAME, ...envArgs, "--", plan.launch.command, ...plan.launch.args],
          { encoding: "utf8" },
        );
        if (add.status !== 0) {
          entry.status = "failed";
          entry.detail = (add.stderr || add.stdout || "claude mcp add failed").trim().split("\n")[0];
        }
      }
    }
    if (idx >= 0) actions[idx] = entry;
    else actions.push(entry);
  }

  if (!remove) process.stdout.write(`${dryRun ? "[dry run] " : ""}${plan.note.split(" ").map(tilde).join(" ")}\n`);
  printActions(actions, clients);

  const failed = actions.some((a) => a.status === "failed");
  if (!dryRun && !remove && !failed) {
    process.stdout.write(
      `\nDone. Restart the tool (or reload its MCP servers), then ask: "Pick JLCPCB parts for this board, 20 boards."\n` +
        `Check any time with \`${BIN} doctor\`.\n`,
    );
  }
  return failed ? 1 : 0;
}

// ---------------------------------------------------------------------------
// doctor
// ---------------------------------------------------------------------------

async function doctorCommand(argv: string[]): Promise<number> {
  const { values } = parse(argv, {});
  const e = realEnv();
  const checks: Array<{ name: string; ok: boolean | null; detail: string }> = [];
  const add = (name: string, ok: boolean | null, detail: string) => checks.push({ name, ok, detail });

  const major = Number(process.versions.node.split(".")[0]);
  add("Node.js", major >= 18, `${process.versions.node}${major >= 18 ? "" : " — Node 18 or newer is required"}`);
  add("version", true, `${VERSION} (${entryScript()})`);
  add("data source", true, dataSourceLabel());

  try {
    const res = await callTool("get_part", { lcsc: "C25804" });
    add("parts lookup", !res.isError, res.isError ? res.summary : res.summary.split(":")[0]);
  } catch (err) {
    add("parts lookup", false, (err as Error).message);
  }

  const skill = skillSourceDir();
  add("skill files", skill !== null, skill ?? "missing — the selection guide falls back to a condensed version");

  // Optional: only import_part_to_kicad needs Python and the kicad-lcsc-manager engine.
  const engine = checkEngine();
  if (engine.ok) {
    add("python (optional)", true, engine.python);
    add(
      "kicad-lcsc-manager (optional)",
      engine.engine.note ? null : true,
      `${engine.engine.version} at ${engine.engine.path}${engine.engine.note ? ` — ${engine.engine.note}` : ""}`,
    );
  } else {
    const py = findPython();
    add("python (optional)", py ? true : null, py ? `${py.command} ${py.version}` : "not found — only import_part_to_kicad needs it");
    add("kicad-lcsc-manager (optional)", null, `${engine.error} — only import_part_to_kicad needs it`);
  }

  const clients: Array<{ id: string; label: string; mcp: string; skill: string }> = [];
  for (const c of detectClients(e)) {
    const dry = runSetup(
      {
        clients: [c],
        scope: "user",
        launch: { command: process.execPath, args: [entryScript()] },
        skillSource: skill,
        mcp: true,
        skill: true,
        dryRun: true,
        remove: true,
      },
      e,
    );
    const state = (kind: Action["kind"]): string => {
      const a = dry.find((x) => x.kind === kind);
      if (!a) return kind === "mcp" && c.id === "claude" ? "run `claude mcp list` to check" : "n/a";
      return a.status === "would-remove" ? "installed" : a.status === "absent" ? "not installed" : a.status;
    };
    clients.push({ id: c.id, label: c.label, mcp: state("mcp"), skill: state("skill") });
  }

  if (values.json) {
    process.stdout.write(`${JSON.stringify({ checks, clients }, null, 2)}\n`);
  } else {
    for (const c of checks) {
      const mark = c.ok === null ? ink("2", "-") : c.ok ? ink("32", "✓") : ink("31", "✗");
      process.stdout.write(`${mark} ${ink("1", c.name)}: ${c.detail.split(" ").map((w) => w.replace(/^(\(?)(\/.*)$/, (_m, pre: string, p: string) => pre + tilde(p))).join(" ")}\n`);
    }
    process.stdout.write(`\n${ink("1", "Detected tools (user scope):")}\n`);
    if (clients.length === 0) process.stdout.write("  none\n");
    const state = (v: string): string => ink(v === "installed" ? "32" : v === "not installed" ? "33" : "2", v);
    for (const c of clients) process.stdout.write(`  ${c.label}: MCP ${state(c.mcp)}, skill ${state(c.skill)}\n`);
    process.stdout.write(`\nConfigure with \`${BIN} setup\`. Docs: https://github.com/${REPO}\n`);
  }
  return checks.some((c) => c.ok === false) ? 1 : 0;
}

// ---------------------------------------------------------------------------

/** Run a CLI command; resolves to the process exit code. */
export async function runCli(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd === "--help" || cmd === "-h" || cmd === "help") {
    process.stdout.write(HELP);
    return 0;
  }
  if (cmd === "--version" || cmd === "-v" || cmd === "version") {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (rest.includes("--help") || rest.includes("-h")) {
    process.stdout.write(HELP);
    return 0;
  }
  if (cmd === "setup" || cmd === "install") return setupCommand(rest);
  if (cmd === "doctor") return doctorCommand(rest);
  return toolCommand(cmd, rest);
}
