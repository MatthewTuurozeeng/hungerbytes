import type { ChargeReceipt } from "@hungerbytes/core";
import { clock } from "../../lib/time";
import { amount } from "./Coupon";

/**
 * Where the coupon goes: the receipt printer, or a PDF download (for the demo,
 * so nothing reaches a real printer). Chosen on C1 and remembered on this
 * machine; logging out keeps it.
 */
export type CouponOutput = "printer" | "pdf";
const OUTPUT_KEY = "hb_coupon_output";

export function couponOutput(): CouponOutput {
  try {
    return localStorage.getItem(OUTPUT_KEY) === "pdf" ? "pdf" : "printer";
  } catch {
    return "printer";
  }
}

export function setCouponOutput(o: CouponOutput) {
  localStorage.setItem(OUTPUT_KEY, o);
}

/**
 * The built-in PDF fonts only cover Latin-1, so "GH₵" becomes "GHS", "·" and
 * "×" stay (both are in WinAnsi) and anything else outside it becomes "?".
 */
function pdfText(s: string): string {
  const latin = s.replace(/GH₵/g, "GHS").replace(/−/g, "-").normalize("NFKD").replace(/[̀-ͯ]/g, "");
  let out = "";
  for (const ch of latin) {
    const c = ch.charCodeAt(0);
    if (ch === "(" || ch === ")" || ch === "\\") out += `\\${ch}`;
    else if (c >= 0x20 && c < 0x7f) out += ch;
    else if (c >= 0xa0 && c <= 0xff) out += `\\${c.toString(8).padStart(3, "0")}`;
    else out += "?";
  }
  return out;
}

/** Helvetica and Helvetica-Bold glyph widths (per 1000), for characters 32 to 126. */
const REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
  611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
  278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/** How wide the text comes out, in points. */
function textWidth(text: string, size: number, bold = false): number {
  // Count each escaped character ("\267", "\(") as the one glyph it draws.
  const glyphs = pdfText(text).match(/\\\d{3}|\\.|./g) ?? [];
  const units = glyphs.reduce((sum, g) => {
    if (g === "\\267") return sum + 278; // "·"
    if (g.length === 4) return sum + 600;
    return sum + (bold ? BOLD : REGULAR)[g.charCodeAt(g.length - 1) - 32]!;
  }, 0);
  return (units * size) / 1000;
}

/** Long names wrap rather than run out of their space; a word too long for it is split. */
function wrap(text: string, size: number, bold: boolean, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const longer = line ? `${line} ${word}` : word;
    if (textWidth(longer, size, bold) <= max) {
      line = longer;
      continue;
    }
    if (line) out.push(line);
    line = "";
    for (const ch of word) {
      if (line && textWidth(line + ch, size, bold) > max) {
        out.push(line);
        line = "";
      }
      line += ch;
    }
  }
  if (line) out.push(line);
  return out;
}

const MM = 72 / 25.4;
const MARGIN = 4 * MM;
/** The receipt paper's width less the margins: the widest the content gets. */
const MAX_CONTENT = 80 * MM - MARGIN * 2;
const TABLE_SIZE = 9;
const PAD_X = 5;
const PAD_Y = 3;
const GAP = 6;
const LEADING = 1.35;

type Line = { text: string; size: number; bold: boolean };

/** The lines above and below the table, as on the C3 preview. */
function couponText(receipt: ChargeReceipt, counter: string) {
  const above: Line[] = [
    { text: "HALLMARK COUPON", bold: true, size: 14 },
    { text: `#${receipt.ticket} · ${clock(receipt.paidAt)} · ${counter}`, bold: false, size: 9 },
    { text: `Order ID ${receipt.orderId}`, bold: false, size: 8 },
  ];
  if (receipt.studentId) {
    above.push({ text: `Student ID ${receipt.studentId}`, bold: true, size: 9 });
  }
  if (receipt.paymentMethod !== "meal_plan") {
    const how = receipt.paymentMethod === "cash" ? "Cash" : "Mobile money";
    above.push({ text: `Walk-up · ${how}`, bold: true, size: 10 });
  }
  const below: Line[] = [];
  if (receipt.differenceMethod) {
    const how = receipt.differenceMethod === "cash" ? "Cash" : "MoMo";
    below.push({ text: `+ ${how} paid`, bold: true, size: 9 });
  }
  const fit = (l: Line) =>
    wrap(l.text, l.size, l.bold, MAX_CONTENT).map((text) => ({ ...l, text }));
  return { above: above.flatMap(fit), below: below.flatMap(fit) };
}

/** A one-page PDF of the coupon: all centred, the page just big enough to hold it. */
export function couponPdf(receipt: ChargeReceipt, counter: string): Blob {
  const { above, below } = couponText(receipt, counter);

  // The table: a row is its cells; the Total label spans Item and Qty.
  const head = ["Item", "Qty", "Amount (GH₵)"];
  const body = receipt.items.map((i) => [i.name, String(i.qty), amount(i.pricePesewas * i.qty)]);
  const total = amount(receipt.totalPesewas);
  const colWidth = (col: number, max = Infinity) =>
    Math.min(
      max,
      Math.max(
        textWidth(head[col]!, TABLE_SIZE, true),
        ...body.map((r) => textWidth(r[col]!, TABLE_SIZE)),
        col === 2 ? textWidth(total, TABLE_SIZE, true) : 0,
      ) +
        PAD_X * 2,
    );
  const qtyWidth = colWidth(1);
  const amountWidth = colWidth(2);
  const itemWidth = colWidth(0, MAX_CONTENT - qtyWidth - amountWidth);
  const table = [
    { cells: head, widths: [itemWidth, qtyWidth, amountWidth], bold: true },
    ...body.map((cells) => ({ cells, widths: [itemWidth, qtyWidth, amountWidth], bold: false })),
    { cells: ["Total", total], widths: [itemWidth + qtyWidth, amountWidth], bold: true },
  ].map((row) => {
    const cells = row.cells.map((text, i) =>
      wrap(text, TABLE_SIZE, row.bold, row.widths[i]! - PAD_X * 2 + 0.01),
    );
    const lines = Math.max(...cells.map((c) => c.length));
    return { ...row, cells, height: lines * TABLE_SIZE * LEADING + PAD_Y * 2 };
  });
  const tableWidth = itemWidth + qtyWidth + amountWidth;

  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
  const linesHeight = (ls: Line[]) => sum(ls.map((l) => l.size * LEADING));
  const width =
    Math.max(tableWidth, ...[...above, ...below].map((l) => textWidth(l.text, l.size, l.bold))) +
    MARGIN * 2;
  const height =
    MARGIN * 2 +
    linesHeight(above) +
    GAP +
    sum(table.map((r) => r.height)) +
    (below.length ? GAP + linesHeight(below) : 0);

  const ops: string[] = ["0.5 w"];
  let y = height - MARGIN;
  /** One line of text centred on `cx`, its line box starting at `top`. */
  const centred = (l: Line, cx: number, top: number) => {
    const x = cx - textWidth(l.text, l.size, l.bold) / 2;
    const baseline = top - l.size * (LEADING / 2 + 0.36);
    ops.push(
      `BT /${l.bold ? "F2" : "F1"} ${l.size} Tf ${x.toFixed(2)} ${baseline.toFixed(2)} Td (${pdfText(l.text)}) Tj ET`,
    );
  };
  const writeLines = (ls: Line[]) => {
    for (const l of ls) {
      centred(l, width / 2, y);
      y -= l.size * LEADING;
    }
  };

  writeLines(above);
  y -= GAP;
  for (const row of table) {
    let x = (width - tableWidth) / 2;
    row.cells.forEach((lines, i) => {
      const w = row.widths[i]!;
      ops.push(
        `${x.toFixed(2)} ${(y - row.height).toFixed(2)} ${w.toFixed(2)} ${row.height.toFixed(2)} re S`,
      );
      // Short cells sit in the middle of a row made taller by a wrapped name.
      let top = y - (row.height - lines.length * TABLE_SIZE * LEADING) / 2;
      for (const text of lines) {
        centred({ text, size: TABLE_SIZE, bold: row.bold }, x + w / 2, top);
        top -= TABLE_SIZE * LEADING;
      }
      x += w;
    });
    y -= row.height;
  }
  y -= GAP;
  writeLines(below);
  const stream = ops.join("\n");

  const font = (name: string) =>
    `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width.toFixed(2)} ${height.toFixed(2)}] ` +
      "/Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    font("Helvetica"),
    font("Helvetica-Bold"),
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];

  // Everything above is ASCII, so string lengths are byte offsets.
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([pdf], { type: "application/pdf" });
}

/** Download the coupon as coupon-<ticket>.pdf. */
export function downloadCouponPdf(receipt: ChargeReceipt, counter: string) {
  const url = URL.createObjectURL(couponPdf(receipt, counter));
  const a = document.createElement("a");
  a.href = url;
  a.download = `coupon-${receipt.ticket}.pdf`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
