/**
 * Shared helpers for MCP tool implementations: dependency types, result
 * formatting (summary line + fenced JSON), and KiCad file loading.
 */
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { BomLine, Candidate, ComponentClass, KicadComponent, LineSuggestion, Part } from "../types.js";
import type { PartSearcher } from "../engine/index.js";
import { groupBom, parseBomCsv, parseSheet, type ParsedSheet } from "../kicad/index.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { fileURLToPath } from "node:url";
import { pickSchematic, resolveExisting, type BasesProvider } from "../paths.js";

export type { BasesProvider } from "../paths.js";

/**
 * The connected client's MCP roots (workspace folders) as local paths, for
 * resolving relative paths. Empty when the client does not support roots.
 */
export function clientRoots(server: McpServer): BasesProvider {
  return async () => {
    if (!server.server.getClientCapabilities()?.roots) return [];
    const { roots } = await server.server.listRoots(undefined, { timeout: 3000 });
    const out: string[] = [];
    for (const r of roots) {
      if (!r.uri.startsWith("file://")) continue;
      try {
        out.push(fileURLToPath(r.uri));
      } catch {
        // skip malformed root URIs
      }
    }
    return out;
  };
}

/** Annotations shared by the catalog-lookup tools (read-only, hits the network). */
export const READ_ONLY_REMOTE = { readOnlyHint: true, openWorldHint: true } as const;
/** Annotations for tools that only read local files. */
export const READ_ONLY_LOCAL = { readOnlyHint: true, openWorldHint: false } as const;

/** What the server needs from a JLC client — JlcClient satisfies this. */
export type JlcClientLike = PartSearcher & {
  listCategories(): Promise<{ category: string; subcategory: string }[]>;
  /**
   * Detail lookup via the parametric category endpoint: unlike getPart, the
   * returned Part carries spec attributes (Resistance, Capacitance, Tolerance…).
   * Callers must fall back to getPart attributes when it returns null.
   */
  getPassiveDetail(lcsc: string | number, kind: "resistor" | "capacitor"): Promise<Part | null>;
};

export interface ToolDeps {
  client: JlcClientLike;
}

/** All ComponentClass values, for z.enum. Kept in sync via `satisfies`. */
export const COMPONENT_CLASSES = [
  "resistor",
  "capacitor",
  "inductor",
  "ferrite_bead",
  "diode",
  "led",
  "transistor",
  "ic",
  "crystal",
  "connector",
  "switch",
  "fuse",
  "other",
] as const satisfies readonly ComponentClass[];

// ---------------------------------------------------------------------------
// Result formatting
// ---------------------------------------------------------------------------

/**
 * Structured output is on unless JLCPCB_STRUCTURED_OUTPUT=0. A client that
 * shows both the text block and the structured result spends the tokens
 * twice; that switch restores text-only results.
 */
export function structuredOutputEnabled(): boolean {
  const v = (process.env.JLCPCB_STRUCTURED_OUTPUT ?? "").trim().toLowerCase();
  return !["0", "false", "off", "no"].includes(v);
}

/**
 * One text block (human summary line, blank line, fenced compact JSON) plus
 * the same data as `structuredContent` for clients that validate it against
 * the tool's outputSchema. The JSON round-trip drops undefined fields, as
 * the text form always did.
 */
export function ok(summary: string, data: object): CallToolResult {
  const json = JSON.stringify(data);
  return {
    content: [{ type: "text", text: `${summary}\n\n\`\`\`json\n${json}\n\`\`\`` }],
    ...(structuredOutputEnabled() ? { structuredContent: JSON.parse(json) as Record<string, unknown> } : {}),
  };
}

export function err(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function clampLimit(value: number | undefined, fallback: number): number {
  const v = value ?? fallback;
  return Math.min(50, Math.max(1, Math.floor(v)));
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** 37000000 → "37M", 152000 → "152k", 9800 → "9.8k", 500 → "500". */
/** Stock for one-line summaries: "37M stock", or "stock unknown" when unreported. */
export function stockLabel(p: Part): string {
  return p.stockUnknown ? "stock unknown" : `${formatStock(p.stock)} stock`;
}

export function formatStock(stock: number): string {
  const scale = (n: number): string =>
    n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
  if (stock >= 1_000_000) return `${scale(stock / 1_000_000)}M`;
  if (stock >= 1_000) return `${scale(stock / 1_000)}k`;
  return String(stock);
}

/** "$0.0011", "$1.20", "$13.20" — trailing zeros trimmed on sub-dollar values. */
export function formatUsd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "$?";
  const abs = Math.abs(n);
  if (abs >= 1 || n === 0) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(4).replace(/(\.\d*?[1-9])0+$/, "$1")}`;
}

export function formatOhms(ohms: number): string {
  const scale = (n: number): string => String(Math.round(n * 100) / 100);
  if (ohms >= 1e6) return `${scale(ohms / 1e6)}MΩ`;
  if (ohms >= 1e3) return `${scale(ohms / 1e3)}kΩ`;
  if (ohms > 0 && ohms < 0.1) return `${scale(ohms * 1e3)}mΩ`;
  return `${scale(ohms)}Ω`;
}

export function formatFarads(farads: number): string {
  const scale = (n: number): string => String(Math.round(n * 100) / 100);
  if (farads >= 1e-6) return `${scale(farads * 1e6)}µF`;
  if (farads >= 1e-9) return `${scale(farads * 1e9)}nF`;
  return `${scale(farads * 1e12)}pF`;
}

// ---------------------------------------------------------------------------
// JSON payload shapes (stable keys, compact)
// ---------------------------------------------------------------------------

export function partBrief(p: Part) {
  return {
    lcsc: p.lcsc,
    mfr: p.mfr,
    description: p.description,
    package: p.package,
    tier: p.tier,
    stock: p.stock,
    ...(p.stockUnknown ? { stockUnknown: true } : {}),
    unitPrice: p.unitPrice,
    productUrl: p.productUrl,
  };
}

export function candidateBrief(c: Candidate) {
  return {
    ...partBrief(c.part),
    score: c.score,
    unitPriceAtQty: c.unitPriceAtQty,
    lineCost: c.lineCost,
    reasons: c.reasons,
    warnings: c.warnings,
  };
}

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Warnings worth repeating per line in compact output. The tier and the
 * stockUnknown flag already say "extended fee" and "stock unknown", and the
 * BOM-level notes list both once.
 */
function compactWarnings(c: Candidate): string[] {
  return c.warnings.filter((w) => !w.startsWith("extended part") && !w.startsWith("stock unknown"));
}

/** A runner-up in compact output: enough to compare, no prose. */
export function candidateCompact(c: Candidate) {
  const warnings = compactWarnings(c);
  return {
    lcsc: c.part.lcsc,
    mfr: c.part.mfr,
    package: c.part.package,
    tier: c.part.tier,
    stock: c.part.stock,
    ...(c.part.stockUnknown ? { stockUnknown: true } : {}),
    unitPriceAtQty: c.unitPriceAtQty,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

/**
 * Compact line (~0.5 kB): the chosen part with a clipped description, its
 * line cost and the warnings that need action, plus up to two trimmed
 * runners-up. Keeps a 100-line BOM inside typical tool-output limits;
 * `detail: "full"` returns suggestionBrief (scores, reasons, every candidate).
 */
export function suggestionCompact(s: LineSuggestion) {
  const c = s.chosen;
  const chosen = c
    ? {
        ...candidateCompact(c),
        description: clip(c.part.description, 80),
        lineCost: c.lineCost,
      }
    : undefined;
  const others = s.candidates.filter((x) => x !== c).slice(0, 2).map(candidateCompact);
  const l = s.line;
  return {
    line: {
      references: l.references,
      qtyPerBoard: l.qtyPerBoard,
      value: l.value,
      package: l.package,
      class: l.componentClass,
      ...(l.lcsc ? { lcsc: l.lcsc } : {}),
      ...(l.dnp ? { dnp: true } : {}),
    },
    status: s.status,
    chosen,
    ...(others.length > 0 ? { alternatives: others } : {}),
    notes: s.notes,
  };
}

export function lineBrief(line: BomLine) {
  return {
    references: line.references,
    qtyPerBoard: line.qtyPerBoard,
    value: line.value,
    package: line.package,
    class: line.componentClass,
    lcsc: line.lcsc,
    dnp: line.dnp,
    parsed: line.parsed,
  };
}

export function suggestionBrief(s: LineSuggestion) {
  return {
    line: lineBrief(s.line),
    status: s.status,
    chosen: s.chosen ? candidateBrief(s.chosen) : undefined,
    candidates: s.candidates.map(candidateBrief),
    notes: s.notes,
  };
}

// ---------------------------------------------------------------------------
// KiCad file loading (analyze_kicad + suggest_bom_parts)
// ---------------------------------------------------------------------------

export type LoadResult =
  | {
      ok: true;
      file: string;
      components: KicadComponent[];
      lines: BomLine[];
      warnings: string[];
      /** KiCad 10 design variants the schematic defines (empty for CSV and older files). */
      variants: string[];
      /** The variant that was applied, spelled as the schematic spells it. */
      variant?: string;
    }
  | { ok: false; message: string };

/**
 * Parse a root schematic and recursively follow its hierarchical sheets
 * (Sheetfile names, resolved relative to the including file). A sheet file
 * placed several times contributes its parts once per placement, under the
 * references KiCad recorded for that instance; files without instance data
 * (KiCad 6, or never annotated) are counted once, with a warning. Missing or
 * unparseable sheets are skipped with a warning instead of failing.
 */
async function loadSchematicComponents(
  rootAbs: string,
  rootText: string,
  warnings: string[],
  variants: string[],
  variant?: string,
): Promise<KicadComponent[]> {
  const components: KicadComponent[] = [];
  /** Parsed once per file; null = missing or unparseable (already warned about). */
  const files = new Map<string, ParsedSheet | null>();
  const counted = new Set<string>();
  let countedOnce = false;

  const load = async (abs: string, name: string): Promise<ParsedSheet | null> => {
    const known = files.get(abs);
    if (known !== undefined) return known;
    let sheet: ParsedSheet | null = null;
    let text: string | undefined;
    try {
      text = await readFile(abs, "utf8");
    } catch {
      warnings.push(`sheet file not found: ${name} — skipped`);
    }
    if (text !== undefined) {
      try {
        sheet = parseSheet(text);
      } catch (e) {
        warnings.push(`could not parse sheet ${name} — skipped (${errorMessage(e)})`);
      }
    }
    files.set(abs, sheet);
    return sheet;
  };

  const visit = async (
    abs: string,
    sheet: ParsedSheet,
    instancePath: string | undefined,
    ancestors: readonly string[],
    flags: { dnp: boolean; inBom: boolean },
  ): Promise<void> => {
    const known = instancePath !== undefined && sheet.hasInstance(instancePath);
    // Without per-instance references a second pass would only repeat the first.
    // A file with no parts of its own is still walked, for the sheets below it.
    const repeat = counted.has(abs);
    if (repeat && !known && (instancePath === undefined || sheet.components().length > 0)) {
      countedOnce = true;
      return;
    }
    counted.add(abs);
    for (const v of sheet.variants) {
      if (!variants.some((n) => n.toLowerCase() === v.toLowerCase())) variants.push(v);
    }
    if (flags.inBom) {
      for (const c of sheet.components({ variant, instancePath })) {
        components.push(flags.dnp ? { ...c, dnp: true } : c);
      }
    }
    const chain = [...ancestors, abs];
    for (const ref of sheet.sheets) {
      const childAbs = path.resolve(path.dirname(abs), ref.file);
      if (chain.includes(childAbs)) {
        countedOnce = true; // include cycle
        continue;
      }
      const child = await load(childAbs, ref.file);
      if (!child) continue;
      const childPath = instancePath !== undefined && ref.uuid ? `${instancePath}/${ref.uuid}` : undefined;
      await visit(childAbs, child, childPath, chain, {
        dnp: flags.dnp || ref.dnp,
        inBom: flags.inBom && ref.inBom,
      });
    }
  };

  const root = parseSheet(rootText);
  files.set(rootAbs, root);
  await visit(rootAbs, root, root.uuid ? `/${root.uuid}` : undefined, [], { dnp: false, inBom: true });

  const followed = [...files.values()].filter((f) => f !== null).length - 1;
  if (followed > 0) warnings.unshift(`followed ${followed} hierarchical sheet(s)`);
  if (countedOnce) warnings.push("multi-instance sheets are counted once");
  return components;
}

export async function loadBomLinesFromFile(
  inputPath: string,
  bases?: BasesProvider,
  variant?: string,
): Promise<LoadResult> {
  const found = await resolveExisting(inputPath, bases);
  if (!found.ok) return found;
  // A project directory or .kicad_pro is accepted and mapped to its root sheet.
  const picked = pickSchematic(found.path);
  if (!picked.ok) return picked;
  const abs = picked.path;
  const lower = abs.toLowerCase();
  const isSch = lower.endsWith(".kicad_sch");
  const isCsv = lower.endsWith(".csv");
  if (!isSch && !isCsv) {
    return {
      ok: false,
      message: `Unsupported file type: "${path.basename(abs)}" — expected a KiCad schematic (.kicad_sch), a KiCad BOM CSV export (.csv), or a KiCad project directory / .kicad_pro.`,
    };
  }
  let text: string;
  try {
    text = await readFile(abs, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return {
      ok: false,
      message:
        code === "ENOENT"
          ? `File not found: ${abs}`
          : `Could not read ${abs}: ${errorMessage(e)}`,
    };
  }
  try {
    const warnings: string[] = [];
    const variants: string[] = [];
    const wanted = variant?.trim() || undefined;
    if (wanted && isCsv) {
      return { ok: false, message: "variant applies to schematics only — export the BOM CSV for that variant from KiCad instead." };
    }
    const components = isSch
      ? await loadSchematicComponents(abs, text, warnings, variants, wanted)
      : parseBomCsv(text);
    let applied: string | undefined;
    if (wanted) {
      applied = variants.find((v) => v.toLowerCase() === wanted.toLowerCase());
      if (!applied) {
        return {
          ok: false,
          message:
            variants.length > 0
              ? `Design variant "${wanted}" not found in ${path.basename(abs)}. Available: ${variants.join(", ")}.`
              : `${path.basename(abs)} defines no design variants (a KiCad 10 feature) — omit variant.`,
        };
      }
    }
    const lines = groupBom(components);
    return { ok: true, file: abs, components, lines, warnings, variants, ...(applied ? { variant: applied } : {}) };
  } catch (e) {
    return { ok: false, message: `Failed to parse ${path.basename(abs)}: ${errorMessage(e)}` };
  }
}
