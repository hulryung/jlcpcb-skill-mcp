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
    default:
      return JSON.stringify(data, null, 2);
  }
}
