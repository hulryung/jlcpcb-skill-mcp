/**
 * Extract placed symbol instances from .kicad_sch text (KiCad 6 to 10).
 * Only top-level (symbol ...) children of (kicad_sch ...) are instances;
 * (symbol ...) nodes inside (lib_symbols ...) are library definitions.
 */

import { parseSExpr, type SExpr } from "./sexpr.js";
import type { KicadComponent } from "../types.js";

const isList = (e: SExpr | undefined): e is SExpr[] => Array.isArray(e);

function childList(list: SExpr[], head: string): SExpr[] | undefined {
  return list.find((e): e is SExpr[] => isList(e) && e[0] === head);
}

function childLists(list: SExpr[], head: string): SExpr[][] {
  return list.filter((e): e is SExpr[] => isList(e) && e[0] === head);
}

function atomAt(list: SExpr[] | undefined, i: number): string | undefined {
  const v = list?.[i];
  return typeof v === "string" ? v : undefined;
}

function normalizeFieldName(name: string): string {
  // NFKC folds full-width characters (ＬＣＳＣ, （…）) to their ASCII forms
  // before everything non-alphanumeric is stripped.
  return name.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Does a property/header name carry an LCSC part number? Matched after
 * normalization so JLCPCB's own template header "LCSC Part #（optional）"
 * (full-width parens) is recognized. Prefix matching is deliberate for
 * "lcsc…"/"jlcpcb…", but bare "jlc" only matches exact part-number spellings
 * so unrelated columns like "JLC Rotation" are not mistaken for LCSC fields.
 */
export function isLcscFieldName(name: string): boolean {
  const n = normalizeFieldName(name);
  if (n.startsWith("lcsc") || n.startsWith("jlcpcb")) return true;
  return n === "jlc" || n === "jlcpart" || n === "jlcpartnumber";
}

function extractLcsc(properties: Record<string, string>): string | undefined {
  for (const [name, value] of Object.entries(properties)) {
    if (!isLcscFieldName(name)) continue;
    // value guard: only a plausible LCSC number ("C25804" or bare digits) counts
    const m = value.trim().match(/^c?(\d+)$/i);
    if (m) return `C${m[1]}`;
  }
  return undefined;
}

function isDnpPropertyValue(v: string): boolean {
  // Same semantics as the BOM-CSV DNP column: an empty/whitespace value is
  // NOT DNP (KiCad leaves the field blank on populated parts), explicit
  // negatives ("no"/"false"/"0") are not DNP, any other value ("DNP", "yes",
  // "x", …) marks the part do-not-populate.
  const t = v.trim().toLowerCase();
  return t !== "" && !["no", "false", "0"].includes(t);
}

export interface ParseOptions {
  /**
   * A KiCad 10 design variant to apply. A variant overrides, per symbol
   * instance, the DNP and in-BOM flags and any field (Value, LCSC, ...).
   * Matched case-insensitively; unknown names leave the base design.
   */
  variant?: string;
  /**
   * The sheet instance to read ("/<root uuid>/<sheet uuid>…"). A sheet file
   * used several times holds one reference (and variant set) per instance.
   */
  instancePath?: string;
}

/** The `(path "…" (reference …) …)` list of a placed symbol for one sheet instance (KiCad 7+). */
function instanceNode(node: SExpr[], instancePath: string): SExpr[] | undefined {
  for (const instances of childLists(node, "instances")) {
    for (const project of childLists(instances, "project")) {
      const hit = childLists(project, "path").find((p) => p[1] === instancePath);
      if (hit) return hit;
    }
  }
  return undefined;
}

/**
 * The `(variant (name "X") ...)` lists of a placed symbol. KiCad 10 keeps
 * them per instance: (instances (project "p" (path "/…" (variant …)))).
 */
function variantNodes(node: SExpr[]): SExpr[][] {
  const out: SExpr[][] = [];
  for (const instances of childLists(node, "instances")) {
    for (const project of childLists(instances, "project")) {
      for (const p of childLists(project, "path")) out.push(...childLists(p, "variant"));
    }
  }
  return out;
}

function findVariant(node: SExpr[], name: string, instance?: SExpr[]): SExpr[] | undefined {
  const want = name.trim().toLowerCase();
  const variants = instance ? childLists(instance, "variant") : variantNodes(node);
  return variants.find((v) => (atomAt(childList(v, "name"), 1) ?? "").trim().toLowerCase() === want);
}

function readSymbolInstance(node: SExpr[], opts: ParseOptions = {}): KicadComponent | null {
  const libId = atomAt(childList(node, "lib_id"), 1) ?? "";
  const instance = opts.instancePath ? instanceNode(node, opts.instancePath) : undefined;
  const variant = opts.variant ? findVariant(node, opts.variant, instance) : undefined;

  const properties: Record<string, string> = {};
  for (const prop of childLists(node, "property")) {
    const name = typeof prop[1] === "string" ? prop[1] : undefined;
    const value = typeof prop[2] === "string" ? prop[2] : "";
    if (name !== undefined) properties[name] = value;
  }
  if (variant) {
    for (const field of childLists(variant, "field")) {
      const name = atomAt(childList(field, "name"), 1);
      const value = atomAt(childList(field, "value"), 1);
      // The reference designator identifies the part; a variant cannot rename it.
      if (name !== undefined && value !== undefined && name !== "Reference") properties[name] = value;
    }
  }

  const instanceRef = atomAt(instance && childList(instance, "reference"), 1);
  if (instanceRef) properties["Reference"] = instanceRef;
  const reference = properties["Reference"] ?? "";
  if (!reference || reference.startsWith("#")) return null; // #PWR, #FLG…
  if (libId.toLowerCase().startsWith("power:")) return null;
  const inBom = (variant && atomAt(childList(variant, "in_bom"), 1)) ?? atomAt(childList(node, "in_bom"), 1);
  if (inBom === "no") return null;

  let dnp = ((variant && atomAt(childList(variant, "dnp"), 1)) ?? atomAt(childList(node, "dnp"), 1)) === "yes";
  for (const [name, value] of Object.entries(properties)) {
    if (name.trim().toLowerCase() === "dnp" && isDnpPropertyValue(value)) dnp = true;
  }

  const footprint = properties["Footprint"]?.trim();
  const lcsc = extractLcsc(properties);

  const comp: KicadComponent = {
    reference,
    value: properties["Value"] ?? "",
    dnp,
    properties,
  };
  if (footprint) comp.footprint = footprint;
  if (lcsc) comp.lcsc = lcsc;
  return comp;
}

function schematicRoot(text: string): SExpr[] {
  const doc = parseSExpr(text);
  const root = doc.find((e): e is SExpr[] => isList(e) && e[0] === "kicad_sch");
  if (!root) {
    throw new Error("Not a KiCad schematic: missing (kicad_sch ...) root element");
  }
  return root;
}

/** Extract placed symbols from .kicad_sch text. Multi-unit parts collapse to one entry. */
export function parseSchematic(text: string, opts: ParseOptions = {}): KicadComponent[] {
  return componentsOf(schematicRoot(text), opts);
}

function componentsOf(root: SExpr[], opts: ParseOptions): KicadComponent[] {
  const byRef = new Map<string, KicadComponent>();
  for (const node of root) {
    if (!isList(node) || node[0] !== "symbol") continue;
    const comp = readSymbolInstance(node, opts);
    if (!comp) continue;
    const existing = byRef.get(comp.reference);
    if (existing) {
      // additional unit of a multi-unit part: merge anything the first unit lacked
      existing.dnp = existing.dnp || comp.dnp;
      if (!existing.footprint && comp.footprint) existing.footprint = comp.footprint;
      if (!existing.lcsc && comp.lcsc) existing.lcsc = comp.lcsc;
      for (const [k, v] of Object.entries(comp.properties)) {
        if (!(k in existing.properties)) existing.properties[k] = v;
      }
    } else {
      byRef.set(comp.reference, comp);
    }
  }
  return [...byRef.values()];
}

/**
 * List the sub-schematic files referenced by hierarchical sheets: the
 * "Sheetfile" (KiCad 7+) or "Sheet file" (KiCad 6) property of every
 * top-level (sheet ...) child of kicad_sch. Deduped, in document order.
 */
export function listSheetFiles(text: string): string[] {
  const root = schematicRoot(text);
  const files: string[] = [];
  const seen = new Set<string>();
  for (const node of root) {
    if (!isList(node) || node[0] !== "sheet") continue;
    for (const prop of childLists(node, "property")) {
      const name = typeof prop[1] === "string" ? prop[1] : undefined;
      const value = typeof prop[2] === "string" ? prop[2] : undefined;
      if (name === undefined || value === undefined) continue;
      const n = name.trim().toLowerCase();
      if (n !== "sheetfile" && n !== "sheet file") continue;
      const v = value.trim();
      if (v && !seen.has(v)) {
        seen.add(v);
        files.push(v);
      }
      break; // one Sheetfile per sheet
    }
  }
  return files;
}

/** One hierarchical sheet placed on a schematic. */
export interface SheetRef {
  file: string;
  /** Path component identifying this placement; absent in files without uuids. */
  uuid?: string;
  /** The sheet's own flags, which apply to everything below it. */
  dnp: boolean;
  inBom: boolean;
}

export interface ParsedSheet {
  uuid?: string;
  sheets: SheetRef[];
  variants: string[];
  /** Whether the file records references for this instance path. */
  hasInstance(instancePath: string): boolean;
  components(opts?: ParseOptions): KicadComponent[];
}

/** Parse one schematic file once, for reading any number of its sheet instances. */
export function parseSheet(text: string): ParsedSheet {
  const root = schematicRoot(text);
  const sheets: SheetRef[] = [];
  for (const node of root) {
    if (!isList(node) || node[0] !== "sheet") continue;
    const file = childLists(node, "property")
      .find((p) => ["sheetfile", "sheet file"].includes((atomAt(p, 1) ?? "").trim().toLowerCase()));
    const name = atomAt(file, 2)?.trim();
    if (!name) continue;
    sheets.push({
      file: name,
      uuid: atomAt(childList(node, "uuid"), 1),
      dnp: atomAt(childList(node, "dnp"), 1) === "yes",
      inBom: atomAt(childList(node, "in_bom"), 1) !== "no",
    });
  }
  return {
    uuid: atomAt(childList(root, "uuid"), 1),
    sheets,
    variants: variantsOf(root),
    hasInstance: (p) => root.some((n) => isList(n) && n[0] === "symbol" && instanceNode(n, p) !== undefined),
    components: (opts = {}) => componentsOf(root, opts),
  };
}

/** Names of the KiCad 10 design variants a schematic sheet defines, in file order. */
export function listVariants(text: string): string[] {
  return variantsOf(schematicRoot(text));
}

function variantsOf(root: SExpr[]): string[] {
  const names: string[] = [];
  for (const node of root) {
    if (!isList(node) || node[0] !== "symbol") continue;
    for (const v of variantNodes(node)) {
      const name = atomAt(childList(v, "name"), 1)?.trim();
      if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
    }
  }
  return names;
}
