import { formatGhs, type ChargeReceipt } from "@hungerbytes/core";
import { clock } from "../../lib/time";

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

/** The coupon's text, line by line, as on the C3 preview. */
export function couponLines(receipt: ChargeReceipt, counter: string) {
  const walkup = receipt.paymentMethod !== "meal_plan";
  const lines: { text: string; bold?: boolean; size?: number }[] = [
    { text: "HALLMARK COUPON", bold: true, size: 14 },
    { text: `#${receipt.ticket} · ${clock(receipt.paidAt)} · ${counter}` },
    { text: `Order ID ${receipt.orderId}`, size: 8 },
  ];
  if (receipt.studentId) lines.push({ text: `Student ID ${receipt.studentId}`, bold: true });
  if (walkup) {
    const how = receipt.paymentMethod === "cash" ? "Cash" : "Mobile money";
    lines.push({ text: `Walk-up · ${how}`, bold: true });
  }
  for (const i of receipt.items) lines.push({ text: `${i.name} ×${i.qty}`, size: 11 });
  if (walkup) lines.push({ text: `Paid ${formatGhs(receipt.totalPesewas)}`, bold: true });
  else lines.push({ text: "1 portion per item" });
  if (receipt.differenceMethod) {
    lines.push({
      text: `+ ${receipt.differenceMethod === "cash" ? "Cash" : "MoMo"} paid`,
      bold: true,
    });
  }
  return lines;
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

/** Long dish names wrap rather than run off the 80 mm paper. */
function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + 1 + word.length > max) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

const MM = 72 / 25.4;

/** A one-page PDF of the coupon, 80 mm wide like the receipt paper. */
export function couponPdf(receipt: ChargeReceipt, counter: string): Blob {
  const width = 80 * MM;
  const margin = 5 * MM;
  const rows = couponLines(receipt, counter).flatMap((l) => {
    const size = l.size ?? 10;
    return wrap(l.text, Math.floor(36 * (10 / size))).map((text) => ({ ...l, text, size }));
  });
  const height = margin * 2 + rows.reduce((h, r) => h + r.size * 1.45, 0);

  let y = height - margin;
  const ops = rows.map((r) => {
    y -= r.size * 1.45;
    const font = r.bold ? "F2" : "F1";
    return `BT /${font} ${r.size} Tf ${margin.toFixed(2)} ${(y + r.size * 0.3).toFixed(2)} Td (${pdfText(r.text)}) Tj ET`;
  });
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
