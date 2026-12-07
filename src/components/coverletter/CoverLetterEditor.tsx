"use client";

import * as React from "react";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCVStore } from "@/lib/store";
import { useLocale } from "@/lib/i18n";
import type { CoverLetter } from "@/lib/cv-types";
import { makeEmptyCoverLetter } from "@/lib/sample-cv";
import { autoSalutation, autoSubject, todayLine } from "@/lib/letter";
import { cn } from "@/lib/utils";
import { SignaturePad } from "./SignaturePad";

type Key = Exclude<keyof CoverLetter, "signature">;

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6b6b6b]">
      {children}
    </h3>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs leading-relaxed text-[#8a8a8a]">{children}</p>
  );
}

export function CoverLetterEditor() {
  // Select only the raw field — applying `??` *inside* the selector returns
  // a fresh object on every call when coverLetter is undefined, which zustand
  // sees as a state change and ends up in an infinite re-render loop.
  const storedLetter = useCVStore((s) => s.cv.coverLetter);
  const personal = useCVStore((s) => s.cv.personal);
  const letter = storedLetter ?? makeEmptyCoverLetter();
  const update = useCVStore((s) => s.updateCoverLetter);
  const { locale, t } = useLocale();

  // `placeholder` overrides the translated example, e.g. to show the value
  // that will be used when the field is left empty.
  const text = (
    key: Key,
    labelKey: string,
    opts: { placeholder?: string; className?: string; type?: string } = {},
  ) => (
    <div className={cn("min-w-0 space-y-1.5", opts.className)}>
      <Label htmlFor={`l-${key}`}>{t(labelKey)}</Label>
      <Input
        id={`l-${key}`}
        type={opts.type}
        value={letter[key] ?? ""}
        placeholder={opts.placeholder || t(`${labelKey}.ph`)}
        onChange={(e) => update({ [key]: e.target.value })}
      />
    </div>
  );

  const area = (key: Key, labelKey: string, rows = 4) => (
    <div className="space-y-1.5">
      <Label htmlFor={`l-${key}`}>{t(labelKey)}</Label>
      <Textarea
        id={`l-${key}`}
        value={letter[key] ?? ""}
        placeholder={t(`${labelKey}.ph`)}
        rows={rows}
        onChange={(e) => update({ [key]: e.target.value })}
      />
    </div>
  );

  const signerName = letter.senderName?.trim() || personal.fullName;

  return (
    <div className="space-y-7">
      <section className="space-y-3">
        <SectionTitle>{t("letter.section.sender")}</SectionTitle>
        <Hint>{t("letter.sender.hint")}</Hint>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {text("senderName", "letter.senderName", {
            placeholder: personal.fullName,
            className: "sm:col-span-2",
          })}
          {text("senderAddress", "letter.senderAddress")}
          {text("senderCity", "letter.senderCity", {
            placeholder: personal.location,
          })}
          {text("senderPhone", "letter.senderPhone", {
            placeholder: personal.phone,
            type: "tel",
          })}
          {text("senderEmail", "letter.senderEmail", {
            placeholder: personal.email,
            type: "email",
          })}
        </div>
      </section>

      <section className="space-y-3">
        <SectionTitle>{t("letter.section.recipient")}</SectionTitle>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {text("recipientCompany", "letter.recipientCompany")}
          {text("recipientName", "letter.recipientName")}
          {text("recipientAddress", "letter.recipientAddress")}
          {text("recipientCity", "letter.recipientCity")}
        </div>
      </section>

      <section className="space-y-3">
        <SectionTitle>{t("letter.section.meta")}</SectionTitle>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {text("jobTitle", "letter.jobTitle")}
          {text("vacancyRef", "letter.vacancyRef")}
          <div className="min-w-0 space-y-1.5 sm:col-span-2">
            <Label htmlFor="l-date">{t("letter.date")}</Label>
            <div className="flex gap-2">
              <Input
                id="l-date"
                className="min-w-0 flex-1"
                value={letter.date}
                placeholder={t("letter.date.ph")}
                onChange={(e) => update({ date: e.target.value })}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10 shrink-0"
                onClick={() =>
                  update({ date: todayLine(useCVStore.getState().cv, locale) })
                }
              >
                <CalendarDays />
                {t("letter.date.today")}
              </Button>
            </div>
          </div>
          <div className="min-w-0 space-y-1.5 sm:col-span-2">
            {text("subject", "letter.subject", {
              placeholder: autoSubject(letter.jobTitle, locale),
            })}
            <Hint>{t("letter.subject.hint")}</Hint>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <SectionTitle>{t("letter.section.body")}</SectionTitle>
        <div className="space-y-1.5">
          {text("salutation", "letter.salutationField", {
            placeholder: autoSalutation(letter.recipientName, locale),
          })}
          <Hint>{t("letter.salutation.hint")}</Hint>
        </div>
        {area("opening", "letter.opening", 3)}
        {area("body", "letter.body", 8)}
        {area("closing", "letter.closing", 3)}
      </section>

      <section className="space-y-3">
        <SectionTitle>{t("letter.section.signoff")}</SectionTitle>
        {text("signoff", "letter.signoffField", {
          placeholder: t("letter.signoff"),
        })}
        <div className="space-y-1.5">
          <Label>{t("sig.title")}</Label>
          <SignaturePad
            value={letter.signature ?? ""}
            defaultName={signerName}
            onChange={(signature) => update({ signature })}
          />
        </div>
      </section>
    </div>
  );
}
