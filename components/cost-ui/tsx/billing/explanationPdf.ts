import { loadPdfLib } from "./pdfGenerator";
import type { ExplainedLine, NkExplanation } from "../../lib/nebenkostenExplain";
import {
  comparisonLabel, eur, glossary, howTexts, originTexts, periodText, prepaymentRows, resultRows,
  shareAndAmount, stepTexts, subtitle, summaryTexts, toPdfText,
} from "../../lib/nebenkostenExplainText";
import type { LabelledValue, Texts } from "../../lib/nebenkostenExplainText";

const LEFT = 57;
const RIGHT = 540;
const TOP = 785;
const BOTTOM = 64;
const PAD = 12;

type TextStyle = { size?: number; bold?: boolean; muted?: boolean; warn?: boolean; marker?: string; gap?: number };

/** The same content as the on-screen explanation, with every cost expanded. */
export async function generateExplanationPdf(model: NkExplanation, texts: Texts): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await loadPdfLib();
  const { t, locale } = texts;
  const doc     = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold    = await doc.embedFont(StandardFonts.HelveticaBold);

  const black = rgb(0.1, 0.1, 0.12);
  const muted = rgb(0.42, 0.42, 0.46);
  const warn  = rgb(0.7, 0.33, 0.04);
  const rule  = rgb(0.86, 0.86, 0.88);
  const panel = rgb(0.955, 0.955, 0.965);
  const blue  = rgb(0.145, 0.388, 0.922);
  const gray  = rgb(0.63, 0.63, 0.67);

  const title = toPdfText(t("title", { year: model.year }));
  doc.setTitle(title);
  doc.setLanguage(locale);

  let page = doc.addPage([595.28, 841.89]);
  let y = TOP;

  const ensure = (height: number) => {
    if (y - height >= BOTTOM) return;
    page = doc.addPage([595.28, 841.89]);
    y = TOP;
  };

  const fontOf = (s: TextStyle) => s.bold ? bold : regular;
  const leading = (s: TextStyle) => (s.size ?? 10) * 1.42;

  const wrap = (text: string, s: TextStyle, width: number): string[] => {
    const font = fontOf(s), size = s.size ?? 10;
    const lines: string[] = [];
    let current = "";
    for (const word of toPdfText(text).split(" ")) {
      const next = current ? `${current} ${word}` : word;
      if (current && font.widthOfTextAtSize(next, size) > width) { lines.push(current); current = word; }
      else current = next;
    }
    return [...lines, current];
  };

  const draw = (text: string, x: number, s: TextStyle) =>
    page.drawText(text, {
      x, y: y - (s.size ?? 10), font: fontOf(s), size: s.size ?? 10,
      color: s.warn ? warn : s.muted ? muted : black,
    });

  const paragraph = (text: string, s: TextStyle = {}, x = LEFT, width = RIGHT - LEFT) => {
    const indent = s.marker ? 16 : 0;
    wrap(text, s, width - indent).forEach((line, i) => {
      ensure(leading(s));
      if (i === 0 && s.marker) draw(s.marker, x, s);
      draw(line, x + indent, s);
      y -= leading(s);
    });
    y -= s.gap ?? 0;
  };

  const box = (items: { text: string; style: TextStyle }[]) => {
    const width  = RIGHT - LEFT - 2 * PAD;
    const height = 2 * PAD + items.reduce((h, { text, style }) =>
      h + wrap(text, style, width - (style.marker ? 16 : 0)).length * leading(style) + (style.gap ?? 0), 0);
    ensure(height);
    page.drawRectangle({ x: LEFT, y: y - height, width: RIGHT - LEFT, height, color: panel });
    const end = y - height;
    y -= PAD;
    items.forEach(({ text, style }) => paragraph(text, style, LEFT + PAD, width));
    y = end - 10;
  };

  const heading = (text: string, keep = 60) => {
    ensure(34 + keep);
    y -= 14;
    paragraph(text, { size: 13, bold: true, gap: 4 });
  };

  const row = ({ label, value, strong }: LabelledValue, x = LEFT, right = RIGHT, line = !strong) => {
    const s: TextStyle = { bold: strong };
    const shown = toPdfText(value);
    const valueWidth = fontOf(s).widthOfTextAtSize(shown, 10);
    const labels = wrap(label, s, right - x - valueWidth - 14);
    ensure(labels.length * leading(s) + 6);
    y -= 3;
    draw(shown, right - valueWidth, s);
    labels.forEach(l => { draw(l, x, s); y -= leading(s); });
    if (line) page.drawLine({ start: { x, y }, end: { x: right, y }, thickness: 0.5, color: rule });
    y -= 3;
  };

  const comparison = (line: ExplainedLine, total: number) => {
    if (!line.comparison) return;
    const { rows, combined, unassigned } = line.comparison;
    ensure(Math.min(rows.length * 29 + 40 + (combined ? 16 : 0) + (Math.abs(unassigned) > 1 ? 36 : 0) + (line.prorated ? 14 : 0), 420));
    paragraph(t("compare.title"), { bold: true, gap: 2 });
    if (combined) paragraph(t("compare.privacy"), { size: 9, muted: true, gap: 2 });
    for (const r of rows) {
      const { name, detail } = comparisonLabel(r, line.basis, texts);
      ensure(30);
      row({ label: name + detail, value: shareAndAmount(r.percent, r.amount), strong: r.kind === "own" }, LEFT, RIGHT, false);
      const width = (RIGHT - LEFT) * Math.min(100, Math.max(0, r.percent)) / 100;
      page.drawRectangle({ x: LEFT, y: y - 3, width: RIGHT - LEFT, height: 5, color: panel });
      if (width > 0) page.drawRectangle({ x: LEFT, y: y - 3, width, height: 5, color: r.kind === "own" ? blue : gray });
      y -= 8;
    }
    if (unassigned > 1) {
      row({ label: t("compare.unassigned"), value: shareAndAmount(unassigned / total * 100, unassigned) }, LEFT, RIGHT, false);
      paragraph(t("compare.unassignedHint"), { size: 9, muted: true });
    }
    if (unassigned < -1) paragraph(t("compare.tooMuch", { amount: eur(-unassigned) }), { size: 9, warn: true });
    row({ label: t("compare.total"), value: eur(total), strong: true });
    if (line.prorated) paragraph(t("compare.fullYear"), { size: 9, muted: true });
  };

  const costLine = (line: ExplainedLine) => {
    ensure(170);
    page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 0.8, color: rule });
    y -= 5;
    row({ label: line.name, value: line.basis === "missing" ? "—" : eur(line.share), strong: true });
    paragraph(t(`short.${line.basis}`, { schluessel: line.schluessel }), { size: 9, muted: true, gap: 5 });
    originTexts(line, model.year, texts).forEach(s => paragraph(s));
    paragraph(t(`why.${line.basis}`, { schluessel: line.schluessel }), { gap: 7 });
    const steps = stepTexts(line, model, texts);
    if (steps.length > 0) {
      box([
        { text: t("steps.title"), style: { bold: true, gap: 2 } },
        ...steps.map((text, i) => ({ text, style: { marker: `${i + 1}.`, gap: 1 } })),
        { text: t("steps.result", { share: eur(line.share) }), style: { bold: true } },
      ]);
    }
    if (line.total != null) comparison(line, line.total);
    y -= 12;
  };

  paragraph(t("title", { year: model.year }), { size: 18, bold: true, gap: 2 });
  paragraph(subtitle(model), { muted: true });
  paragraph(t("pdf.created", { date: new Date().toLocaleDateString(locale, { dateStyle: "long" }) }), { size: 9, muted: true, gap: 12 });

  const summary = summaryTexts(model, texts);
  box([
    ...(model.provisional ? [{ text: t("provisional"), style: { bold: true, warn: true, gap: 3 } }] : []),
    ...summary.before.map(text => ({ text, style: { gap: 2 } })),
    { text: summary.headline, style: { size: 13, bold: true } },
    ...summary.after.map(text => ({ text, style: {} })),
  ]);

  heading(t("how.title"));
  howTexts(texts).forEach((s, i) => paragraph(s, { marker: `${i + 1}.`, gap: 1 }));
  paragraph(periodText(model, texts));
  if (t("how.numbers")) paragraph(t("how.numbers"), { size: 9, muted: true });

  heading(t("lines.title"), 170);
  model.lines.forEach(costLine);
  row({ label: t("lines.sum"), value: eur(model.totalShare), strong: true });

  const payments = prepaymentRows(model, texts);
  const half = Math.ceil(payments.length / 2);
  const middle = (LEFT + RIGHT) / 2;
  heading(t("paid.title"), half * 21 + 40);
  paragraph(t("paid.hint"), { muted: true, gap: 2 });
  for (let i = 0; i < half; i++) {
    ensure(21);
    const start = y;
    row(payments[i], LEFT, middle - 14);
    const end = y;
    if (payments[half + i]) { y = start; row(payments[half + i], middle + 14, RIGHT); }
    y = Math.min(y, end);
  }
  row({ label: t("paid.sum"), value: eur(model.prepaymentTotal), strong: true });

  const results = resultRows(model, texts);
  heading(t("result.title"), results.length * 21);
  results.forEach(r => row(r));

  heading(t("glossary.title"));
  for (const { term, text } of glossary(texts)) {
    ensure(34);
    paragraph(term, { bold: true });
    paragraph(text, { muted: true, gap: 5 });
  }
  y -= 4;
  paragraph(t("rounding"), { size: 9, muted: true });

  const pages = doc.getPages();
  const footer = wrap(`${title} · ${subtitle(model)}`, { size: 8 }, 390)[0];
  pages.forEach((p: any, i: number) => {
    const number = toPdfText(t("pdf.page", { page: i + 1, pages: pages.length }));
    p.drawText(footer, { x: LEFT, y: 36, font: regular, size: 8, color: muted });
    p.drawText(number, { x: RIGHT - regular.widthOfTextAtSize(number, 8), y: 36, font: regular, size: 8, color: muted });
  });

  return doc.save();
}
