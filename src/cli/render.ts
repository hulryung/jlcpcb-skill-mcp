/**
 * Markdown rendering of tool results for the command-line mode. The input is
 * the JSON payload a tool returned; unknown shapes fall back to pretty JSON.
 */

type Row = Record<string, unknown>;

const isObj = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);

function usd(n: unknown): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "?";
  if (n === 0 || Math.abs(n) >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(4).replace(/(\.\d*?[1-9])0+$/, "$1")}`;
}

function stock(p: Row): string {
  if (p.stockUnknown === true) return "unknown";
  return typeof p.stock === "number" ? p.stock.toLocaleString("en-US") : "—";
}

const cell = (v: unknown): string => String(v ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

function table(head: string[], rows: string[][]): string {
  return [
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
    ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`),
  ].join("\n");
}

function clip(s: unknown, n: number): string {
  const t = String(s ?? "");
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

function partsTable(parts: Row[]): string {
  return table(
    ["LCSC", "MPN", "Package", "Tier", "Stock", "Unit", "Description"],
    parts.map((p) => [
      String(p.lcsc ?? ""),
      String(p.mfr ?? ""),
      String(p.package ?? ""),
      String(p.tier ?? ""),
      stock(p),
      usd(p.unitPriceAtQty ?? p.unitPrice),
      clip(p.description, 60),
    ]),
  );
}

function renderSuggestion(data: Row): string {
  const lines = (data.lines as Row[]) ?? [];
  const rows = lines.map((s) => {
    const line = (s.line as Row) ?? {};
    const c = s.chosen as Row | undefined;
    const refs = Array.isArray(line.references) ? (line.references as string[]).join(" ") : "";
    return [
      refs,
      String(line.qtyPerBoard ?? ""),
      String(line.value ?? ""),
      String(line.package ?? ""),
      c ? String(c.lcsc) : "—",
      c ? String(c.mfr) : "—",
      c ? String(c.tier) : "—",
      c ? stock(c) : "—",
      c ? usd(c.unitPriceAtQty) : "?",
      c ? usd(c.lineCost) : "?",
      String(s.status ?? ""),
    ];
  });
  const out = [
    `## Suggested BOM (${data.boardQty} boards)`,
    "",
    table(["Refs", "Qty", "Value", "Pkg", "LCSC", "MPN", "Tier", "Stock", "Unit", "Line", "Status"], rows),
  ];
  const cost = data.cost as Row | undefined;
  if (cost) {
    out.push(
      "",
      "### Cost",
      `- Components: ${usd(cost.componentCostTotal)}`,
      `- Loading fees: ${usd(cost.loadingFees)} (${cost.extendedCount} extended, ${cost.preferredCount} preferred, ${cost.basicCount} basic)`,
      `- Total: ${usd(cost.total)} (${usd(cost.perBoard)}/board, excluding PCB fabrication and the assembly service fee)`,
    );
  }
  const notes = (data.notes as string[]) ?? [];
  if (notes.length > 0) out.push("", "### Notes", ...notes.map((n) => `- ${n}`));

  const open = lines.filter((s) => s.status === "needs_review" || s.status === "no_match");
  if (open.length > 0) {
    out.push("", "### Lines to resolve");
    for (const s of open) {
      const line = (s.line as Row) ?? {};
      const refs = Array.isArray(line.references) ? (line.references as string[]).join(" ") : "";
      out.push(`- **${refs} ${line.value}** — ${s.status}: ${((s.notes as string[]) ?? []).join("; ")}`);
      const alts = ((s.alternatives ?? s.candidates) as Row[] | undefined) ?? [];
      for (const a of alts.slice(0, 3)) {
        out.push(`  - ${a.lcsc} ${a.mfr} (${a.tier}, stock ${stock(a)}, ${usd(a.unitPriceAtQty)})`);
      }
    }
  }
  return out.join("\n");
}

function renderAnalysis(data: Row): string {
  const lines = (data.lines as Row[]) ?? [];
  return table(
    ["Refs", "Qty", "Value", "Package", "Class", "LCSC", "DNP"],
    lines.map((l) => [
      Array.isArray(l.references) ? (l.references as string[]).join(" ") : "",
      String(l.qtyPerBoard ?? ""),
      String(l.value ?? ""),
      String(l.package ?? ""),
      String(l.class ?? ""),
      String(l.lcsc ?? ""),
      l.dnp ? "DNP" : "",
    ]),
  );
}

function renderCost(data: Row): string {
  const parts = (data.parts as Row[]) ?? [];
  return table(
    ["LCSC", "MPN", "Tier", "Stock", "Qty/board", "Needed", "Unit", "Line", "Warnings"],
    parts.map((p) => [
      String(p.lcsc),
      String(p.mfr),
      String(p.tier),
      stock(p),
      String(p.qtyPerBoard),
      String(p.needed),
      usd(p.unitPriceAtQty),
      usd(p.lineCost),
      ((p.warnings as string[]) ?? []).join("; "),
    ]),
  );
}

function renderPart(p: Row): string {
  const out = [
    `- Package: ${p.package || "—"}`,
    `- Tier: ${p.tier}`,
    `- Stock: ${stock(p)}`,
    `- Category: ${[p.category, p.subcategory].filter(Boolean).join(" / ") || "—"}`,
    `- Page: ${p.productUrl}`,
  ];
  const breaks = (p.priceBreaks as Row[]) ?? [];
  if (breaks.length > 0) {
    out.push("", table(["From qty", "To qty", "Unit"], breaks.map((b) => [String(b.qFrom), b.qTo == null ? "∞" : String(b.qTo), usd(b.price)])));
  }
  if (isObj(p.attributes)) {
    out.push("", table(["Attribute", "Value"], Object.entries(p.attributes).map(([k, v]) => [k, String(v)])));
  }
  return out.join("\n");
}

/** Body text for a tool result (the one-line summary is printed separately). */
function renderImport(data: Row): string {
  const results = (data.results as Row[]) ?? [];
  const model = (r: Row): string =>
    isObj(r.model_3d) ? Object.keys(r.model_3d).map((k) => k.toUpperCase()).join(" + ") : "—";
  const kept = (r: Row, k: string): string => (isObj(r.existing) && r.existing[k] === true ? "kept" : "—");
  const out = [
    table(
      ["LCSC", "MPN", "Status", "Symbol", "Footprint", "3D", "Pin/pad check"],
      results.map((r) => [
        String(r.lcsc ?? ""),
        String(r.mfr ?? ""),
        String(r.status ?? (r.success ? "imported" : "failed")),
        r.symbol ? clip(r.symbol, 28) : kept(r, "symbol"),
        r.footprint ? clip(r.footprint, 34) : kept(r, "footprint"),
        r.model_3d ? model(r) : kept(r, "model_3d"),
        String(r.validation ?? "").replace(/^Distinct numbers: /, ""),
      ]),
    ),
  ];
  const problems = results.flatMap((r) => [
    ...(typeof r.error === "string" ? [`**${r.lcsc}** failed: ${r.error}`] : []),
    ...(Array.isArray(r.warnings) ? (r.warnings as string[]).map((w) => `**${r.lcsc}** ${w}`) : []),
  ]);
  if (problems.length > 0) out.push("", "### Warnings", ...problems.map((p) => `- ${p}`));
  const lib = isObj(data.library) ? data.library.base_path : undefined;
  const engine = isObj(data.engine) ? `kicad-lcsc-manager ${data.engine.version}` : undefined;
  if (lib || engine) out.push("", [lib ? `Library: ${lib}` : "", engine ? `Engine: ${engine}` : ""].filter(Boolean).join(" · "));
  const next = Array.isArray(data.nextSteps) ? (data.nextSteps as string[]) : [];
  if (next.length > 0) out.push("", "### Next", ...next.map((n) => `- ${n}`));
  return out.join("\n");
}

export function renderMarkdown(tool: string, data: unknown): string {
  if (!isObj(data)) return JSON.stringify(data, null, 2);
  switch (tool) {
    case "suggest_bom_parts":
      return renderSuggestion(data);
    case "analyze_kicad":
      return renderAnalysis(data);
    case "estimate_assembly_cost":
      return renderCost(data);
    case "get_part":
      return renderPart(data);
    case "search_parts":
    case "search_passives":
      return Array.isArray(data.parts) && data.parts.length > 0 ? partsTable(data.parts as Row[]) : "";
    case "find_alternatives":
      return Array.isArray(data.alternatives) && data.alternatives.length > 0
        ? partsTable(data.alternatives as Row[])
        : "";
    case "import_part_to_kicad":
      return renderImport(data);
    default:
      return JSON.stringify(data, null, 2);
  }
}

// ---------------------------------------------------------------------------
// Terminal rendering
// ---------------------------------------------------------------------------

const ESC = "\u001b[";
const paint = (code: string, s: string, color: boolean): string => (color ? `${ESC}${code}m${s}${ESC}0m` : s);

/** Colour for a whole table cell, by what it says. */
const CELL_STYLE: Record<string, string> = {
  basic: "32",
  preferred: "36",
  extended: "33",
  matched: "32",
  imported: "32",
  replaced: "32",
  preassigned: "36",
  already_present: "36",
  needs_review: "33",
  no_match: "31",
  failed: "31",
  skipped_dnp: "2",
  unknown: "2",
  "—": "2",
  "?": "2",
};

/** Printable width: East Asian wide characters take two columns. */
function width(s: string): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    w += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) ? 2 : 1;
  }
  return w;
}

function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  const body = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "\\" && body[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (body[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else cur += body[i];
  }
  cells.push(cur.trim());
  return cells;
}

const isNumeric = (s: string): boolean => /^[$]?[\d,]+(\.\d+)?%?$/.test(s);

function terminalTable(lines: string[], color: boolean, maxWidth: number): string[] {
  const rows = lines.filter((l) => !/^\|\s*:?-{3,}/.test(l.trim())).map(splitRow);
  const [head, ...body] = rows;
  const n = head.length;
  const widths = head.map((h, i) => Math.max(width(h), ...body.map((r) => width(r[i] ?? ""))));
  // Right-align a column whose cells are all numbers, prices or placeholders.
  const right = head.map((_, i) => {
    const cells = body.map((r) => r[i] ?? "").filter((c) => c !== "" && c !== "—" && c !== "?" && c !== "unknown");
    return cells.length > 0 && cells.every(isNumeric);
  });
  // Too wide for the window: shrink the widest column (usually a description).
  let over = widths.reduce((a, b) => a + b, 0) + 2 * (n - 1) - maxWidth;
  while (over > 0) {
    const i = widths.indexOf(Math.max(...widths));
    if (widths[i] <= 12) break;
    const cut = Math.min(over, widths[i] - 12);
    widths[i] -= cut;
    over -= cut;
  }
  const fit = (s: string, w: number): string => {
    if (width(s) <= w) return s;
    let out = "";
    for (const ch of s) {
      if (width(out + ch) > w - 1) break;
      out += ch;
    }
    return `${out}…`;
  };
  const pad = (s: string, i: number): string => {
    const t = fit(s, widths[i]);
    const gap = " ".repeat(widths[i] - width(t));
    return right[i] ? gap + t : t + gap;
  };
  const out = [head.map((h, i) => paint("1", pad(h, i), color)).join("  ")];
  out.push(paint("2", widths.map((w) => "─".repeat(w)).join("  "), color));
  for (const r of body) {
    out.push(
      head
        .map((_, i) => {
          const cell = r[i] ?? "";
          const style = CELL_STYLE[cell];
          return style ? paint(style, pad(cell, i), color) : pad(cell, i);
        })
        .join("  ")
        .trimEnd(),
    );
  }
  return out;
}

/**
 * The Markdown a command prints, laid out for a terminal: tables aligned in
 * columns (tier and status coloured), headings and **bold** emphasised.
 * Used only when stdout is a terminal; a pipe gets the Markdown unchanged.
 */
export function toTerminal(markdown: string, opts: { color?: boolean; width?: number } = {}): string {
  const color = opts.color ?? false;
  const maxWidth = Math.max(60, opts.width ?? 120);
  const inline = (s: string): string =>
    s.replace(/\*\*([^*]+)\*\*/g, (_, t: string) => paint("1", t, color)).replace(/`([^`]+)`/g, "$1");
  const out: string[] = [];
  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith("|")) {
      const block: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) block.push(lines[i++]);
      i--;
      out.push(...terminalTable(block, color, maxWidth));
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push(paint("1", h[2], color));
      continue;
    }
    out.push(inline(line.replace(/^(\s*)- /, "$1• ")));
  }
  return out.join("\n");
}
