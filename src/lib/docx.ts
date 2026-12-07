"use client";

// Word (.docx) export for the CV and the cover letter. Produces real, editable
// Word documents (headings, bullets, links) rather than a picture of the page.
// Loaded on demand from the toolbar so the docx library stays out of the
// initial bundle.

import {
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  HorizontalPositionAlign,
  HorizontalPositionRelativeFrom,
  ImageRun,
  Packer,
  Paragraph,
  Tab,
  TabStopType,
  TextRun,
  TextWrappingSide,
  TextWrappingType,
  VerticalPositionRelativeFrom,
  type ParagraphChild,
} from "docx";
import type { CV } from "./cv-types";
import { translate, type Locale } from "./i18n";
import { trackAnalyticsEvent } from "./analytics-client";
import { buildLetterModel } from "./letter";
import { sanitizeFileName } from "./utils";
import {
  contactHref,
  contactItems,
  dateRange,
  linkLabel,
  normalizeUrl,
  personalDetailItems,
  placeholderName,
  resolveStrengths,
  splitSkills,
} from "@/components/templates/shared";

// A4 in twips (1/20 pt).
const PAGE_W = 11906;
const PAGE_H = 16838;
const CV_MARGIN = 1020; // 18 mm, as the ATS PDF
const LETTER_MARGIN = 1417; // 25 mm, as the letter PDF / preview
const CV_CONTENT_W = PAGE_W - CV_MARGIN * 2;

const TEXT = "1E1E1E";
const MUTED = "5A5A5A";
const SOFT = "8A8A8A";

const pt = (n: number) => Math.round(n * 2); // docx sizes are half-points
const langTag = (lang: Locale) => (lang === "nl" ? "nl-NL" : "en-GB");

function hexColor(c: string, fallback = "A3CBA9"): string {
  const h = (c ?? "").replace(/^#/, "");
  return /^[0-9a-f]{6}$/i.test(h) ? h.toUpperCase() : fallback;
}

function link(text: string, url: string, color = TEXT, size?: number) {
  return new ExternalHyperlink({
    link: url,
    children: [new TextRun({ text, color, size })],
  });
}

// ---------------------------------------------------------------------------
// CV
// ---------------------------------------------------------------------------

export function buildCVDocx(
  cv: CV,
  lang: Locale,
  opts: { photo?: string } = {},
): Document {
  const p = cv.personal;
  const tr = (k: string) => translate(lang, k);
  const accent = hexColor(cv.accentColor);
  const out: Paragraph[] = [];

  const heading = (text: string) =>
    out.push(new Paragraph({ heading: HeadingLevel.HEADING_1, text }));

  // Entry title with the dates pushed to the right margin.
  const entryTitle = (title: string, dates: string) =>
    out.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        tabStops: [{ type: TabStopType.RIGHT, position: CV_CONTENT_W }],
        children: [
          new TextRun(title),
          ...(dates
            ? [
                new TextRun({
                  children: [new Tab(), dates],
                  bold: false,
                  color: MUTED,
                  size: pt(9.5),
                }),
              ]
            : []),
        ],
      }),
    );

  const line = (
    children: ParagraphChild[] | string,
    o: { size?: number; color?: string; after?: number; italics?: boolean } = {},
  ) =>
    out.push(
      new Paragraph({
        spacing: { after: o.after ?? 0 },
        children:
          typeof children === "string"
            ? [
                new TextRun({
                  text: children,
                  size: o.size,
                  color: o.color,
                  italics: o.italics,
                }),
              ]
            : children,
      }),
    );

  const bullet = (text: string) =>
    out.push(
      new Paragraph({
        bullet: { level: 0 },
        spacing: { after: 30 },
        children: [new TextRun(text)],
      }),
    );

  // --- Header: name (+ floating photo), title, contact, personal details.
  const titleRuns: ParagraphChild[] = [
    new TextRun(p.fullName || placeholderName(lang)),
  ];
  if (opts.photo) {
    titleRuns.unshift(
      new ImageRun({
        type: "jpg",
        data: opts.photo,
        transformation: { width: 92, height: 92 },
        altText: { name: "Photo", title: p.fullName, description: p.fullName },
        floating: {
          horizontalPosition: {
            relative: HorizontalPositionRelativeFrom.MARGIN,
            align: HorizontalPositionAlign.RIGHT,
          },
          verticalPosition: {
            relative: VerticalPositionRelativeFrom.PARAGRAPH,
            offset: 0,
          },
          wrap: {
            type: TextWrappingType.SQUARE,
            side: TextWrappingSide.LEFT,
          },
          margins: { left: 182880 }, // 0.2 in
        },
      }),
    );
  }
  out.push(new Paragraph({ heading: HeadingLevel.TITLE, children: titleRuns }));
  if (p.title) line(p.title, { size: pt(12), color: MUTED, after: 60 });

  const contact: ParagraphChild[] = [];
  for (const item of contactItems(cv, lang)) {
    if (contact.length > 0)
      contact.push(new TextRun({ text: "   |   ", color: SOFT, size: pt(9.5) }));
    const isUrl = ["website", "linkedin", "github"].includes(item.kind);
    const label = isUrl ? linkLabel(item.value) : item.value;
    const href = contactHref(item.kind, item.value);
    contact.push(
      href
        ? link(label, href, TEXT, pt(9.5))
        : new TextRun({ text: label, size: pt(9.5) }),
    );
  }
  if (contact.length > 0) line(contact, { after: 40 });

  const details = personalDetailItems(cv, lang).map(
    (d) => `${d.label}: ${d.value}`,
  );
  if (details.length > 0)
    line(details.join("   |   "), { size: pt(9), color: MUTED });

  // --- Sections, in the user's order.
  for (const key of cv.sectionOrder) {
    switch (key) {
      case "summary": {
        if (!cv.summary.trim()) break;
        heading(tr("tpl.section.summary"));
        line(cv.summary);
        break;
      }
      case "experience": {
        if (cv.experience.length === 0) break;
        heading(tr("tpl.section.experience"));
        for (const e of cv.experience) {
          entryTitle(
            [e.role, e.company].filter(Boolean).join(" — "),
            dateRange(e.startDate, e.endDate, e.current, lang),
          );
          if (e.location)
            line(e.location, { size: pt(9.5), color: MUTED, italics: true });
          for (const b of e.bullets.filter((x) => x.trim())) bullet(b);
        }
        break;
      }
      case "education": {
        if (cv.education.length === 0) break;
        heading(tr("tpl.section.education"));
        for (const ed of cv.education) {
          const degree = [ed.degree, ed.field].filter(Boolean).join(", ");
          entryTitle(
            degree || ed.school,
            dateRange(ed.startDate, ed.endDate, undefined, lang),
          );
          if (degree && ed.school)
            line(ed.school, { size: pt(9.5), color: MUTED, italics: true });
          if (ed.description) line(ed.description, { size: pt(10) });
        }
        break;
      }
      case "skills": {
        const { technical, professional } = splitSkills(cv, lang);
        if (technical.length === 0 && professional.length === 0) break;
        heading(tr("tpl.section.skills"));
        const group = (label: string, items: string[]) =>
          line(
            [
              new TextRun({ text: `${label}: `, bold: true }),
              new TextRun(items.join(", ")),
            ],
            { after: 40 },
          );
        if (technical.length > 0) group(tr("tpl.skills.technical"), technical);
        if (professional.length > 0)
          group(tr("tpl.skills.professional"), professional);
        break;
      }
      case "strengths": {
        if (cv.strengths.length === 0) break;
        heading(tr("tpl.section.strengths"));
        line(resolveStrengths(cv, lang).join(", "));
        break;
      }
      case "projects": {
        if (cv.projects.length === 0) break;
        heading(tr("tpl.section.projects"));
        for (const pr of cv.projects) {
          if (pr.name) entryTitle(pr.name, "");
          const links: ParagraphChild[] = [];
          const add = (label: string, raw: string) => {
            if (!raw.trim()) return;
            if (links.length > 0)
              links.push(new TextRun({ text: "   ·   ", color: SOFT }));
            links.push(
              new TextRun({ text: `${label}: `, color: MUTED, size: pt(9.5) }),
              link(linkLabel(raw), normalizeUrl(raw), MUTED, pt(9.5)),
            );
          };
          add("Live", pr.link);
          add("GitHub", pr.github ?? "");
          if (links.length > 0) line(links);
          if (pr.description) line(pr.description, { size: pt(10) });
          for (const b of pr.bullets.filter((x) => x.trim())) bullet(b);
        }
        break;
      }
      case "languages": {
        if (cv.languages.length === 0) break;
        heading(tr("tpl.section.languages"));
        line(
          cv.languages
            .map((l) => (l.level ? `${l.name} (${l.level})` : l.name))
            .filter(Boolean)
            .join(", "),
        );
        break;
      }
      case "certifications": {
        if (cv.certifications.length === 0) break;
        heading(tr("tpl.section.certifications"));
        for (const c of cv.certifications) {
          const parts = [c.name, c.issuer].filter(Boolean).join(" — ");
          const text = c.date ? `${parts} (${c.date})` : parts;
          if (!text) continue;
          line(
            c.link.trim() ? [link(text, normalizeUrl(c.link))] : text,
            { after: 40 },
          );
        }
        break;
      }
    }
  }

  return new Document({
    creator: p.fullName || "MaakMijnCV",
    title: ["CV", p.fullName].filter(Boolean).join(" — "),
    styles: {
      default: {
        document: {
          run: {
            font: "Calibri",
            size: pt(10.5),
            color: TEXT,
            language: { value: langTag(lang) },
          },
          paragraph: { spacing: { after: 0, line: 264 } },
        },
      },
      paragraphStyles: [
        {
          id: "Title",
          name: "Title",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { font: "Calibri", size: pt(20), bold: true, color: "111111" },
          paragraph: { spacing: { after: 40 } },
        },
        {
          id: "Heading1",
          name: "Heading 1",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: {
            font: "Calibri",
            size: pt(11),
            bold: true,
            allCaps: true,
            characterSpacing: 12,
            color: "141414",
          },
          paragraph: {
            spacing: { before: 300, after: 110 },
            keepNext: true,
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 8, color: accent, space: 3 },
            },
          },
        },
        {
          id: "Heading2",
          name: "Heading 2",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { font: "Calibri", size: pt(10.5), bold: true, color: "141414" },
          paragraph: { spacing: { before: 150, after: 20 }, keepNext: true },
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_W, height: PAGE_H },
            margin: {
              top: CV_MARGIN,
              bottom: CV_MARGIN,
              left: CV_MARGIN,
              right: CV_MARGIN,
            },
          },
        },
        children: out,
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// Cover letter
// ---------------------------------------------------------------------------

export function buildLetterDocx(
  cv: CV,
  lang: Locale,
  opts: { signatureSize?: { width: number; height: number } } = {},
): Document {
  const m = buildLetterModel(cv, lang);
  const out: Paragraph[] = [];
  const para = (
    text: string,
    o: {
      after?: number;
      before?: number;
      bold?: boolean;
      size?: number;
      color?: string;
      keepNext?: boolean;
    } = {},
  ) =>
    out.push(
      new Paragraph({
        spacing: { after: o.after ?? 0, before: o.before ?? 0 },
        keepNext: o.keepNext,
        keepLines: true,
        // A single "\n" inside a paragraph is a line break.
        children: text.split("\n").map(
          (t, i) =>
            new TextRun({
              text: t,
              break: i > 0 ? 1 : undefined,
              bold: o.bold,
              size: o.size,
              color: o.color,
            }),
        ),
      }),
    );
  const block = (lines: string[], after: number) =>
    lines.forEach((l, i) =>
      para(l, { after: i === lines.length - 1 ? after : 0 }),
    );

  // Sender
  if (m.senderName)
    para(m.senderName, {
      bold: true,
      size: pt(13.5),
      after: m.senderLines.length ? 20 : 400,
    });
  m.senderLines.forEach((l, i) =>
    para(l, {
      size: pt(10.5),
      color: "3A3A3A",
      after: i === m.senderLines.length - 1 ? 400 : 0,
    }),
  );

  const recipient = () => block(m.recipientLines, 300);
  const date = () => block(m.date ? [m.date] : [], 300);
  if (m.dateFirst) {
    date();
    recipient();
  } else {
    recipient();
    date();
  }

  if (m.subject)
    out.push(
      new Paragraph({
        spacing: { after: 300 },
        children: [
          new TextRun({ text: m.subjectLabel, bold: true }),
          new TextRun(` ${m.subject}`),
        ],
      }),
    );

  para(m.salutation, { after: 200 });
  for (const p of m.paragraphs) para(p, { after: 200 });

  // Closing + signature + name stay together on one page.
  para(m.signoff, { before: 80, after: 60, keepNext: true });
  if (m.signature && opts.signatureSize) {
    const { width, height } = opts.signatureSize;
    const k = Math.min(230 / width, 62 / height);
    out.push(
      new Paragraph({
        keepNext: true,
        spacing: { after: 60 },
        children: [
          new ImageRun({
            type: "png",
            data: m.signature,
            transformation: {
              width: Math.round(width * k),
              height: Math.round(height * k),
            },
            altText: {
              name: "Signature",
              title: m.signerName,
              description: m.signerName,
            },
          }),
        ],
      }),
    );
  } else {
    // Room to sign by hand after printing.
    out.push(new Paragraph({ keepNext: true, spacing: { before: 760 } }));
  }
  if (m.signerName) para(m.signerName, { bold: true });
  para(m.attachment, { before: 480, size: pt(9.5), color: "6A6A6A" });

  return new Document({
    creator: m.senderName || "MaakMijnCV",
    title: m.subject || translate(lang, "tab.letter"),
    styles: {
      default: {
        document: {
          run: {
            font: "Georgia",
            size: pt(11),
            color: "1A1A1A",
            language: { value: langTag(lang) },
          },
          paragraph: { spacing: { after: 0, line: 276 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_W, height: PAGE_H },
            margin: {
              top: LETTER_MARGIN,
              bottom: LETTER_MARGIN,
              left: LETTER_MARGIN,
              right: LETTER_MARGIN,
            },
          },
        },
        children: out,
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// Browser helpers + public download functions
// ---------------------------------------------------------------------------

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// Centre-crops the CV photo to a square JPEG, as the templates show it.
async function squarePhoto(src: string): Promise<string> {
  const img = await loadImage(src);
  const side = Math.min(img.width, img.height);
  const out = Math.min(side, 360);
  const c = document.createElement("canvas");
  c.width = out;
  c.height = out;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(
    img,
    (img.width - side) / 2,
    (img.height - side) / 2,
    side,
    side,
    0,
    0,
    out,
    out,
  );
  return c.toDataURL("image/jpeg", 0.9);
}

function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function downloadCVAsDocx(
  cv: CV,
  lang: Locale,
  options: { fileName?: string; includePhoto?: boolean } = {},
): Promise<void> {
  const { fileName = "CV", includePhoto = false } = options;
  let photo = "";
  if (includePhoto && cv.personal.photo) {
    try {
      photo = await squarePhoto(cv.personal.photo);
    } catch (err) {
      console.error("Photo could not be added to the Word file", err);
    }
  }
  const blob = await Packer.toBlob(buildCVDocx(cv, lang, { photo }));
  saveBlob(blob, `${sanitizeFileName(fileName)}.docx`);
  void trackAnalyticsEvent("download");
}

export async function downloadCoverLetterAsDocx(
  cv: CV,
  lang: Locale,
  options: { fileName?: string } = {},
): Promise<void> {
  const { fileName = "Brief" } = options;
  if (!cv.coverLetter) return;
  let signatureSize: { width: number; height: number } | undefined;
  if (cv.coverLetter.signature) {
    try {
      const img = await loadImage(cv.coverLetter.signature);
      signatureSize = { width: img.width, height: img.height };
    } catch (err) {
      console.error("Signature could not be added to the Word file", err);
    }
  }
  const blob = await Packer.toBlob(
    buildLetterDocx(cv, lang, { signatureSize }),
  );
  saveBlob(blob, `${sanitizeFileName(fileName)}.docx`);
  void trackAnalyticsEvent("download");
}
