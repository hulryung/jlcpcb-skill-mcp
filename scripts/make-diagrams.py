"""Generates the README diagrams and the plugin icon (docs/images/*.svg).

Run from the repo root: python3 scripts/make-diagrams.py docs/images
The icon PNG is a 512 px render of icon.svg (any browser or rsvg-convert).
"""
import sys
from pathlib import Path

OUT = Path(sys.argv[1])
FONT = '-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif'
MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
BG, CARD, LINE, FG, MUTED = '#faf9f7', '#ffffff', '#dedad1', '#2b2a27', '#6f6b63'
GREEN, GREEN_BG = '#0d7a5f', '#e3f3ee'
AMBER, AMBER_BG = '#a15c00', '#fbefd9'
BLUE, BLUE_BG = '#1f5fa8', '#e4eefa'

def esc(s): return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')

def text(x, y, s, size=15, fill=FG, weight=400, anchor='start', font=FONT):
    return f'<text x="{x}" y="{y}" font-family="{font}" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}">{esc(s)}</text>'

def box(x, y, w, h, fill=CARD, stroke=LINE, r=12, sw=1.5):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>'

def pill(x, y, w, s, fill, fg, h=26, size=13):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{h/2}" fill="{fill}"/>' + text(x + w / 2, y + h / 2 + size * 0.36, s, size, fg, 600, 'middle')

def arrow(x1, y1, x2, y2, color=MUTED):
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="2" marker-end="url(#arr)"/>'

def svg(w, h, body, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-label="{esc(title)}">'
            f'<title>{esc(title)}</title>'
            f'<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
            f'<path d="M0 0L10 5L0 10z" fill="{MUTED}"/></marker></defs>'
            f'<rect width="{w}" height="{h}" rx="16" fill="{BG}" stroke="{LINE}"/>' + ''.join(body) + '</svg>\n')

# ---------------------------------------------------------------- how it works
def how_it_works():
    W, H = 1200, 560
    b = []
    b.append(text(40, 48, 'How it fits together', 22, FG, 700))
    b.append(text(40, 74, 'One program is the MCP server, the command line and the carrier of the skill.', 15, MUTED))

    # left column: who asks
    b.append(box(40, 110, 300, 190))
    b.append(text(60, 142, 'Your AI coding tool', 16, FG, 700))
    for i, s in enumerate(['Claude Code · Codex · Cursor', 'GitHub Copilot · Antigravity', 'OpenCode · Devin · Cline · Zed', 'Gemini CLI · Claude Desktop']):
        b.append(text(60, 172 + i * 24, s, 14, MUTED))
    b.append(pill(60, 256, 120, 'MCP (stdio)', BLUE_BG, BLUE))
    b.append(pill(190, 256, 70, 'Skill', GREEN_BG, GREEN))

    b.append(box(40, 330, 300, 110))
    b.append(text(60, 362, 'You, or an agent with a shell', 16, FG, 700))
    b.append(text(60, 390, 'jlcpcb-parts suggest . --qty 20', 13, MUTED, 400, 'start', MONO))
    b.append(pill(60, 402, 60, 'CLI', AMBER_BG, AMBER))

    # middle: the program
    b.append(box(430, 110, 340, 330, CARD, GREEN, 14, 2))
    b.append(text(450, 142, 'jlcpcb-parts', 17, GREEN, 700, 'start', MONO))
    b.append(text(450, 164, '8 tools · 2 prompts · 2 guides', 13, MUTED))
    rows = [('Read the design', 'KiCad 6–10 schematic, BOM CSV, variants'),
            ('Match and rank', 'tier first, then stock, then price'),
            ('Cost the order', 'price breaks + $3 per extended part'),
            ('Import to KiCad', 'symbol, footprint, 3D, pin/pad check')]
    for i, (t, d) in enumerate(rows):
        y = 186 + i * 60
        b.append(box(450, y, 300, 50, BG, LINE, 8, 1))
        b.append(text(464, y + 21, t, 14, FG, 600))
        b.append(text(464, y + 39, d, 12.5, MUTED))

    # right: what it reads and writes
    b.append(box(860, 110, 300, 96))
    b.append(text(880, 142, 'Your KiCad project', 16, FG, 700))
    b.append(text(880, 168, '.kicad_sch · .kicad_pro · BOM .csv', 13.5, MUTED))
    b.append(text(880, 188, 'libs/lcsc/ + library tables', 13.5, MUTED))

    b.append(box(860, 227, 300, 96))
    b.append(text(880, 259, 'Parts data', 16, FG, 700))
    b.append(text(880, 285, 'jlcsearch API (default)', 13.5, MUTED))
    b.append(text(880, 305, 'hosted D1 catalog · local database', 13.5, MUTED))

    b.append(box(860, 344, 300, 96))
    b.append(text(880, 376, 'kicad-lcsc-manager', 16, FG, 700))
    b.append(text(880, 402, 'the KiCad plugin’s import engine,', 13.5, MUTED))
    b.append(text(880, 422, 'run headless (EasyEDA → KiCad)', 13.5, MUTED))

    b.append(arrow(340, 205, 426, 240))
    b.append(arrow(340, 385, 426, 320))
    # reads the project (both ways: it also writes LCSC fields and libraries)
    b.append(f'<line x1="776" y1="158" x2="854" y2="158" stroke="{MUTED}" stroke-width="2" marker-start="url(#arr)" marker-end="url(#arr)"/>')
    b.append(arrow(774, 275, 856, 275))
    b.append(arrow(774, 392, 856, 392))
    # the import engine writes into the project's libraries
    b.append(f'<path d="M1160 392 C1192 392 1192 158 1164 158" fill="none" stroke="{MUTED}" stroke-width="2" marker-end="url(#arr)"/>')

    b.append(text(40, 492, 'The skill carries the selection rules; the tools carry live tier, stock and price. Tools without a skill system', 14, MUTED))
    b.append(text(40, 514, 'get the same rules as the MCP prompt pick_parts and the resource jlcpcb://guide/part-selection.', 14, MUTED))
    return svg(W, H, b, 'How jlcpcb-parts fits together: AI tools and the shell call one program that reads the KiCad design, ranks parts from live data, costs the order and imports parts into KiCad')

# ---------------------------------------------------------------- workflow
def workflow():
    W, H = 1200, 330
    b = [text(40, 48, 'From schematic to a BOM you can order', 22, FG, 700),
         text(40, 74, 'What happens when you ask “pick JLCPCB parts for this board, 20 boards”.', 15, MUTED)]
    steps = [('1', 'Analyze', 'analyze_kicad', ['Group the schematic into', 'BOM lines; honour DNP,', 'LCSC fields, variants']),
             ('2', 'Suggest', 'suggest_bom_parts', ['Match every line, rank', 'candidates: tier, stock,', 'price at your quantity']),
             ('3', 'Review', 'get_part · find_alternatives', ['Uncertain matches are', 'flagged needs_review,', 'never silently accepted']),
             ('4', 'Cost', 'estimate_assembly_cost', ['Components at the real', 'price break, plus the', 'loading fees']),
             ('5', 'Import', 'import_part_to_kicad', ['Symbol, footprint and', '3D model into the', 'project’s libraries'])]
    w, gap, x0, y0, h = 204, 25, 40, 104, 190
    for i, (n, t, tool, lines) in enumerate(steps):
        x = x0 + i * (w + gap)
        b.append(box(x, y0, w, h))
        b.append(f'<circle cx="{x + 28}" cy="{y0 + 30}" r="14" fill="{GREEN}"/>')
        b.append(text(x + 28, y0 + 35, n, 14, '#ffffff', 700, 'middle'))
        b.append(text(x + 52, y0 + 36, t, 17, FG, 700))
        b.append(text(x + 16, y0 + 66, tool, 10.5 if len(tool) > 24 else 11.5, GREEN, 600, 'start', MONO))
        for k, s in enumerate(lines):
            b.append(text(x + 16, y0 + 96 + k * 21, s, 13.5, MUTED))
        if i < len(steps) - 1:
            b.append(arrow(x + w + 3, y0 + h / 2, x + w + gap - 4, y0 + h / 2))
    return svg(W, H, b, 'The five steps: analyze the schematic, suggest parts, review uncertain matches, cost the order, import parts into KiCad')

# ---------------------------------------------------------------- tiers
def tiers():
    W, H = 1200, 430
    b = [text(40, 48, 'Why the tier matters more than the unit price', 22, FG, 700),
         text(40, 74, 'JLCPCB charges a one-time loading fee per unique extended part. On a small run it can cost more than the part itself.', 15, MUTED)]
    cards = [('basic', GREEN, GREEN_BG, '$0', 'Already loaded on the', 'pick-and-place lines.', 'Always preferred.'),
             ('preferred', BLUE, BLUE_BG, '$0 *', 'Preferred Extended.', 'Fee waived on Economic', 'PCBA only.'),
             ('extended', AMBER, AMBER_BG, '$3', 'Everything else. Charged', 'once per unique part,', 'per order.')]
    for i, (name, c, cbg, fee, l1, l2, l3) in enumerate(cards):
        x = 40 + i * 190
        b.append(box(x, 104, 174, 196))
        b.append(pill(x + 16, 120, 96, name, cbg, c))
        b.append(text(x + 16, 196, fee, 40, c, 700))
        for k, s in enumerate((l1, l2, l3)):
            b.append(text(x + 16, 228 + k * 20, s, 13, MUTED))

    # worked example: bar
    x0, y0, bw = 640, 104, 520
    b.append(box(x0, y0, bw, 196))
    b.append(text(x0 + 20, y0 + 32, 'Example board, 20 pieces', 16, FG, 700))
    b.append(text(x0 + 20, y0 + 54, '12 BOM lines: 8 basic parts, 3 extended', 13.5, MUTED))
    total, comp, fee = 51.24, 42.24, 9.00
    inner = bw - 40
    cw = inner * comp / total
    b.append(f'<rect x="{x0 + 20}" y="{y0 + 74}" width="{cw:.1f}" height="34" rx="6" fill="{GREEN}"/>')
    b.append(f'<rect x="{x0 + 20 + cw + 3:.1f}" y="{y0 + 74}" width="{inner - cw - 3:.1f}" height="34" rx="6" fill="{AMBER}"/>')
    b.append(text(x0 + 32, y0 + 96, 'components $42.24', 14, '#ffffff', 600))
    b.append(text(x0 + 20 + cw + 3 + (inner - cw - 3) / 2, y0 + 96, 'fees $9.00', 13, '#ffffff', 600, 'middle'))
    b.append(text(x0 + 20, y0 + 138, 'Three extended parts add $9.00: 18% of the order,', 13.5, FG))
    b.append(text(x0 + 20, y0 + 158, 'and the same $9.00 whether you build 5 boards or 500.', 13.5, FG))
    b.append(text(x0 + 20, y0 + 182, 'Total $51.24, $2.56 per board (PCB and assembly fee excluded).', 13, MUTED))

    b.append(text(40, 336, 'So the ranking is: tier first, then stock that covers 5× your need, then the price at the quantity you', 14, MUTED))
    b.append(text(40, 358, 'actually order. A part with no stock figure from the data source is shown as “unknown”, never as zero.', 14, MUTED))
    b.append(text(40, 394, '* On Standard PCBA a preferred part is charged like an extended one.', 13, MUTED))
    return svg(W, H, b, 'JLCPCB part tiers: basic has no fee, preferred has the fee waived on Economic PCBA, extended costs 3 dollars per unique part; in the example three extended parts add 9 dollars to a 51 dollar order')

# ---------------------------------------------------------------- icon
def icon():
    S = 512
    b = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {S} {S}" width="{S}" height="{S}">',
         f'<rect width="{S}" height="{S}" rx="112" fill="{GREEN}"/>']
    # a chip: body with pins, and a price tag check mark
    b.append('<g fill="none" stroke="#ffffff" stroke-width="22" stroke-linecap="round" stroke-linejoin="round">')
    b.append('<rect x="156" y="156" width="200" height="200" rx="26"/>')
    for i in range(3):
        p = 196 + i * 60
        b.append(f'<path d="M{p} 156V104M{p} 356V408M156 {p}H104M356 {p}H408"/>')
    b.append('<path d="M212 258l34 34 58-66"/>')
    b.append('</g></svg>\n')
    return ''.join(b)

(OUT / 'how-it-works.svg').write_text(how_it_works())
(OUT / 'workflow.svg').write_text(workflow())
(OUT / 'tiers.svg').write_text(tiers())
(OUT / 'icon.svg').write_text(icon())
print('wrote', [p.name for p in OUT.glob('*.svg')])
