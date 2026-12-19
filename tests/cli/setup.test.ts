import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  CLIENTS,
  codexTomlBlock,
  detectClients,
  findClient,
  isEphemeral,
  planLaunch,
  runSetup,
  stripCodexBlock,
  type ClientDef,
  type Launch,
  type SetupEnv,
  type SetupOptions,
} from "../../src/cli/setup.js";
import { skillSourceDir } from "../../src/guide.js";

let root: string;
let e: SetupEnv;
const launch: Launch = { command: "/usr/bin/node", args: ["/opt/jlc/index.mjs"] };

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "jlc-setup-"));
  e = { home: path.join(root, "home"), cwd: path.join(root, "proj"), platform: "linux", env: {} };
  mkdirSync(e.home, { recursive: true });
  mkdirSync(e.cwd, { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const client = (id: string): ClientDef => findClient(id) as ClientDef;
const read = (p: string): any => JSON.parse(readFileSync(p, "utf8"));

function opts(over: Partial<SetupOptions>): SetupOptions {
  return {
    clients: [],
    scope: "user",
    launch,
    skillSource: skillSourceDir(),
    mcp: true,
    skill: true,
    dryRun: false,
    remove: false,
    ...over,
  };
}

describe("client registry", () => {
  it("ships the skill with the package", () => {
    expect(skillSourceDir()).not.toBeNull();
  });

  it("resolves ids and aliases", () => {
    expect(findClient("Cursor")?.id).toBe("cursor");
    expect(findClient("claude-code")?.id).toBe("claude");
    expect(findClient("copilot-cli")?.id).toBe("copilot");
    expect(findClient("nope")).toBeUndefined();
  });

  it("detects only tools whose config directory exists", () => {
    expect(detectClients(e)).toEqual([]);
    mkdirSync(path.join(e.home, ".cursor"));
    mkdirSync(path.join(e.home, ".codex"));
    expect(detectClients(e).map((c) => c.id).sort()).toEqual(["codex", "cursor"]);
  });

  it("honors CODEX_HOME / COPILOT_HOME / XDG_CONFIG_HOME", () => {
    const env = { CODEX_HOME: "/x/codex", COPILOT_HOME: "/x/copilot", XDG_CONFIG_HOME: "/x/cfg" };
    const ee = { ...e, env };
    expect(client("codex").mcp("user", ee)?.file).toBe(path.join("/x/codex", "config.toml"));
    expect(client("copilot").mcp("user", ee)?.file).toBe(path.join("/x/copilot", "mcp-config.json"));
    expect(client("opencode").mcp("user", ee)?.file).toBe(path.join("/x/cfg", "opencode", "opencode.json"));
  });

  it("uses per-OS paths for Claude Desktop", () => {
    const f = (platform: NodeJS.Platform, env = {}) =>
      client("claude-desktop").mcp("user", { ...e, platform, env })?.file;
    expect(f("darwin")).toBe(path.join(e.home, "Library", "Application Support", "Claude", "claude_desktop_config.json"));
    expect(f("win32", { APPDATA: "C:\\Roaming" })).toBe(path.join("C:\\Roaming", "Claude", "claude_desktop_config.json"));
    expect(f("linux")).toBe(path.join(e.home, ".config", "Claude", "claude_desktop_config.json"));
  });
});

describe("runSetup — JSON configs", () => {
  it("merges into an existing file, keeps other keys and backs it up once", () => {
    const file = path.join(e.home, ".cursor", "mcp.json");
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ mcpServers: { keep: { command: "x" } }, theme: "dark" }));
    const actions = runSetup(opts({ clients: [client("cursor")], skill: false }), e);
    expect(actions).toEqual([{ client: "cursor", kind: "mcp", status: "written", path: file }]);
    const doc = read(file);
    expect(doc.theme).toBe("dark");
    expect(doc.mcpServers.keep).toEqual({ command: "x" });
    expect(doc.mcpServers["jlcpcb-parts"]).toEqual({ command: "/usr/bin/node", args: ["/opt/jlc/index.mjs"] });
    expect(read(`${file}.bak`).mcpServers["jlcpcb-parts"]).toBeUndefined();
  });

  it("is idempotent", () => {
    const o = opts({ clients: [client("cursor")] });
    runSetup(o, e);
    expect(runSetup(o, e).map((a) => a.status)).toEqual(["unchanged", "unchanged"]);
  });

  it("writes nothing on a dry run", () => {
    const actions = runSetup(opts({ clients: [client("gemini")], dryRun: true }), e);
    expect(actions.map((a) => a.status)).toEqual(["would-write", "would-write"]);
    expect(existsSync(path.join(e.home, ".gemini"))).toBe(false);
  });

  it("leaves a file it cannot parse untouched and explains the manual step", () => {
    const file = path.join(e.home, ".cursor", "mcp.json");
    mkdirSync(path.dirname(file), { recursive: true });
    const original = '{\n  // my servers\n  "mcpServers": {}\n}\n';
    writeFileSync(file, original);
    const [a] = runSetup(opts({ clients: [client("cursor")], skill: false }), e);
    expect(a.status).toBe("manual");
    expect(a.detail).toContain("jlcpcb-parts");
    expect(readFileSync(file, "utf8")).toBe(original);
  });

  it("uses each tool's own entry shape", () => {
    const env = { JLCPCB_API_URL: "https://api.test" };
    const l = { ...launch, env };
    runSetup(opts({ clients: [client("copilot")], launch: l, skill: false }), e);
    expect(read(path.join(e.home, ".copilot", "mcp-config.json")).mcpServers["jlcpcb-parts"]).toEqual({
      type: "stdio",
      command: "/usr/bin/node",
      args: ["/opt/jlc/index.mjs"],
      env,
      tools: ["*"],
    });
    runSetup(opts({ clients: [client("vscode"), client("opencode")], scope: "project", launch: l, skill: false }), e);
    expect(read(path.join(e.cwd, ".vscode", "mcp.json")).servers["jlcpcb-parts"]).toEqual({
      type: "stdio",
      command: "/usr/bin/node",
      args: ["/opt/jlc/index.mjs"],
      env,
    });
    expect(read(path.join(e.cwd, "opencode.json")).mcp.servers["jlcpcb-parts"]).toEqual({
      type: "local",
      command: ["/usr/bin/node", "/opt/jlc/index.mjs"],
      environment: env,
    });
  });

  it("follows the legacy OpenCode layout when the file already uses it", () => {
    const file = path.join(e.cwd, "opencode.json");
    writeFileSync(file, JSON.stringify({ mcp: { other: { type: "local", command: ["x"], enabled: true } } }));
    runSetup(opts({ clients: [client("opencode")], scope: "project", skill: false }), e);
    const mcp = read(file).mcp;
    expect(mcp.servers).toBeUndefined();
    expect(mcp["jlcpcb-parts"]).toEqual({ type: "local", command: ["/usr/bin/node", "/opt/jlc/index.mjs"], enabled: true });
  });

  it("touches a file shared by two tools once", () => {
    const actions = runSetup(
      opts({ clients: [client("claude"), client("copilot")], scope: "project", skill: false }),
      e,
    );
    expect(actions.map((a) => [a.client, a.status])).toEqual([
      ["claude", "written"],
      ["copilot", "unchanged"],
    ]);
    expect(Object.keys(read(path.join(e.cwd, ".mcp.json")).mcpServers)).toEqual(["jlcpcb-parts"]);
  });

  it("does not leave backups inside a project", () => {
    writeFileSync(path.join(e.cwd, ".mcp.json"), JSON.stringify({ mcpServers: { a: { command: "a" } } }));
    runSetup(opts({ clients: [client("claude")], scope: "project", skill: false }), e);
    expect(existsSync(path.join(e.cwd, ".mcp.json.bak"))).toBe(false);
  });

  it("explains what to do when a scope has no file to write", () => {
    const actions = runSetup(opts({ clients: [client("claude"), client("zed")], skill: false }), e);
    expect(actions.map((a) => a.status)).toEqual(["manual", "manual"]);
    expect(actions[0].detail).toContain("claude mcp add --scope user jlcpcb-parts -- /usr/bin/node /opt/jlc/index.mjs");
    expect(actions[1].detail).toContain("context_servers");
  });
});

describe("runSetup — Codex config.toml", () => {
  const file = () => path.join(e.home, ".codex", "config.toml");

  it("appends a table and keeps the rest byte-for-byte", () => {
    mkdirSync(path.dirname(file()), { recursive: true });
    const before = 'model = "x"\n\n[mcp_servers.other]\ncommand = "foo"\n';
    writeFileSync(file(), before);
    runSetup(opts({ clients: [client("codex")], skill: false }), e);
    const after = readFileSync(file(), "utf8");
    expect(after.startsWith(before.trimEnd())).toBe(true);
    expect(after).toContain('[mcp_servers.jlcpcb-parts]\ncommand = "/usr/bin/node"\nargs = ["/opt/jlc/index.mjs"]\n');
  });

  it("replaces its own table (and env sub-table) instead of duplicating it", () => {
    const o = opts({ clients: [client("codex")], skill: false, launch: { ...launch, env: { A: "1" } } });
    runSetup(o, e);
    runSetup({ ...o, launch: { command: "npx", args: ["-y", "pkg"] } }, e);
    const text = readFileSync(file(), "utf8");
    expect(text.match(/\[mcp_servers\.jlcpcb-parts\]/g)).toHaveLength(1);
    expect(text).not.toContain("mcp_servers.jlcpcb-parts.env");
    expect(text).toContain('command = "npx"');
  });

  it("stripCodexBlock leaves neighbouring tables alone", () => {
    const text = `[a]\nx = 1\n\n${codexTomlBlock({ ...launch, env: { K: "v" } })}\n\n[b]\ny = 2\n`;
    const out = stripCodexBlock(text);
    expect(out.found).toBe(true);
    expect(out.text).toContain("[a]\nx = 1");
    expect(out.text).toContain("[b]\ny = 2");
    expect(out.text).not.toContain("jlcpcb");
  });
});

describe("runSetup — skills", () => {
  it("copies the skill into the tool's skill folder", () => {
    runSetup(opts({ clients: [client("cursor")], mcp: false }), e);
    const dest = path.join(e.home, ".cursor", "skills", "jlcpcb-parts");
    expect(readFileSync(path.join(dest, "SKILL.md"), "utf8")).toMatch(/^---\nname: jlcpcb-parts\n/);
    expect(existsSync(path.join(dest, "references", "heuristics.md"))).toBe(true);
  });

  it("shares one .agents/skills copy between tools at project scope", () => {
    const actions = runSetup(
      opts({ clients: ["codex", "cursor", "gemini", "opencode", "devin"].map(client), scope: "project", mcp: false }),
      e,
    );
    expect(actions.map((a) => a.status)).toEqual(["written", "unchanged", "unchanged", "unchanged", "unchanged"]);
    expect(new Set(actions.map((a) => a.path))).toEqual(new Set([path.join(e.cwd, ".agents", "skills", "jlcpcb-parts")]));
  });

  it("never overwrites a different skill or replaces a symlink", () => {
    const dir = path.join(e.home, ".cursor", "skills");
    mkdirSync(path.join(dir, "jlcpcb-parts"), { recursive: true });
    writeFileSync(path.join(dir, "jlcpcb-parts", "SKILL.md"), "---\nname: something-else\n---\n");
    expect(runSetup(opts({ clients: [client("cursor")], mcp: false }), e)[0].status).toBe("manual");

    const gdir = path.join(e.home, ".gemini", "skills");
    mkdirSync(gdir, { recursive: true });
    symlinkSync(skillSourceDir() as string, path.join(gdir, "jlcpcb-parts"));
    expect(runSetup(opts({ clients: [client("gemini")], mcp: false }), e)[0].status).toBe("unchanged");
  });
});

describe("runSetup — remove", () => {
  it("removes only its own entry and skill, and deletes files it leaves empty", () => {
    const cursor = path.join(e.home, ".cursor", "mcp.json");
    mkdirSync(path.dirname(cursor), { recursive: true });
    writeFileSync(cursor, JSON.stringify({ mcpServers: { keep: { command: "x" } } }));
    const o = opts({ clients: [client("cursor"), client("gemini"), client("codex")] });
    runSetup(o, e);
    const actions = runSetup({ ...o, remove: true }, e);
    expect(actions.every((a) => a.status === "removed")).toBe(true);
    expect(read(cursor)).toEqual({ mcpServers: { keep: { command: "x" } } });
    expect(existsSync(path.join(e.home, ".gemini", "settings.json"))).toBe(false);
    expect(existsSync(path.join(e.home, ".codex", "config.toml"))).toBe(false);
    expect(existsSync(path.join(e.home, ".cursor", "skills", "jlcpcb-parts"))).toBe(false);
    expect(runSetup({ ...o, remove: true }, e).every((a) => a.status === "absent")).toBe(true);
  });
});

describe("planLaunch", () => {
  const base = {
    spec: "github:o/r",
    node: "/usr/bin/node",
    tmp: "/tmp",
    extraEnv: {},
    bundleRoot: "/opt/pkg",
  };

  it("registers the absolute node path and script at user scope", () => {
    const plan = planLaunch({ ...base, runner: "auto", scope: "user", self: "/opt/pkg/dist-plugin/index.mjs", e });
    expect(plan.launch).toEqual({ command: "/usr/bin/node", args: ["/opt/pkg/dist-plugin/index.mjs"] });
    expect(plan.install).toBeUndefined();
  });

  it("never writes a machine-local path into a project file", () => {
    const plan = planLaunch({ ...base, runner: "auto", scope: "project", self: "/opt/pkg/dist-plugin/index.mjs", e });
    expect(plan.launch).toEqual({ command: "npx", args: ["-y", "github:o/r"] });
  });

  it("installs a stable copy when run from the npx cache", () => {
    const self = "/home/u/.npm/_npx/abc/node_modules/jlcpcb-skill-mcp/dist-plugin/index.mjs";
    expect(isEphemeral(self, "/tmp")).toBe(true);
    const plan = planLaunch({ ...base, runner: "auto", scope: "user", self, e, extraEnv: { K: "v" } });
    const to = path.join(e.home, ".local", "share", "jlcpcb-parts-mcp");
    expect(plan.install).toEqual({ from: "/opt/pkg", to });
    expect(plan.launch).toEqual({
      command: "/usr/bin/node",
      args: [path.join(to, "dist-plugin", "index.mjs")],
      env: { K: "v" },
    });
  });

  it("every client declares both scopes without throwing", () => {
    for (const c of CLIENTS) {
      for (const scope of ["user", "project"] as const) {
        c.mcp(scope, e);
        c.skills(scope, e);
        c.manual?.(scope, launch, e);
      }
    }
  });
});

describe("tools whose config moved in 2026", () => {
  it("registers Antigravity in its own mcp_config.json, not Gemini CLI's settings.json", () => {
    expect(findClient("agy")?.id).toBe("antigravity");
    runSetup(opts({ clients: [client("antigravity")] }), e);
    const file = path.join(e.home, ".gemini", "config", "mcp_config.json");
    expect(read(file).mcpServers["jlcpcb-parts"]).toEqual({ command: "/usr/bin/node", args: ["/opt/jlc/index.mjs"] });
    expect(existsSync(path.join(e.home, ".gemini", "config", "skills", "jlcpcb-parts", "SKILL.md"))).toBe(true);
    expect(existsSync(path.join(e.home, ".gemini", "settings.json"))).toBe(false);
  });

  it("shares Antigravity servers with a workspace from .agents/", () => {
    runSetup(opts({ clients: [client("antigravity")], scope: "project" }), e);
    expect(read(path.join(e.cwd, ".agents", "mcp_config.json")).mcpServers["jlcpcb-parts"]).toBeDefined();
    expect(existsSync(path.join(e.cwd, ".agents", "skills", "jlcpcb-parts", "SKILL.md"))).toBe(true);
  });

  it("writes the Cline CLI settings file and honours CLINE_MCP_SETTINGS_PATH", () => {
    runSetup(opts({ clients: [client("cline")] }), e);
    const file = path.join(e.home, ".cline", "data", "settings", "cline_mcp_settings.json");
    expect(read(file).mcpServers["jlcpcb-parts"].command).toBe("/usr/bin/node");
    expect(existsSync(path.join(e.home, ".cline", "skills", "jlcpcb-parts", "SKILL.md"))).toBe(true);

    const custom = path.join(root, "custom.json");
    runSetup(opts({ clients: [client("cline")], skill: false }), { ...e, env: { CLINE_MCP_SETTINGS_PATH: custom } });
    expect(read(custom).mcpServers["jlcpcb-parts"]).toBeDefined();
  });

  it("gives Zed the skill even though its MCP entry stays manual", () => {
    const actions = runSetup(opts({ clients: [client("zed")] }), e);
    expect(actions.map((a) => [a.kind, a.status])).toEqual([
      ["mcp", "manual"],
      ["skill", "written"],
    ]);
    expect(existsSync(path.join(e.home, ".agents", "skills", "jlcpcb-parts", "SKILL.md"))).toBe(true);
  });

  it("detects Antigravity and Cline from their own folders", () => {
    mkdirSync(path.join(e.home, ".gemini", "config"), { recursive: true });
    mkdirSync(path.join(e.home, ".cline"), { recursive: true });
    const ids = detectClients(e).map((c) => c.id);
    expect(ids).toContain("antigravity");
    expect(ids).toContain("cline");
    expect(ids).toContain("gemini");
  });
});
