// PDF generation for Mietvertrag (rental contract) templates, using pdf-lib
// loaded from the same CDN as the Nebenkostenabrechnung letters — see
// ../billing/pdfGenerator.ts. Unlike that generator (one fixed layout with a
// handful of known fields), a contract template is an arbitrary ordered list
// of paragraphs with already-substituted text, so this renderer is a generic
// word-wrapping, paginating document layout instead of a fixed form.

const PDF_LIB_VERSION = "1.17.1";
const PDF_LIB_CDN = `https://cdn.jsdelivr.net/npm/pdf-lib@${PDF_LIB_VERSION}/dist/pdf-lib.min.js`;

let pdfLibPromise: Promise<any> | null = null;

function loadPdfLib(): Promise<any> {
  if (pdfLibPromise) return pdfLibPromise;
  const w = window as any;
  if (w.PDFLib) return Promise.resolve(w.PDFLib);
  pdfLibPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = PDF_LIB_CDN;
    script.onload = () => resolve((window as any).PDFLib);
    script.onerror = () => reject(new Error("Failed to load pdf-lib"));
    document.head.appendChild(script);
  });
  return pdfLibPromise;
}

export interface ContractParagraph {
  heading?: string | null;
  body: string;
}

export interface ContractPdfData {
  title: string;
  /** Shown in the page footer, e.g. "Mietvertrag Viehauser Berg 67, 45239 Essen". */
  footerLabel: string;
  paragraphs: ContractParagraph[];
}

function wrapLine(text: string, font: any, size: number, maxWidth: number): string[] {
  if (!text) return [""];
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    const candidate = `${current} ${word}`;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

export async function generateContractPdf(data: ContractPdfData): Promise<Uint8Array> {
  const PDFLib = await loadPdfLib();
  const { PDFDocument, StandardFonts, rgb } = PDFLib;

  const doc  = await PDFDocument.create();
  const fontR = await doc.embedFont(StandardFonts.Helvetica);
  const fontB = await doc.embedFont(StandardFonts.HelveticaBold);

  const PAGE_W = 595.28, PAGE_H = 841.89; // A4
  const L = 57, R = PAGE_W - 57;
  const TOP = PAGE_H - 56;
  const BOTTOM = 64; // leave room for the footer
  const maxWidth = R - L;

  const black = rgb(0.1, 0.1, 0.12);
  const gray  = rgb(0.45, 0.45, 0.48);

  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = TOP;

  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = TOP;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < BOTTOM) newPage();
  };

  // ── Title ────────────────────────────────────────────────────────────────
  const titleSize = 16;
  const titleWidth = fontB.widthOfTextAtSize(data.title, titleSize);
  page.drawText(data.title, { x: (PAGE_W - titleWidth) / 2, y, font: fontB, size: titleSize, color: black });
  y -= titleSize + 20;

  // ── Paragraphs ───────────────────────────────────────────────────────────
  const headingSize = 10.5, bodySize = 9.5, lineH = 13.5;

  for (const para of data.paragraphs) {
    if (para.heading) {
      ensureSpace(headingSize + lineH);
      page.drawText(para.heading, { x: L, y, font: fontB, size: headingSize, color: black });
      y -= headingSize + 8;
    }

    const rawLines = (para.body ?? "").split("\n");
    for (const rawLine of rawLines) {
      if (rawLine.trim() === "") {
        ensureSpace(lineH);
        y -= lineH;
        continue;
      }
      const wrapped = wrapLine(rawLine, fontR, bodySize, maxWidth);
      for (const line of wrapped) {
        ensureSpace(lineH);
        page.drawText(line, { x: L, y, font: fontR, size: bodySize, color: black });
        y -= lineH;
      }
    }
    y -= 10; // spacing between paragraphs
  }

  // ── Footer on every page ─────────────────────────────────────────────────
  const pages = doc.getPages();
  const total = pages.length;
  pages.forEach((p: any, i: number) => {
    p.drawText(`Seite ${i + 1} von ${total}`, { x: L, y: 36, font: fontR, size: 8, color: gray });
    p.drawText(data.footerLabel, { x: L, y: 24, font: fontR, size: 8, color: gray });
  });

  return doc.save();
}
