"use client";

import jsPDF from "jspdf";
import html2canvas from "html2canvas-pro";
import { trackAnalyticsEvent } from "./analytics-client";
import type { CV } from "./cv-types";
import { translate, type Locale } from "./i18n";
import { buildLetterModel } from "./letter";
import { sanitizeFileName } from "./utils";
import {
  contactHref,
  contactItems,
  dateRange,
  linkLabel,
  normalizeUrl,
  resolveStrengths,
  splitSkills,
} from "@/components/templates/shared";

interface DownloadOptions {
  fileName?: string;
  scale?: number;
}

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;

export async function downloadCVAsPdf(
  element: HTMLElement,
  options: DownloadOptions = {},
): Promise<void> {
  const { fileName = "cv", scale = 2 } = options;

  const canvas = await html2canvas(element, {
    scale,
    useCORS: true,
    backgroundColor: "#ffffff",
    logging: false,
    windowWidth: A4_WIDTH_PX,
    windowHeight: Math.max(element.scrollHeight, A4_HEIGHT_PX),
  });

  const pageWidthPx = A4_WIDTH_PX * scale;

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  // Split the tall capture into A4 pages, reserving a top+bottom margin at every
  // internal page break so multi-page PDFs don't jam content against the page
  // edges. Both the image slices and the link annotations below share this same
  // page layout, so clickable regions stay aligned across pages.
  // Measured on the live element (same layout html2canvas just captured), so
  // page breaks land between lines instead of slicing through them.
  let spans: Span[] = [];
  try {
    spans = measureUnbreakable(element);
  } catch (err) {
    console.error("PDF page-break measuring failed", err);
  }
  const bands = computePageBands(canvas.height / scale, spans);
  const MM_PER_PX_Y = A4_HEIGHT_MM / A4_HEIGHT_PX;

  for (let i = 0; i < bands.length; i++) {
    if (i > 0) pdf.addPage();
    const band = bands[i];
    const srcTopPx = Math.round(band.srcTop * scale);
    const srcEndPx = Math.min(
      canvas.height,
      Math.round((band.srcTop + band.srcH) * scale),
    );
    const srcHeightPx = srcEndPx - srcTopPx;
    if (srcHeightPx <= 0) continue;

    const sliceCanvas = document.createElement("canvas");
    sliceCanvas.width = pageWidthPx;
    sliceCanvas.height = srcHeightPx;
    const ctx = sliceCanvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    ctx.drawImage(
      canvas,
      0,
      srcTopPx,
      pageWidthPx,
      srcHeightPx,
      0,
      0,
      pageWidthPx,
      srcHeightPx,
    );

    const imgData = sliceCanvas.toDataURL("image/jpeg", 0.95);
    const destHeightMm = (srcHeightPx / scale) * MM_PER_PX_Y;
    pdf.addImage(
      imgData,
      "JPEG",
      0,
      band.destTopMm,
      A4_WIDTH_MM,
      destHeightMm,
      undefined,
      "FAST",
    );
  }

  // The pages are flattened bitmaps, so hyperlinks are baked-in pixels. Overlay
  // invisible, clickable link annotations on top of them by mapping each marked
  // element's on-screen box into PDF millimetres. Never let this break the save.
  try {
    addLinkAnnotations(pdf, element, bands);
  } catch (err) {
    console.error("PDF link annotations failed", err);
  }

  pdf.save(`${sanitizeFileName(fileName)}.pdf`);
  void trackAnalyticsEvent("download");
}

// One rendered A4 page: a horizontal band of the capture (measured in unscaled
// CSS px) drawn at `destTopMm` from the page top. PAGE_BREAK_MARGIN_PX of
// whitespace is reserved on each side of every internal break — matching the
// templates' own 40px (p-10) outer padding — while the document's very top and
// very bottom keep the padding the template already bakes in.
const PAGE_BREAK_MARGIN_PX = 40;

interface PageBand {
  srcTop: number;
  srcH: number;
  destTopMm: number;
}

// A vertical range (CSS px from the page top) that a page break must not cut.
type Span = [top: number, bottom: number];

// Collects what must stay whole on one page: every rendered line of text,
// images/icons, small boxed elements (chips, badges, underlined headings), and
// each section heading together with the first line that follows it — so a
// heading is never left alone at the bottom of a page.
function measureUnbreakable(element: HTMLElement): Span[] {
  const origin = element.getBoundingClientRect().top;
  const spans: Span[] = [];
  const lines: DOMRect[] = [];
  const add = (r: DOMRect) => {
    if (r.width > 0 && r.height > 0)
      spans.push([r.top - origin, r.bottom - origin]);
  };

  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.trim()) continue;
    range.selectNodeContents(n);
    for (const r of Array.from(range.getClientRects())) {
      add(r);
      lines.push(r);
    }
  }

  element.querySelectorAll("img, svg").forEach((el) =>
    add(el.getBoundingClientRect()),
  );
  element.querySelectorAll<HTMLElement>("*").forEach((el) => {
    const r = el.getBoundingClientRect();
    // Large panels (sidebars, header bands) may be split; small boxes not.
    if (r.height > 64) return;
    const cs = getComputedStyle(el);
    const boxed =
      cs.backgroundColor !== "rgba(0, 0, 0, 0)" ||
      parseFloat(cs.borderTopWidth) > 0 ||
      parseFloat(cs.borderBottomWidth) > 0;
    if (boxed) add(r);
  });

  // Every template renders its section titles as <h2>.
  element.querySelectorAll("h2").forEach((h) => {
    const hr = h.getBoundingClientRect();
    let next: DOMRect | null = null;
    for (const l of lines) {
      const below = l.top >= hr.bottom - 1;
      const sameColumn = l.left < hr.right && l.right > hr.left;
      if (below && sameColumn && (!next || l.top < next.top)) next = l;
    }
    spans.push([hr.top - origin, (next ?? hr).bottom - origin]);
  });

  return spans;
}

// The lowest break at or above `ideal` (but not above `floor`) that cuts no
// span. Falls back to `ideal` when the content offers no gap, e.g. one
// enormous element.
function safeBreak(ideal: number, floor: number, spans: Span[]): number {
  const cuts = (y: number) => spans.some(([t, b]) => t < y - 0.5 && b > y + 0.5);
  if (!cuts(ideal)) return ideal;
  const candidates = spans
    .map(([, b]) => b + 1)
    .filter((y) => y <= ideal && y >= floor)
    .sort((a, b) => b - a);
  for (const y of candidates) if (!cuts(y)) return y;
  return ideal;
}

function computePageBands(
  contentHeightCss: number,
  spans: Span[] = [],
): PageBand[] {
  const MM_PER_PX_Y = A4_HEIGHT_MM / A4_HEIGHT_PX;
  const bands: PageBand[] = [];
  let srcTop = 0;
  let pageIndex = 0;
  while (srcTop < contentHeightCss - 0.5 || bands.length === 0) {
    const topMargin = pageIndex === 0 ? 0 : PAGE_BREAK_MARGIN_PX;
    const remaining = contentHeightCss - srcTop;
    const maxWithoutBottom = A4_HEIGHT_PX - topMargin;
    const maxWithBottom = A4_HEIGHT_PX - topMargin - PAGE_BREAK_MARGIN_PX;
    let srcH: number;
    let isLast: boolean;
    if (remaining <= maxWithoutBottom) {
      srcH = remaining;
      isLast = true;
    } else {
      const ideal = srcTop + Math.max(maxWithBottom, 1);
      // Never give up more than ~45% of a page to find a clean break.
      const floor = srcTop + maxWithBottom * 0.55;
      srcH = safeBreak(ideal, floor, spans) - srcTop;
      isLast = false;
    }
    bands.push({ srcTop, srcH, destTopMm: topMargin * MM_PER_PX_Y });
    srcTop += srcH;
    pageIndex++;
    if (isLast || pageIndex > 200) break;
  }
  return bands;
}

// Reads elements carrying a `data-pdf-link` marker (added by the PdfLink
// component in the templates) and draws a jsPDF link annotation over each one,
// mapping the element's on-screen box into the paginated PDF via `bands`.
function addLinkAnnotations(
  pdf: jsPDF,
  element: HTMLElement,
  bands: PageBand[],
): void {
  const MM_PER_PX_X = A4_WIDTH_MM / A4_WIDTH_PX;
  const MM_PER_PX_Y = A4_HEIGHT_MM / A4_HEIGHT_PX;
  const container = element.getBoundingClientRect();
  const nodes = element.querySelectorAll<HTMLElement>("[data-pdf-link]");

  nodes.forEach((node) => {
    const url = node.getAttribute("data-pdf-link");
    if (!url) return;
    // getClientRects() yields one box per line, so a wrapped link stays
    // clickable across every line it spans instead of one loose bounding box.
    const rects = node.getClientRects();
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (r.width <= 0 || r.height <= 0) continue;
      const relLeft = r.left - container.left;
      const relTop = r.top - container.top;
      const bandIndex = bands.findIndex(
        (b) => relTop >= b.srcTop && relTop < b.srcTop + b.srcH,
      );
      if (bandIndex < 0) continue;
      const band = bands[bandIndex];

      const x = relLeft * MM_PER_PX_X;
      const y = band.destTopMm + (relTop - band.srcTop) * MM_PER_PX_Y;
      const w = r.width * MM_PER_PX_X;
      let h = r.height * MM_PER_PX_Y;
      const bandBottomMm = band.destTopMm + band.srcH * MM_PER_PX_Y;
      if (y + h > bandBottomMm) h = bandBottomMm - y;

      pdf.setPage(bandIndex + 1);
      pdf.link(x, y, w, h, { url });
    }
  });
}

// ---------------------------------------------------------------------------
// Shared text-PDF helpers (used by the cover letter export below).
// ---------------------------------------------------------------------------

const MARGIN_MM = 18;
const CONTENT_WIDTH_MM = A4_WIDTH_MM - MARGIN_MM * 2;
const PAGE_BOTTOM_MM = A4_HEIGHT_MM - MARGIN_MM;

interface TextCtx {
  doc: jsPDF;
  y: number;
}

function ensureSpace(ctx: TextCtx, needed: number): void {
  if (ctx.y + needed > PAGE_BOTTOM_MM) {
    ctx.doc.addPage();
    ctx.y = MARGIN_MM;
  }
}

// ---------------------------------------------------------------------------
// Cover letter (sollicitatiebrief) — text-based PDF in the standard business
// letter layout (see lib/letter.ts), with the signature image when present.
// ---------------------------------------------------------------------------

const LETTER_MARGIN_MM = 25;
const LETTER_WIDTH_MM = A4_WIDTH_MM - LETTER_MARGIN_MM * 2;
const LETTER_BOTTOM_MM = A4_HEIGHT_MM - LETTER_MARGIN_MM;
const LETTER_LINE_MM = 5.4;

export async function downloadCoverLetterAsPdf(
  cv: CV,
  lang: Locale,
  options: { fileName?: string } = {},
): Promise<void> {
  const { fileName = "Brief" } = options;
  if (!cv.coverLetter) return;
  buildCoverLetterPdf(cv, lang).save(`${sanitizeFileName(fileName)}.pdf`);
  void trackAnalyticsEvent("download");
}

export function buildCoverLetterPdf(cv: CV, lang: Locale): jsPDF {
  const m = buildLetterModel(cv, lang);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });
  let y = LETTER_MARGIN_MM + 4;
  const x = LETTER_MARGIN_MM;

  const need = (h: number) => {
    if (y + h > LETTER_BOTTOM_MM) {
      doc.addPage();
      y = LETTER_MARGIN_MM + 4;
    }
  };
  const style = (
    size: number,
    weight: "normal" | "bold" = "normal",
    color: [number, number, number] = [26, 26, 26],
  ) => {
    doc.setFont("times", weight);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const lines = (items: string[], gapAfter: number) => {
    for (const line of items) {
      for (const ln of doc.splitTextToSize(line, LETTER_WIDTH_MM) as string[]) {
        need(LETTER_LINE_MM);
        doc.text(ln, x, y);
        y += LETTER_LINE_MM;
      }
    }
    if (items.length > 0) y += gapAfter;
  };

  // Sender
  if (m.senderName) {
    style(13.5, "bold");
    doc.text(m.senderName, x, y);
    y += 6;
  }
  style(10.5, "normal", [58, 58, 58]);
  for (const line of m.senderLines) {
    doc.text(line, x, y);
    y += 4.8;
  }
  if (m.senderName || m.senderLines.length > 0) y += 7;

  style(11);
  const recipient = () => lines(m.recipientLines, 6);
  const date = () => lines(m.date ? [m.date] : [], 6);
  if (m.dateFirst) {
    date();
    recipient();
  } else {
    recipient();
    date();
  }

  // Subject ("Betreft:" in bold, wrapped text hanging after the label)
  if (m.subject) {
    style(11, "bold");
    doc.text(m.subjectLabel, x, y);
    const labelW = doc.getTextWidth(m.subjectLabel) + 1.6;
    style(11);
    const subj = doc.splitTextToSize(
      m.subject,
      LETTER_WIDTH_MM - labelW,
    ) as string[];
    subj.forEach((ln, i) => {
      if (i > 0) need(LETTER_LINE_MM);
      doc.text(ln, x + labelW, y);
      y += LETTER_LINE_MM;
    });
    y += 5;
  }

  style(11);
  lines([m.salutation], 3.5);

  for (const para of m.paragraphs) {
    lines(para.split("\n"), 3.5);
  }

  // Closing, signature, name — kept together on one page.
  const SIG_BOX_MM = 18;
  need(LETTER_LINE_MM * 2 + SIG_BOX_MM + 4);
  y += 1;
  doc.text(m.signoff, x, y);
  y += 2;
  if (m.signature) {
    try {
      const props = doc.getImageProperties(m.signature);
      const maxW = 62;
      const maxH = SIG_BOX_MM - 2;
      const k = Math.min(maxW / props.width, maxH / props.height);
      const w = props.width * k;
      const h = props.height * k;
      doc.addImage(m.signature, "PNG", x, y + (SIG_BOX_MM - h) / 2, w, h);
    } catch (err) {
      console.error("Signature could not be embedded", err);
    }
  }
  y += SIG_BOX_MM + 4;
  if (m.signerName) {
    style(11, "bold");
    doc.text(m.signerName, x, y);
    y += LETTER_LINE_MM;
  }

  y += 8;
  need(LETTER_LINE_MM);
  style(9.5, "normal", [100, 100, 100]);
  doc.text(m.attachment, x, y);

  return doc;
}

// ---------------------------------------------------------------------------
// ATS-friendly CV — a single-column, plain-text PDF. Unlike downloadCVAsPdf
// (which rasterises the styled preview to an image that scanners cannot read),
// this emits real, selectable text that applicant tracking systems can parse.
// ---------------------------------------------------------------------------

function atsBody(
  ctx: TextCtx,
  text: string,
  opts: {
    size?: number;
    style?: "normal" | "bold" | "italic";
    color?: [number, number, number];
    indent?: number;
    gapAfter?: number;
  } = {},
): void {
  const size = opts.size ?? 10;
  const indent = opts.indent ?? 0;
  ctx.doc.setFont("helvetica", opts.style ?? "normal");
  ctx.doc.setFontSize(size);
  const [r, g, b] = opts.color ?? [30, 30, 30];
  ctx.doc.setTextColor(r, g, b);
  const lineH = size * 0.3528 * 1.25;
  const lines = ctx.doc.splitTextToSize(
    text,
    CONTENT_WIDTH_MM - indent,
  ) as string[];
  for (const ln of lines) {
    ensureSpace(ctx, lineH);
    ctx.doc.text(ln, MARGIN_MM + indent, ctx.y);
    ctx.y += lineH;
  }
  if (opts.gapAfter) ctx.y += opts.gapAfter;
}

function atsSectionHeading(ctx: TextCtx, text: string): void {
  ctx.y += 3.5;
  ensureSpace(ctx, 9);
  ctx.doc.setFont("helvetica", "bold");
  ctx.doc.setFontSize(11);
  ctx.doc.setTextColor(20, 20, 20);
  ctx.doc.text(text.toUpperCase(), MARGIN_MM, ctx.y);
  ctx.y += 1.6;
  ctx.doc.setDrawColor(170, 170, 170);
  ctx.doc.setLineWidth(0.3);
  ctx.doc.line(MARGIN_MM, ctx.y, A4_WIDTH_MM - MARGIN_MM, ctx.y);
  ctx.y += 4;
}

function atsBulletLine(ctx: TextCtx, text: string): void {
  const size = 10;
  const lineH = size * 0.3528 * 1.25;
  ctx.doc.setFont("helvetica", "normal");
  ctx.doc.setFontSize(size);
  ctx.doc.setTextColor(30, 30, 30);
  const lines = ctx.doc.splitTextToSize(text, CONTENT_WIDTH_MM - 6) as string[];
  lines.forEach((ln, i) => {
    ensureSpace(ctx, lineH);
    if (i === 0) ctx.doc.text("-", MARGIN_MM + 1.5, ctx.y);
    ctx.doc.text(ln, MARGIN_MM + 6, ctx.y);
    ctx.y += lineH;
  });
}

// Renders `text` as a real clickable link (a PDF link annotation) instead of
// plain text, so it works in every viewer — not only ones that guess URLs.
function atsLink(
  ctx: TextCtx,
  text: string,
  url: string,
  opts: { size?: number; color?: [number, number, number] } = {},
): void {
  const size = opts.size ?? 10;
  const lineH = size * 0.3528 * 1.25;
  const glyphMm = size * 0.3528;
  ctx.doc.setFont("helvetica", "normal");
  ctx.doc.setFontSize(size);
  const [r, g, b] = opts.color ?? [30, 30, 30];
  ctx.doc.setTextColor(r, g, b);
  const lines = ctx.doc.splitTextToSize(text, CONTENT_WIDTH_MM) as string[];
  for (const ln of lines) {
    ensureSpace(ctx, lineH);
    ctx.doc.text(ln, MARGIN_MM, ctx.y);
    const width = ctx.doc.getTextWidth(ln);
    // jsPDF's link() emits an inverted Rect (lly > ury) that strict viewers
    // (e.g. macOS Preview) ignore. Passing the bottom edge with a negative
    // height flips it back to a spec-ordered rectangle over the glyph line.
    const boxTop = ctx.y - glyphMm * 0.9;
    const boxHeight = glyphMm * 1.25;
    ctx.doc.link(MARGIN_MM, boxTop + boxHeight, width, -boxHeight, { url });
    ctx.y += lineH;
  }
}

// Project links on a single line — "Live: … · GitHub: …" — where each segment
// is individually clickable. Falls back to one line per link if the combined
// line would overflow the content width.
function atsProjectLinks(ctx: TextCtx, link: string, github: string): void {
  const segs: Array<{ text: string; url: string }> = [];
  if (link.trim())
    segs.push({ text: `Live: ${linkLabel(link)}`, url: normalizeUrl(link) });
  if (github.trim())
    segs.push({
      text: `GitHub: ${linkLabel(github)}`,
      url: normalizeUrl(github),
    });
  if (segs.length === 0) return;

  const size = 9.5;
  const lineH = size * 0.3528 * 1.25;
  const glyphMm = size * 0.3528;
  ctx.doc.setFont("helvetica", "normal");
  ctx.doc.setFontSize(size);
  ctx.doc.setTextColor(70, 70, 70);

  const sep = "   ·   ";
  const fullText = segs.map((s) => s.text).join(sep);

  if (ctx.doc.getTextWidth(fullText) > CONTENT_WIDTH_MM) {
    // Too wide for one line — render one clickable link per line.
    for (const s of segs) atsLink(ctx, s.text, s.url, { size, color: [70, 70, 70] });
    return;
  }

  ensureSpace(ctx, lineH);
  ctx.doc.text(fullText, MARGIN_MM, ctx.y);
  const sepW = ctx.doc.getTextWidth(sep);
  const boxTop = ctx.y - glyphMm * 0.9;
  const boxHeight = glyphMm * 1.25;
  let x = MARGIN_MM;
  segs.forEach((s, i) => {
    const w = ctx.doc.getTextWidth(s.text);
    ctx.doc.link(x, boxTop + boxHeight, w, -boxHeight, { url: s.url });
    x += w + (i < segs.length - 1 ? sepW : 0);
  });
  ctx.y += lineH;
}

// Contact details on one line ("a   |   b   |   c"), wrapping between items
// when needed. Email, website, LinkedIn and GitHub are clickable.
function atsContactLine(
  ctx: TextCtx,
  items: Array<{ text: string; url: string }>,
): void {
  if (items.length === 0) return;
  const size = 9.5;
  const lineH = size * 0.3528 * 1.25;
  const glyphMm = size * 0.3528;
  const sep = "   |   ";
  ctx.doc.setFont("helvetica", "normal");
  ctx.doc.setFontSize(size);
  ctx.doc.setTextColor(55, 55, 55);
  const sepW = ctx.doc.getTextWidth(sep);

  // Greedy wrap: items stay whole; a new line starts when the next one won't fit.
  const lines: Array<typeof items> = [[]];
  let width = 0;
  for (const it of items) {
    const w = ctx.doc.getTextWidth(it.text);
    const line = lines[lines.length - 1];
    if (line.length > 0 && width + sepW + w > CONTENT_WIDTH_MM) {
      lines.push([it]);
      width = w;
    } else {
      width += (line.length > 0 ? sepW : 0) + w;
      line.push(it);
    }
  }

  for (const line of lines) {
    ensureSpace(ctx, lineH);
    let x = MARGIN_MM;
    line.forEach((it, i) => {
      if (i > 0) {
        ctx.doc.text(sep, x, ctx.y);
        x += sepW;
      }
      ctx.doc.text(it.text, x, ctx.y);
      const w = ctx.doc.getTextWidth(it.text);
      if (it.url) {
        // Same spec-ordered rectangle trick as atsLink().
        const boxTop = ctx.y - glyphMm * 0.9;
        const boxHeight = glyphMm * 1.25;
        ctx.doc.link(x, boxTop + boxHeight, w, -boxHeight, { url: it.url });
      }
      x += w;
    });
    ctx.y += lineH;
  }
}

export async function downloadCVAsAtsPdf(
  cv: CV,
  lang: Locale,
  options: { fileName?: string } = {},
): Promise<void> {
  const { fileName = "CV" } = options;
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });
  const ctx: TextCtx = { doc, y: MARGIN_MM };
  const p = cv.personal;
  const tr = (k: string) => translate(lang, k);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(15, 15, 15);
  doc.text(p.fullName || tr("preview.placeholder.name"), MARGIN_MM, ctx.y);
  ctx.y += 8;

  if (p.title) atsBody(ctx, p.title, { size: 11.5, color: [70, 70, 70] });

  atsContactLine(
    ctx,
    contactItems(cv, lang).map((c) => ({
      text: c.value,
      url: contactHref(c.kind, c.value),
    })),
  );

  const detailPairs: Array<[string | undefined, string]> = [
    [p.dateOfBirth, "personal.dateOfBirth"],
    [p.nationality, "personal.nationality"],
    [p.workEligibility, "personal.workEligibility"],
    [p.drivingLicense, "personal.drivingLicense"],
    [p.bigNumber, "personal.bigNumber"],
    [p.agbCode, "personal.agbCode"],
  ];
  const details = detailPairs
    .filter(([v]) => v && v.trim())
    .map(([v, k]) => `${tr(k)}: ${v}`);
  if (details.length > 0)
    atsBody(ctx, details.join("   |   "), { size: 9, color: [90, 90, 90] });

  for (const key of cv.sectionOrder) {
    switch (key) {
      case "summary": {
        if (!cv.summary.trim()) break;
        atsSectionHeading(ctx, tr("tpl.section.summary"));
        atsBody(ctx, cv.summary, { gapAfter: 1 });
        break;
      }
      case "experience": {
        if (cv.experience.length === 0) break;
        atsSectionHeading(ctx, tr("tpl.section.experience"));
        for (const e of cv.experience) {
          const title = [e.role, e.company].filter(Boolean).join(" — ");
          if (title) atsBody(ctx, title, { size: 10.5, style: "bold" });
          const meta = [
            e.location,
            dateRange(e.startDate, e.endDate, e.current, lang),
          ]
            .filter(Boolean)
            .join("   ·   ");
          if (meta) atsBody(ctx, meta, { size: 9.5, color: [90, 90, 90] });
          for (const b of e.bullets.filter(Boolean)) atsBulletLine(ctx, b);
          ctx.y += 2.5;
        }
        break;
      }
      case "education": {
        if (cv.education.length === 0) break;
        atsSectionHeading(ctx, tr("tpl.section.education"));
        for (const ed of cv.education) {
          const hasDegree = [ed.degree, ed.field].filter(Boolean).length > 0;
          const title = hasDegree
            ? [ed.degree, ed.field].filter(Boolean).join(", ")
            : ed.school;
          if (title) atsBody(ctx, title, { size: 10.5, style: "bold" });
          const meta = [
            hasDegree ? ed.school : "",
            dateRange(ed.startDate, ed.endDate, undefined, lang),
          ]
            .filter(Boolean)
            .join("   ·   ");
          if (meta) atsBody(ctx, meta, { size: 9.5, color: [90, 90, 90] });
          if (ed.description)
            atsBody(ctx, ed.description, { size: 9.5, color: [60, 60, 60] });
          ctx.y += 2.5;
        }
        break;
      }
      case "skills": {
        const { technical, professional } = splitSkills(cv, lang);
        if (technical.length === 0 && professional.length === 0) break;
        atsSectionHeading(ctx, tr("tpl.section.skills"));
        if (technical.length > 0)
          atsBody(ctx, `${tr("tpl.skills.technical")}: ${technical.join(", ")}`);
        if (professional.length > 0)
          atsBody(
            ctx,
            `${tr("tpl.skills.professional")}: ${professional.join(", ")}`,
          );
        ctx.y += 1;
        break;
      }
      case "strengths": {
        if (cv.strengths.length === 0) break;
        atsSectionHeading(ctx, tr("tpl.section.strengths"));
        atsBody(ctx, resolveStrengths(cv, lang).join(", "), { gapAfter: 1 });
        break;
      }
      case "projects": {
        if (cv.projects.length === 0) break;
        atsSectionHeading(ctx, tr("tpl.section.projects"));
        for (const pr of cv.projects) {
          if (pr.name) atsBody(ctx, pr.name, { size: 10.5, style: "bold" });
          atsProjectLinks(ctx, pr.link, pr.github ?? "");
          if (pr.description)
            atsBody(ctx, pr.description, { size: 9.5, color: [60, 60, 60] });
          ctx.y += 2.5;
        }
        break;
      }
      case "languages": {
        if (cv.languages.length === 0) break;
        atsSectionHeading(ctx, tr("tpl.section.languages"));
        atsBody(
          ctx,
          cv.languages
            .map((l) => (l.level ? `${l.name} (${l.level})` : l.name))
            .filter(Boolean)
            .join(",   "),
          { gapAfter: 1 },
        );
        break;
      }
      case "certifications": {
        if (cv.certifications.length === 0) break;
        atsSectionHeading(ctx, tr("tpl.section.certifications"));
        for (const c of cv.certifications) {
          const parts = [c.name, c.issuer].filter(Boolean).join(" — ");
          const line = c.date ? `${parts} (${c.date})` : parts;
          if (!line) continue;
          // A link becomes a clickable credential on the title, rather than a
          // long raw URL printed as visible text.
          if (c.link.trim()) atsLink(ctx, line, normalizeUrl(c.link));
          else atsBody(ctx, line, { size: 10 });
          ctx.y += 1;
        }
        break;
      }
    }
  }

  doc.save(`${sanitizeFileName(fileName)}.pdf`);
  void trackAnalyticsEvent("download");
}
