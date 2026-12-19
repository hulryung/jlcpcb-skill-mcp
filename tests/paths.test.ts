import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { normalizeInputPath, pickSchematic, resolveExisting } from "../src/paths.js";

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), "jlc-paths-")));
});
afterEach(() => {
  delete process.env.JLCPCB_PROJECT_DIR;
  rmSync(dir, { recursive: true, force: true });
});

const touch = (...rel: string[]): string => {
  const p = path.join(dir, ...rel);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, "");
  return p;
};

describe("normalizeInputPath", () => {
  it("expands ~ and file:// URLs", () => {
    expect(normalizeInputPath("~/b/x.kicad_sch")).toBe(path.join(homedir(), "b", "x.kicad_sch"));
    expect(normalizeInputPath(pathToFileURL(path.join(dir, "a b.csv")).href)).toBe(path.join(dir, "a b.csv"));
    expect(normalizeInputPath("  rel/x.csv ")).toBe("rel/x.csv");
  });
});

describe("resolveExisting", () => {
  it("accepts an absolute path as-is", async () => {
    const f = touch("a.kicad_sch");
    expect(await resolveExisting(f)).toEqual({ ok: true, path: f });
  });

  it("finds a relative path under a client root when cwd does not have it", async () => {
    const f = touch("board", "a.kicad_sch");
    const res = await resolveExisting("board/a.kicad_sch", async () => ["/nonexistent-root", dir]);
    expect(res).toEqual({ ok: true, path: f });
  });

  it("finds a relative path under JLCPCB_PROJECT_DIR", async () => {
    const f = touch("a.csv");
    process.env.JLCPCB_PROJECT_DIR = dir;
    expect(await resolveExisting("a.csv")).toEqual({ ok: true, path: f });
  });

  it("lists what it tried and asks for an absolute path", async () => {
    const res = await resolveExisting("missing.kicad_sch", async () => [dir]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.message).toContain(path.join(dir, "missing.kicad_sch"));
      expect(res.message).toMatch(/absolute path/);
    }
  });

  it("survives a roots provider that throws", async () => {
    const res = await resolveExisting("missing.csv", async () => {
      throw new Error("roots unsupported");
    });
    expect(res.ok).toBe(false);
  });
});

describe("pickSchematic", () => {
  it("returns files unchanged", () => {
    const f = touch("x.csv");
    expect(pickSchematic(f)).toEqual({ ok: true, path: f });
  });

  it("maps a .kicad_pro to its schematic", () => {
    const sch = touch("board.kicad_sch");
    expect(pickSchematic(touch("board.kicad_pro"))).toEqual({ ok: true, path: sch });
  });

  it("picks the root sheet of a project directory by the .kicad_pro name", () => {
    touch("p", "power.kicad_sch");
    touch("p", "mcu.kicad_sch");
    const root = touch("p", "main.kicad_sch");
    touch("p", "main.kicad_pro");
    expect(pickSchematic(path.join(dir, "p"))).toEqual({ ok: true, path: root });
  });

  it("picks the only schematic when there is no project file", () => {
    const only = touch("q", "only.kicad_sch");
    expect(pickSchematic(path.join(dir, "q"))).toEqual({ ok: true, path: only });
  });

  it("refuses to guess between several schematics", () => {
    touch("r", "a.kicad_sch");
    touch("r", "b.kicad_sch");
    const res = pickSchematic(path.join(dir, "r"));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(/a\.kicad_sch, b\.kicad_sch/);
  });

  it("reports a directory with no schematic", () => {
    mkdirSync(path.join(dir, "empty"));
    expect(pickSchematic(path.join(dir, "empty")).ok).toBe(false);
  });
});
