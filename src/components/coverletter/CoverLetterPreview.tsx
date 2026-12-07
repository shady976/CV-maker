"use client";

import * as React from "react";
import { useCVStore } from "@/lib/store";
import { useLocale, translate } from "@/lib/i18n";
import { makeEmptyCoverLetter } from "@/lib/sample-cv";
import { buildLetterModel, isLetterEmpty } from "@/lib/letter";

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;
// 25 mm page margin, as in the PDF and Word exports.
const MARGIN_PX = 94;

interface CoverLetterPreviewProps {
  scale?: number;
  innerRef?: React.Ref<HTMLDivElement>;
}

export function CoverLetterPreview({
  scale = 1,
  innerRef,
}: CoverLetterPreviewProps) {
  const cv = useCVStore((s) => s.cv);
  const letter = cv.coverLetter ?? makeEmptyCoverLetter();
  const { locale } = useLocale();

  // The page is laid out at full A4 size and scaled down. A transform doesn't
  // change layout size, so an outer box takes the *scaled* size — otherwise
  // the page overflows narrow screens and sits off-centre (same as CVPreview).
  // A long letter can grow past one A4 page, so measure the content.
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [pageHeight, setPageHeight] = React.useState(A4_HEIGHT_PX);
  React.useEffect(() => {
    const node = contentRef.current;
    if (!node) return;
    const measure = () =>
      setPageHeight(Math.max(A4_HEIGHT_PX, node.offsetHeight));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  // At scale 1 (print and the hidden export copy) the page stays in normal
  // flow so printing never depends on absolute positioning.
  const scaled = scale !== 1;
  const page = (children: React.ReactNode) => (
    <div className="flex justify-center">
      <div
        className="relative"
        style={
          scaled
            ? { width: A4_WIDTH_PX * scale, height: pageHeight * scale }
            : undefined
        }
      >
        <div
          ref={innerRef}
          className="cv-page bg-white shadow-md"
          style={{
            position: scaled ? "absolute" : "relative",
            top: 0,
            left: 0,
            width: A4_WIDTH_PX,
            minHeight: A4_HEIGHT_PX,
            transform: scaled ? `scale(${scale})` : undefined,
            transformOrigin: "top left",
          }}
        >
          <div ref={contentRef}>{children}</div>
        </div>
      </div>
    </div>
  );

  if (isLetterEmpty(letter)) {
    return page(
      <div className="flex h-full min-h-[1123px] items-center justify-center p-20 text-center text-[13px] leading-relaxed text-[#7a7a7a]">
        {translate(locale, "letter.empty")}
      </div>,
    );
  }

  const m = buildLetterModel(cv, locale);

  const recipient = m.recipientLines.length > 0 && (
    <div className="mb-7">
      {m.recipientLines.map((s, i) => (
        <div key={i}>{s}</div>
      ))}
    </div>
  );
  const date = m.date && <div className="mb-7">{m.date}</div>;

  return page(
    <article
      className="flex flex-col text-[14px] leading-[1.55] text-[#1a1a1a]"
      style={{
        padding: MARGIN_PX,
        fontFamily: "Georgia, 'Times New Roman', serif",
      }}
    >
      {(m.senderName || m.senderLines.length > 0) && (
        <header className="mb-9">
          {m.senderName && (
            <div className="text-[17px] font-bold leading-snug">
              {m.senderName}
            </div>
          )}
          {m.senderLines.map((s, i) => (
            <div key={i} className="text-[13px] text-[#3a3a3a]">
              {s}
            </div>
          ))}
        </header>
      )}

      {m.dateFirst ? (
        <>
          {date}
          {recipient}
        </>
      ) : (
        <>
          {recipient}
          {date}
        </>
      )}

      {m.subject && (
        <div className="mb-6">
          <strong>{m.subjectLabel}</strong> {m.subject}
        </div>
      )}

      <div className="mb-4">{m.salutation}</div>

      {m.paragraphs.map((p, i) => (
        <p key={i} className="mb-4 whitespace-pre-wrap">
          {p}
        </p>
      ))}

      <div className="mt-2">{m.signoff}</div>
      <div className="flex h-[76px] items-center">
        {m.signature && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={m.signature}
            alt=""
            className="max-h-[64px] max-w-[240px] object-contain"
          />
        )}
      </div>
      {m.signerName && <div className="font-semibold">{m.signerName}</div>}

      <div className="mt-10 text-[12px] text-[#6a6a6a]">{m.attachment}</div>
    </article>,
  );
}
