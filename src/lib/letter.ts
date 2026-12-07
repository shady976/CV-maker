// Shared layout model for the cover letter (sollicitatiebrief). The on-screen
// preview, the PDF and the Word export all render from this one model, so the
// three can't drift apart.
//
// Standard order (NL): afzender → geadresseerde → plaats + datum → betreft →
// aanhef → tekst → groet → handtekening → naam → bijlage.
// English letters put the date above the recipient instead.

import type { CV, CoverLetter } from "./cv-types";
import { translate, type Locale } from "./i18n";
import { makeEmptyCoverLetter } from "./sample-cv";

export interface LetterModel {
  senderName: string;
  // Address, postcode + city, phone, email — without the name.
  senderLines: string[];
  recipientLines: string[];
  date: string;
  // English convention: date above the recipient block.
  dateFirst: boolean;
  subjectLabel: string;
  subject: string;
  salutation: string;
  // One entry per paragraph; a single "\n" inside one is a line break.
  paragraphs: string[];
  signoff: string;
  // PNG data URL, or "" for no signature (space is left to sign by hand).
  signature: string;
  signerName: string;
  attachment: string;
}

const v = (s: string | undefined) => (s ?? "").trim();

export function isLetterEmpty(letter: CoverLetter): boolean {
  return Object.values(letter).every((x) => !x);
}

// Builds a formal salutation from the "T.a.v." line when it names a person
// with a title ("Mevrouw De Jong" → "Geachte mevrouw De Jong,"). A team, role
// or bare name gets the neutral form, which is always correct; the user can
// still type their own salutation.
export function autoSalutation(recipientName: string, lang: Locale): string {
  const n = v(recipientName).replace(/\s+/g, " ");
  const m = n.match(
    /^(de heer|heer|dhr\.?|mevrouw|mevr\.?|mw\.?|mr\.?|mrs\.?|ms\.?|miss|dr\.?)\s+(.+)$/i,
  );
  if (!m) return translate(lang, "letter.salutation.generic");
  const h = m[1].toLowerCase().replace(/\.$/, "");
  const rest = m[2];
  const male = ["de heer", "heer", "dhr", "mr"].includes(h);
  const title =
    h === "dr"
      ? lang === "nl"
        ? "dr."
        : "Dr"
      : male
        ? lang === "nl"
          ? "heer"
          : "Mr"
        : lang === "nl"
          ? "mevrouw"
          : h === "mrs"
            ? "Mrs"
            : "Ms";
  return `${translate(lang, "letter.salutation")} ${title} ${rest},`;
}

export function autoSubject(jobTitle: string, lang: Locale): string {
  const job = v(jobTitle);
  if (!job) return "";
  return translate(lang, "letter.subject.auto").replace("{job}", job);
}

// "Amsterdam, 6 december 2026" — place from the sender's city (postcode
// stripped) or the CV location (country stripped).
export function todayLine(cv: CV, lang: Locale, now = new Date()): string {
  const letter = cv.coverLetter ?? makeEmptyCoverLetter();
  const city = v(letter.senderCity)
    .replace(/^\d{4}\s?[A-Za-z]{2}\s+/, "")
    .trim();
  const place = city || v(cv.personal.location).split(",")[0].trim();
  const date = new Intl.DateTimeFormat(lang === "nl" ? "nl-NL" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);
  return place ? `${place}, ${date}` : date;
}

export function buildLetterModel(cv: CV, lang: Locale): LetterModel {
  const letter = cv.coverLetter ?? makeEmptyCoverLetter();
  const p = cv.personal;
  const tr = (k: string) => translate(lang, k);

  const senderName = v(letter.senderName) || v(p.fullName);
  const senderLines = [
    v(letter.senderAddress),
    v(letter.senderCity) || v(p.location),
    v(letter.senderPhone) || v(p.phone),
    v(letter.senderEmail) || v(p.email),
  ].filter(Boolean);

  // Dutch writes the title in lower case mid-line: "T.a.v. mevrouw De Jong".
  const attnName =
    lang === "nl"
      ? v(letter.recipientName).replace(/^(De heer|Heer|Mevrouw)\b/, (h) =>
          h.toLowerCase(),
        )
      : v(letter.recipientName);
  const recipientLines = [
    v(letter.recipientCompany),
    attnName ? `${tr("letter.attn")} ${attnName}` : "",
    v(letter.recipientAddress),
    v(letter.recipientCity),
  ].filter(Boolean);

  const baseSubject = v(letter.subject) || autoSubject(letter.jobTitle, lang);
  const ref = v(letter.vacancyRef);
  const refText = ref ? `${tr("letter.vacancyRef.label")} ${ref}` : "";
  const subject =
    baseSubject && refText
      ? `${baseSubject} (${refText})`
      : baseSubject || refText;

  const paragraphs = [letter.opening, letter.body, letter.closing]
    .flatMap((t) => (t ?? "").split(/\n\s*\n/))
    .map((t) => t.trim())
    .filter(Boolean);

  return {
    senderName,
    senderLines,
    recipientLines,
    date: v(letter.date),
    dateFirst: lang === "en",
    subjectLabel: tr("letter.subject.label"),
    subject,
    salutation:
      v(letter.salutation) || autoSalutation(letter.recipientName, lang),
    paragraphs,
    signoff: v(letter.signoff) || tr("letter.signoff"),
    signature: letter.signature ?? "",
    signerName: senderName,
    attachment: tr("letter.attached"),
  };
}
