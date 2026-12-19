/**
 * `setup`: register the MCP server and install the part-selection skill for a
 * set of AI coding tools. Each tool keeps its MCP config in a different file
 * and shape, and reads skills from a different folder; this module is the one
 * place that knows them. Everything takes an explicit environment (home, cwd,
 * platform) so it can be tested against a temp directory.
 */
import {
  cpSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { REPO, SERVER_NAME } from "../version.js";

export type Scope = "user" | "project";

export interface SetupEnv {
  home: string;
  cwd: string;
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
}

/** How a client should start the server. */
export interface Launch {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

type McpFormat = "mcpServers" | "copilot" | "vscode" | "opencode" | "codex-toml";

interface McpTarget {
  file: string;
  format: McpFormat;
}

export interface ClientDef {
  id: string;
  label: string;
  /** Where the MCP server is registered, or null when this scope has no file to write. */
  mcp(scope: Scope, e: SetupEnv): McpTarget | null;
  /** The directory that holds skill folders, or null when the tool has none for this scope. */
  skills(scope: Scope, e: SetupEnv): string | null;
  /** A directory whose existence means the tool is installed (user scope auto-detection). */
  detect(e: SetupEnv): string | null;
  /** Shown when there is nothing to write automatically for this scope. */
  manual?(scope: Scope, launch: Launch, e: SetupEnv): string | null;
}

export type Status =
  | "written"
  | "unchanged"
  | "removed"
  | "absent"
  | "would-write"
  | "would-remove"
  | "manual"
  | "failed";

export interface Action {
  client: string;
  kind: "mcp" | "skill";
  status: Status;
  path?: string;
  detail?: string;
}

const j = path.join;

function appData(e: SetupEnv): string {
  return e.env.APPDATA ?? j(e.home, "AppData", "Roaming");
}

function xdgConfig(e: SetupEnv): string {
  return e.env.XDG_CONFIG_HOME ?? j(e.home, ".config");
}

function claudeDesktopDir(e: SetupEnv): string {
  if (e.platform === "darwin") return j(e.home, "Library", "Application Support", "Claude");
  if (e.platform === "win32") return j(appData(e), "Claude");
  return j(xdgConfig(e), "Claude");
}

function devinDir(e: SetupEnv): string {
  return e.platform === "win32" ? j(appData(e), "devin") : j(xdgConfig(e), "devin");
}

function copilotHome(e: SetupEnv): string {
  return e.env.COPILOT_HOME ?? j(e.home, ".copilot");
}

function codexHome(e: SetupEnv): string {
  return e.env.CODEX_HOME ?? j(e.home, ".codex");
}

/**
 * Project scope: Codex, Cursor, Gemini CLI, Antigravity, OpenCode, Devin and
 * Zed all read the cross-tool `.agents/skills` folder, so a repo carries one copy, not five.
 */
function agentsSkills(e: SetupEnv): string {
  return j(e.cwd, ".agents", "skills");
}

function jsonSnippet(launch: Launch): string {
  return JSON.stringify({ mcpServers: { [SERVER_NAME]: plainEntry(launch) } }, null, 2);
}

export const CLIENTS: ClientDef[] = [
  {
    id: "claude",
    label: "Claude Code",
    // User scope lives in ~/.claude.json, which Claude Code rewrites while it
    // runs — register through its own CLI instead of editing that file.
    mcp: (scope, e) => (scope === "project" ? { file: j(e.cwd, ".mcp.json"), format: "mcpServers" } : null),
    skills: (scope, e) => j(scope === "user" ? e.home : e.cwd, ".claude", "skills"),
    detect: (e) => j(e.home, ".claude"),
    manual: (scope, launch) =>
      scope === "user"
        ? `Run: claude mcp add --scope user ${SERVER_NAME} -- ${[launch.command, ...launch.args].join(" ")}\n` +
          `(or install the plugin: /plugin marketplace add ${REPO} then /plugin install jlcpcb-parts@jlcpcb-tools)`
        : null,
  },
  {
    id: "codex",
    label: "OpenAI Codex",
    mcp: (scope, e) => ({
      file: scope === "user" ? j(codexHome(e), "config.toml") : j(e.cwd, ".codex", "config.toml"),
      format: "codex-toml",
    }),
    skills: (scope, e) => j(scope === "user" ? e.home : e.cwd, ".agents", "skills"),
    detect: (e) => codexHome(e),
  },
  {
    id: "cursor",
    label: "Cursor",
    mcp: (scope, e) => ({ file: j(scope === "user" ? e.home : e.cwd, ".cursor", "mcp.json"), format: "mcpServers" }),
    skills: (scope, e) => (scope === "user" ? j(e.home, ".cursor", "skills") : agentsSkills(e)),
    detect: (e) => j(e.home, ".cursor"),
  },
  {
    id: "copilot",
    label: "GitHub Copilot (CLI and VS Code agent)",
    mcp: (scope, e) =>
      scope === "user"
        ? { file: j(copilotHome(e), "mcp-config.json"), format: "copilot" }
        : { file: j(e.cwd, ".mcp.json"), format: "mcpServers" },
    skills: (scope, e) => (scope === "user" ? j(copilotHome(e), "skills") : j(e.cwd, ".github", "skills")),
    detect: (e) => copilotHome(e),
  },
  {
    id: "vscode",
    // The Local harness that reads .vscode/mcp.json is deprecated (removal
    // announced for February 2027); the Copilot harness reads .mcp.json and
    // ~/.copilot/mcp-config.json, which the `copilot` client writes.
    label: "VS Code legacy workspace file (.vscode/mcp.json)",
    mcp: (scope, e) => (scope === "project" ? { file: j(e.cwd, ".vscode", "mcp.json"), format: "vscode" } : null),
    skills: (scope, e) => (scope === "project" ? j(e.cwd, ".github", "skills") : null),
    detect: () => null,
    manual: (scope, launch) =>
      scope === "user"
        ? "VS Code keeps user-level servers in its profile; use the `copilot` client for the shared " +
          "~/.copilot/mcp-config.json, or run:\n" +
          `code --add-mcp '${JSON.stringify({ name: SERVER_NAME, type: "stdio", ...plainEntry(launch) })}'`
        : null,
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    mcp: (scope, e) => ({
      file: j(scope === "user" ? e.home : e.cwd, ".gemini", "settings.json"),
      format: "mcpServers",
    }),
    skills: (scope, e) => (scope === "user" ? j(e.home, ".gemini", "skills") : agentsSkills(e)),
    detect: (e) => j(e.home, ".gemini"),
  },
  {
    id: "antigravity",
    label: "Google Antigravity (agy CLI, app, IDE)",
    // Antigravity keeps servers in its own mcp_config.json, not in the
    // settings.json Gemini CLI used; a workspace shares them from .agents/.
    mcp: (scope, e) => ({
      file:
        scope === "user" ? j(e.home, ".gemini", "config", "mcp_config.json") : j(e.cwd, ".agents", "mcp_config.json"),
      format: "mcpServers",
    }),
    skills: (scope, e) => (scope === "user" ? j(e.home, ".gemini", "config", "skills") : agentsSkills(e)),
    detect: (e) => j(e.home, ".gemini", "config"),
  },
  {
    id: "opencode",
    label: "OpenCode",
    mcp: (scope, e) => ({
      file: scope === "user" ? j(xdgConfig(e), "opencode", "opencode.json") : j(e.cwd, "opencode.json"),
      format: "opencode",
    }),
    skills: (scope, e) => (scope === "user" ? j(xdgConfig(e), "opencode", "skills") : agentsSkills(e)),
    detect: (e) => j(xdgConfig(e), "opencode"),
  },
  {
    id: "windsurf",
    label: "Windsurf (now Devin Desktop; legacy config file)",
    mcp: (scope, e) =>
      scope === "user" ? { file: j(e.home, ".codeium", "windsurf", "mcp_config.json"), format: "mcpServers" } : null,
    skills: (scope, e) => (scope === "project" ? j(e.cwd, ".windsurf", "skills") : null),
    detect: (e) => j(e.home, ".codeium", "windsurf"),
    manual: (scope) => (scope === "project" ? "Windsurf reads MCP servers from the user-level file only; rerun with --scope user." : null),
  },
  {
    id: "devin",
    label: "Devin (desktop / CLI)",
    mcp: (scope, e) => ({
      file: scope === "user" ? j(devinDir(e), "mcp_config.json") : j(e.cwd, ".devin", "mcp_config.json"),
      format: "mcpServers",
    }),
    skills: (scope, e) => (scope === "user" ? j(devinDir(e), "skills") : agentsSkills(e)),
    detect: (e) => devinDir(e),
  },
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    mcp: (scope, e) =>
      scope === "user" ? { file: j(claudeDesktopDir(e), "claude_desktop_config.json"), format: "mcpServers" } : null,
    skills: () => null,
    detect: (e) => claudeDesktopDir(e),
    manual: (scope) => (scope === "project" ? "Claude Desktop has no project-level config; rerun with --scope user." : null),
  },
  {
    id: "cline",
    label: "Cline (CLI; the VS Code extension reads the same skills)",
    // The Cline CLI keeps a plain settings file; the VS Code extension has no
    // documented file, so it gets the snippet to paste.
    mcp: (scope, e) =>
      scope === "user"
        ? {
            file: e.env.CLINE_MCP_SETTINGS_PATH ?? j(e.home, ".cline", "data", "settings", "cline_mcp_settings.json"),
            format: "mcpServers",
          }
        : null,
    skills: (scope, e) => j(scope === "user" ? e.home : e.cwd, ".cline", "skills"),
    detect: (e) => j(e.home, ".cline"),
    manual: (scope, launch) =>
      scope === "project"
        ? "Cline has no project-level MCP file; rerun with --scope user. In the VS Code extension: " +
          'MCP Servers → "Configure MCP Servers" and merge:\n' +
          jsonSnippet(launch)
        : null,
  },
  {
    id: "zed",
    label: "Zed",
    mcp: () => null,
    // The Zed Agent loads skills from the cross-tool .agents/skills folders only.
    skills: (scope, e) => j(scope === "user" ? e.home : e.cwd, ".agents", "skills"),
    detect: () => null,
    manual: (_scope, launch) =>
      "Add this to Zed's settings.json (it allows comments, so it is not edited automatically):\n" +
      JSON.stringify({ context_servers: { [SERVER_NAME]: plainEntry(launch) } }, null, 2),
  },
];

export function findClient(id: string): ClientDef | undefined {
  const key = id.toLowerCase();
  const alias: Record<string, string> = {
    "claude-code": "claude",
    "copilot-cli": "copilot",
    "github-copilot": "copilot",
    code: "vscode",
    agy: "antigravity",
    "gemini-cli": "gemini",
    "devin-desktop": "devin",
    desktop: "claude-desktop",
  };
  return CLIENTS.find((c) => c.id === (alias[key] ?? key));
}

/** Clients whose user-level config directory exists on this machine. */
export function detectClients(e: SetupEnv): ClientDef[] {
  return CLIENTS.filter((c) => {
    const dir = c.detect(e);
    return dir !== null && existsSync(dir);
  });
}

// ---------------------------------------------------------------------------
// MCP entry shapes
// ---------------------------------------------------------------------------

function plainEntry(launch: Launch): Record<string, unknown> {
  return {
    command: launch.command,
    args: launch.args,
    ...(launch.env && Object.keys(launch.env).length > 0 ? { env: launch.env } : {}),
  };
}

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Returns the container that holds server entries, creating it when asked. */
function serverMap(doc: Json, format: Exclude<McpFormat, "codex-toml">, create: boolean): Json | null {
  const get = (parent: Json, key: string): Json | null => {
    if (isObj(parent[key])) return parent[key] as Json;
    if (!create) return null;
    parent[key] = {};
    return parent[key] as Json;
  };
  if (format === "vscode") return get(doc, "servers");
  if (format === "opencode") {
    const mcp = get(doc, "mcp");
    if (!mcp) return null;
    // OpenCode v2 nests servers under mcp.servers; older configs put them
    // directly under mcp. Follow whatever the file already uses.
    const legacy = Object.entries(mcp).some(([k, v]) => k !== "servers" && isObj(v) && "type" in v);
    return legacy && !isObj(mcp.servers) ? mcp : get(mcp, "servers");
  }
  return get(doc, "mcpServers");
}

function entryFor(format: Exclude<McpFormat, "codex-toml">, launch: Launch, legacyOpencode: boolean): Json {
  if (format === "vscode") return { type: "stdio", ...plainEntry(launch) };
  if (format === "copilot") return { type: "stdio", ...plainEntry(launch), tools: ["*"] };
  if (format === "opencode") {
    return {
      type: "local",
      command: [launch.command, ...launch.args],
      ...(launch.env && Object.keys(launch.env).length > 0 ? { environment: launch.env } : {}),
      ...(legacyOpencode ? { enabled: true } : {}),
    };
  }
  return plainEntry(launch);
}

function readJson(file: string): { doc: Json; existed: boolean } | { error: string } {
  if (!existsSync(file)) return { doc: {}, existed: false };
  const text = readFileSync(file, "utf8");
  if (text.trim() === "") return { doc: {}, existed: true };
  try {
    const doc: unknown = JSON.parse(text);
    if (!isObj(doc)) return { error: "top level is not a JSON object" };
    return { doc, existed: true };
  } catch {
    return { error: "not plain JSON (comments or trailing commas?) — left untouched" };
  }
}

interface WriteOpts {
  dryRun: boolean;
  remove: boolean;
  /** Keep a one-time `.bak` of a file before first modifying it (user scope; a repo has git). */
  backup: boolean;
}

function writeFileWithBackup(file: string, content: string, existed: boolean, o: WriteOpts): void {
  mkdirSync(path.dirname(file), { recursive: true });
  if (o.backup && existed && !existsSync(`${file}.bak`)) copyFileSync(file, `${file}.bak`);
  writeFileSync(file, content);
}

/** Remove now-empty containers so a file we created does not linger as `{"mcpServers": {}}`. */
function pruneEmpty(doc: Json): void {
  for (const key of ["mcpServers", "servers", "mcp"]) {
    const v = doc[key];
    if (!isObj(v)) continue;
    if (key === "mcp" && isObj(v.servers) && Object.keys(v.servers).length === 0) delete v.servers;
    if (Object.keys(v).length === 0) delete doc[key];
  }
}

function applyJson(target: McpTarget, launch: Launch, o: WriteOpts): Omit<Action, "client" | "kind"> {
  const format = target.format as Exclude<McpFormat, "codex-toml">;
  const read = readJson(target.file);
  if ("error" in read) {
    return {
      status: "manual",
      path: target.file,
      detail: `${read.error}. Add this entry by hand:\n${JSON.stringify({ [SERVER_NAME]: entryFor(format, launch, false) }, null, 2)}`,
    };
  }
  const { doc, existed } = read;

  if (o.remove) {
    const map = serverMap(doc, format, false);
    if (!map || !(SERVER_NAME in map)) return { status: "absent", path: target.file };
    if (o.dryRun) return { status: "would-remove", path: target.file };
    delete map[SERVER_NAME];
    pruneEmpty(doc);
    if (Object.keys(doc).length === 0) rmSync(target.file, { force: true });
    else writeFileWithBackup(target.file, `${JSON.stringify(doc, null, 2)}\n`, existed, o);
    return { status: "removed", path: target.file };
  }

  const map = serverMap(doc, format, true) as Json;
  const legacyOpencode = format === "opencode" && isObj(doc.mcp) && map === doc.mcp;
  const entry = entryFor(format, launch, legacyOpencode);
  if (JSON.stringify(map[SERVER_NAME]) === JSON.stringify(entry)) {
    return { status: "unchanged", path: target.file };
  }
  if (o.dryRun) return { status: "would-write", path: target.file };
  map[SERVER_NAME] = entry;
  writeFileWithBackup(target.file, `${JSON.stringify(doc, null, 2)}\n`, existed, o);
  return { status: "written", path: target.file };
}

// --- Codex config.toml -----------------------------------------------------

const tomlStr = (s: string): string => JSON.stringify(s);

export function codexTomlBlock(launch: Launch): string {
  const lines = [
    `[mcp_servers.${SERVER_NAME}]`,
    `command = ${tomlStr(launch.command)}`,
    `args = [${launch.args.map(tomlStr).join(", ")}]`,
  ];
  if (launch.env && Object.keys(launch.env).length > 0) {
    lines.push("", `[mcp_servers.${SERVER_NAME}.env]`);
    for (const [k, v] of Object.entries(launch.env)) lines.push(`${k} = ${tomlStr(v)}`);
  }
  return lines.join("\n");
}

/** Drop our table (and its sub-tables) from a config.toml, leaving the rest byte-for-byte. */
export function stripCodexBlock(text: string): { text: string; found: boolean } {
  const name = SERVER_NAME.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ours = new RegExp(`^\\s*\\[mcp_servers\\.(?:"${name}"|'${name}'|${name})(?:\\.[^\\]]+)?\\]\\s*(?:#.*)?$`);
  const anyHeader = /^\s*\[/;
  const out: string[] = [];
  let skipping = false;
  let found = false;
  for (const line of text.split("\n")) {
    if (ours.test(line)) {
      skipping = true;
      found = true;
      continue;
    }
    if (skipping && anyHeader.test(line)) skipping = false;
    if (!skipping) out.push(line);
  }
  return { text: out.join("\n"), found };
}

function applyCodexToml(target: McpTarget, launch: Launch, o: WriteOpts): Omit<Action, "client" | "kind"> {
  const existed = existsSync(target.file);
  const before = existed ? readFileSync(target.file, "utf8") : "";
  const stripped = stripCodexBlock(before);

  if (o.remove) {
    if (!stripped.found) return { status: "absent", path: target.file };
    if (o.dryRun) return { status: "would-remove", path: target.file };
    const rest = stripped.text.trimEnd();
    if (rest === "") rmSync(target.file, { force: true });
    else writeFileWithBackup(target.file, `${rest}\n`, existed, o);
    return { status: "removed", path: target.file };
  }

  const base = stripped.text.trimEnd();
  const after = `${base === "" ? "" : `${base}\n\n`}${codexTomlBlock(launch)}\n`;
  if (after === before) return { status: "unchanged", path: target.file };
  if (o.dryRun) return { status: "would-write", path: target.file };
  writeFileWithBackup(target.file, after, existed, o);
  return { status: "written", path: target.file };
}

// ---------------------------------------------------------------------------
// Skill install
// ---------------------------------------------------------------------------

const SKILL_NAME = "jlcpcb-parts";

function isOurSkill(dir: string): boolean {
  try {
    return /^name:\s*jlcpcb-parts\s*$/m.test(readFileSync(j(dir, "SKILL.md"), "utf8"));
  } catch {
    return false;
  }
}

function sameSkill(a: string, b: string): boolean {
  try {
    return ["SKILL.md", j("references", "heuristics.md")].every(
      (rel) => readFileSync(j(a, rel), "utf8") === readFileSync(j(b, rel), "utf8"),
    );
  } catch {
    return false;
  }
}

function applySkill(skillsDir: string, source: string | null, o: WriteOpts): Omit<Action, "client" | "kind"> {
  const dest = j(skillsDir, SKILL_NAME);
  let link = false;
  let present = false;
  try {
    link = lstatSync(dest).isSymbolicLink();
    present = true;
  } catch {
    // not there
  }

  if (o.remove) {
    if (!present) return { status: "absent", path: dest };
    if (!link && !isOurSkill(dest)) {
      return { status: "manual", path: dest, detail: "not the jlcpcb-parts skill — left untouched" };
    }
    if (o.dryRun) return { status: "would-remove", path: dest };
    if (link) unlinkSync(dest);
    else rmSync(dest, { recursive: true, force: true });
    return { status: "removed", path: dest };
  }

  if (link) return { status: "unchanged", path: dest, detail: "symlink kept (it tracks its target)" };
  if (!source) {
    return { status: "failed", path: dest, detail: "skill files are missing from this install" };
  }
  if (path.resolve(source) === path.resolve(dest)) return { status: "unchanged", path: dest };
  if (present && !isOurSkill(dest)) {
    return { status: "manual", path: dest, detail: "a different skill already lives here — left untouched" };
  }
  if (present && sameSkill(source, dest)) return { status: "unchanged", path: dest };
  if (o.dryRun) return { status: "would-write", path: dest };
  mkdirSync(skillsDir, { recursive: true });
  rmSync(dest, { recursive: true, force: true });
  cpSync(source, dest, { recursive: true });
  return { status: "written", path: dest };
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

export interface SetupOptions {
  clients: ClientDef[];
  scope: Scope;
  launch: Launch;
  /** Directory holding SKILL.md, or null when unavailable. */
  skillSource: string | null;
  mcp: boolean;
  skill: boolean;
  dryRun: boolean;
  remove: boolean;
}

export function runSetup(o: SetupOptions, e: SetupEnv): Action[] {
  const actions: Action[] = [];
  const done = new Map<string, Action>();
  const w: WriteOpts = { dryRun: o.dryRun, remove: o.remove, backup: o.scope === "user" };

  /** Several clients can share one file (.mcp.json, .agents/skills): touch it once. */
  const once = (key: string, client: string, kind: Action["kind"], run: () => Omit<Action, "client" | "kind">) => {
    const prior = done.get(key);
    if (prior) {
      actions.push({ ...prior, client, status: prior.status === "failed" ? "failed" : "unchanged", detail: `shared with ${prior.client}` });
      return;
    }
    let result: Omit<Action, "client" | "kind">;
    try {
      result = run();
    } catch (err) {
      result = { status: "failed", path: key, detail: (err as Error).message };
    }
    const action: Action = { client, kind, ...result };
    done.set(key, action);
    actions.push(action);
  };

  for (const c of o.clients) {
    if (o.mcp) {
      const target = c.mcp(o.scope, e);
      if (target) {
        once(target.file, c.id, "mcp", () =>
          target.format === "codex-toml" ? applyCodexToml(target, o.launch, w) : applyJson(target, o.launch, w),
        );
      } else {
        const hint = c.manual?.(o.scope, o.launch, e);
        if (hint && !o.remove) actions.push({ client: c.id, kind: "mcp", status: "manual", detail: hint });
      }
    }
    if (o.skill) {
      const dir = c.skills(o.scope, e);
      if (dir) once(j(dir, SKILL_NAME), c.id, "skill", () => applySkill(dir, o.skillSource, w));
    }
  }
  return actions;
}

// ---------------------------------------------------------------------------
// Choosing how clients launch the server
// ---------------------------------------------------------------------------

export type Runner = "auto" | "node" | "npx";

export const DEFAULT_SPEC = `github:${REPO}`;

export function dataDir(e: SetupEnv): string {
  if (e.env.JLCPCB_PARTS_HOME) return e.env.JLCPCB_PARTS_HOME;
  if (e.platform === "win32") return j(e.env.LOCALAPPDATA ?? j(e.home, "AppData", "Local"), "jlcpcb-parts-mcp");
  return j(e.env.XDG_DATA_HOME ?? j(e.home, ".local", "share"), "jlcpcb-parts-mcp");
}

/** True for locations that can vanish: the npx cache or a temp directory. */
export function isEphemeral(file: string, tmp: string): boolean {
  const norm = file.split(path.sep).join("/");
  return norm.includes("/_npx/") || norm.startsWith(`${tmp.split(path.sep).join("/")}/`);
}

export interface LaunchPlan {
  launch: Launch;
  /** Files to copy to a stable location before registering, when running from an ephemeral one. */
  install?: { from: string; to: string };
  note: string;
}

export function planLaunch(args: {
  runner: Runner;
  scope: Scope;
  spec: string;
  /** Absolute path of the running entry script. */
  self: string;
  /**
   * Absolute path of the node binary. Registered instead of a bare "node"
   * because GUI tools (Cursor, Claude Desktop) rarely inherit the shell PATH
   * that nvm/mise/fnm set up.
   */
  node: string;
  /** Package root when running from the self-contained bundle (dist-plugin), else null. */
  bundleRoot: string | null;
  tmp: string;
  extraEnv: Record<string, string>;
  e: SetupEnv;
}): LaunchPlan {
  const env = Object.keys(args.extraEnv).length > 0 ? { env: args.extraEnv } : {};
  const npx: LaunchPlan = {
    launch: { command: "npx", args: ["-y", args.spec], ...env },
    note: `clients will start it with: npx -y ${args.spec}`,
  };
  // A project file is shared with teammates: never put a machine-local path in it.
  const runner: Runner = args.runner === "auto" ? (args.scope === "project" ? "npx" : "node") : args.runner;
  if (runner === "npx") return npx;

  if (!isEphemeral(args.self, args.tmp)) {
    return {
      launch: { command: args.node, args: [args.self], ...env },
      note: `clients will start it with: ${args.node} ${args.self}`,
    };
  }
  if (!args.bundleRoot) return npx;
  const to = dataDir(args.e);
  const entry = j(to, "dist-plugin", "index.mjs");
  return {
    launch: { command: args.node, args: [entry], ...env },
    install: { from: args.bundleRoot, to },
    note: `installed a copy at ${to} (rerun setup to update); clients will start it with: ${args.node} ${entry}`,
  };
}

/** Copy the self-contained bundle, the KiCad import driver and the skill to a stable directory. */
export function installCopy(from: string, to: string): void {
  for (const rel of [j("dist-plugin", "index.mjs"), j("scripts", "kicad_import.py"), "skills", "package.json"]) {
    const src = j(from, rel);
    if (!existsSync(src)) continue;
    const dst = j(to, rel);
    mkdirSync(path.dirname(dst), { recursive: true });
    rmSync(dst, { recursive: true, force: true });
    cpSync(src, dst, { recursive: true });
  }
}
