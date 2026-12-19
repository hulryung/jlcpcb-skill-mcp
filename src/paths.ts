/**
 * Input-path resolution that does not depend on the server's working
 * directory. MCP clients launch stdio servers from wildly different cwds (the
 * project, $HOME, or "/"), so a relative path is tried against every base we
 * can learn about: cwd, JLCPCB_PROJECT_DIR, and the client's MCP roots.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type BasesProvider = () => Promise<string[]>;

/** "file:///x/y" → "/x/y", "~/x" → "$HOME/x"; other input is returned trimmed. */
export function normalizeInputPath(input: string): string {
  let p = input.trim();
  if (/^file:\/\//i.test(p)) {
    try {
      p = fileURLToPath(p);
    } catch {
      // not a valid file URL — fall through and treat it as a plain path
    }
  }
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(os.homedir(), p.slice(2));
  return p;
}

export type Resolved = { ok: true; path: string } | { ok: false; message: string };

/**
 * Resolve `input` to an existing file or directory. Absolute paths are used
 * as-is; relative ones are tried against cwd, $JLCPCB_PROJECT_DIR, then the
 * extra bases (MCP roots), first hit wins.
 */
export async function resolveExisting(input: string, bases?: BasesProvider): Promise<Resolved> {
  const p = normalizeInputPath(input);
  if (p === "") return { ok: false, message: "Empty path." };
  if (path.isAbsolute(p)) {
    return existsSync(p) ? { ok: true, path: p } : { ok: false, message: `File not found: ${p}` };
  }
  const candidates: string[] = [process.cwd()];
  if (process.env.JLCPCB_PROJECT_DIR) candidates.push(normalizeInputPath(process.env.JLCPCB_PROJECT_DIR));
  if (bases) {
    try {
      candidates.push(...(await bases()));
    } catch {
      // roots are best-effort
    }
  }
  const tried: string[] = [];
  for (const base of candidates) {
    const abs = path.resolve(base, p);
    if (tried.includes(abs)) continue;
    tried.push(abs);
    if (existsSync(abs)) return { ok: true, path: abs };
  }
  return {
    ok: false,
    message:
      `File not found: "${p}" (relative path; tried ${tried.join(", ")}). ` +
      "Pass an absolute path — this server's working directory may differ from your project's.",
  };
}

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Turn a project directory or a .kicad_pro path into the root schematic.
 * Other paths are returned unchanged.
 */
export function pickSchematic(abs: string): Resolved {
  if (abs.toLowerCase().endsWith(".kicad_pro")) {
    const sch = abs.slice(0, -".kicad_pro".length) + ".kicad_sch";
    return existsSync(sch)
      ? { ok: true, path: sch }
      : { ok: false, message: `No schematic next to ${path.basename(abs)} (expected ${sch}).` };
  }
  if (!isDir(abs)) return { ok: true, path: abs };

  let names: string[];
  try {
    names = readdirSync(abs);
  } catch (e) {
    return { ok: false, message: `Could not read directory ${abs}: ${(e as Error).message}` };
  }
  const schematics = names.filter((n) => n.toLowerCase().endsWith(".kicad_sch")).sort();
  if (schematics.length === 0) {
    return { ok: false, message: `No .kicad_sch file in ${abs} — pass the schematic or a BOM .csv path.` };
  }
  // The root sheet shares its basename with the project file.
  const projects = names.filter((n) => n.toLowerCase().endsWith(".kicad_pro"));
  for (const pro of projects) {
    const root = pro.slice(0, -".kicad_pro".length) + ".kicad_sch";
    if (schematics.includes(root)) return { ok: true, path: path.join(abs, root) };
  }
  const byDirName = `${path.basename(abs)}.kicad_sch`;
  if (schematics.includes(byDirName)) return { ok: true, path: path.join(abs, byDirName) };
  if (schematics.length === 1) return { ok: true, path: path.join(abs, schematics[0]) };
  return {
    ok: false,
    message: `Several schematics in ${abs} (${schematics.join(", ")}) and no .kicad_pro to identify the root sheet — pass the root .kicad_sch path.`,
  };
}
