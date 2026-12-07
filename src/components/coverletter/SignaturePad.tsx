"use client";

import * as React from "react";
import { Caveat, Dancing_Script, Great_Vibes } from "next/font/google";
import { Eraser, ImageUp, PenLine, Trash2, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

// Script fonts for the "type your signature" option. Not preloaded: they are
// only fetched once this panel is actually shown.
const greatVibes = Great_Vibes({
  weight: "400",
  subsets: ["latin", "latin-ext"],
  display: "swap",
  preload: false,
});
const dancing = Dancing_Script({
  weight: "500",
  subsets: ["latin", "latin-ext"],
  display: "swap",
  preload: false,
});
const caveat = Caveat({
  weight: "500",
  subsets: ["latin", "latin-ext"],
  display: "swap",
  preload: false,
});

const TYPE_FONTS = [greatVibes, dancing, caveat];

// Dark blue-black, like a ballpoint pen.
const INK = "#1f2a44";
const PAD_HEIGHT = 160;
const STROKE = 2.4;

type Mode = "draw" | "type" | "upload";
type Point = { x: number; y: number };

interface SignaturePadProps {
  value: string;
  defaultName: string;
  onChange: (dataUrl: string) => void;
}

export function SignaturePad({ value, defaultName, onChange }: SignaturePadProps) {
  const t = useT();
  const [mode, setMode] = React.useState<Mode>("draw");

  const tabs: Array<{ id: Mode; label: string; icon: React.ReactNode }> = [
    { id: "draw", label: t("sig.draw"), icon: <PenLine /> },
    { id: "type", label: t("sig.type"), icon: <Type /> },
    { id: "upload", label: t("sig.upload"), icon: <ImageUp /> },
  ];

  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label={t("sig.title")}
        className="grid grid-cols-3 gap-1 rounded-full border border-[#e8e6df] bg-[#fafaf7] p-1"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={mode === tab.id}
            onClick={() => setMode(tab.id)}
            className={cn(
              "inline-flex min-w-0 items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-semibold transition-colors [&_svg]:size-3.5 [&_svg]:shrink-0",
              mode === tab.id
                ? "bg-[#1A1919] text-white"
                : "text-[#3a3a3a] hover:bg-white",
            )}
          >
            {tab.icon}
            <span className="truncate">{tab.label}</span>
          </button>
        ))}
      </div>

      {mode === "draw" && <DrawPanel onChange={onChange} />}
      {mode === "type" && (
        <TypePanel defaultName={defaultName} onChange={onChange} />
      )}
      {mode === "upload" && <UploadPanel onChange={onChange} />}

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[#e0ded6] bg-[#fafaf7] p-3">
        {value ? (
          <>
            <span className="text-xs font-semibold text-[#6b6b6b]">
              {t("sig.current")}:
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value}
              alt={t("sig.title")}
              className="h-12 max-w-[60%] object-contain sm:max-w-[220px]"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => onChange("")}
            >
              <Trash2 />
              {t("sig.remove")}
            </Button>
          </>
        ) : (
          <p className="text-xs leading-relaxed text-[#6b6b6b]">
            {t("sig.none")}
          </p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Draw: freehand on a canvas (mouse, touch, stylus). Saved after each stroke.
// ---------------------------------------------------------------------------

function DrawPanel({ onChange }: { onChange: (v: string) => void }) {
  const t = useT();
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const strokes = React.useRef<Point[][]>([]);
  const drawing = React.useRef(false);

  const redraw = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of strokes.current) paintStroke(ctx, s);
  }, []);

  // Keep the canvas bitmap matched to its (responsive) on-screen size.
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function fit() {
      const c = canvasRef.current;
      if (!c) return;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(c.clientWidth * dpr);
      c.height = Math.round(PAD_HEIGHT * dpr);
      redraw();
    }
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [redraw]);

  function point(e: React.PointerEvent<HTMLCanvasElement>): Point {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    strokes.current.push([point(e)]);
    redraw();
  }

  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const stroke = strokes.current[strokes.current.length - 1];
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const r = e.currentTarget.getBoundingClientRect();
    for (const ev of events) {
      stroke.push({ x: ev.clientX - r.left, y: ev.clientY - r.top });
    }
    redraw();
  }

  function onUp() {
    if (!drawing.current) return;
    drawing.current = false;
    const url = exportStrokes(strokes.current);
    if (url) onChange(url);
  }

  function clear() {
    strokes.current = [];
    redraw();
    onChange("");
  }

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-lg border border-[#e8e6df] bg-white">
        <canvas
          ref={canvasRef}
          aria-label={t("sig.drawHint")}
          className="block w-full cursor-crosshair touch-none"
          style={{ height: PAD_HEIGHT }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
        <div className="pointer-events-none absolute inset-x-6 bottom-9 border-b border-[#d9d7cf]" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#6b6b6b]">{t("sig.drawHint")}</p>
        <Button type="button" variant="outline" size="sm" onClick={clear}>
          <Eraser />
          {t("sig.clear")}
        </Button>
      </div>
    </div>
  );
}

function paintStroke(ctx: CanvasRenderingContext2D, pts: Point[]) {
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = STROKE;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, STROKE / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // Quadratic curves through segment midpoints smooth out pointer jitter.
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

// Renders the strokes, cropped to their bounding box, to a transparent PNG.
function exportStrokes(all: Point[][]): string {
  const pts = all.flat();
  if (pts.length === 0) return "";
  const pad = STROKE * 2;
  const minX = Math.min(...pts.map((p) => p.x)) - pad;
  const minY = Math.min(...pts.map((p) => p.y)) - pad;
  const maxX = Math.max(...pts.map((p) => p.x)) + pad;
  const maxY = Math.max(...pts.map((p) => p.y)) + pad;
  const scale = 3;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil((maxX - minX) * scale));
  c.height = Math.max(1, Math.ceil((maxY - minY) * scale));
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  ctx.setTransform(scale, 0, 0, scale, -minX * scale, -minY * scale);
  for (const s of all) paintStroke(ctx, s);
  return c.toDataURL("image/png");
}

// ---------------------------------------------------------------------------
// Type: the name rendered in a script font, saved as an image so it looks the
// same in the preview, the PDF and Word.
// ---------------------------------------------------------------------------

function TypePanel({
  defaultName,
  onChange,
}: {
  defaultName: string;
  onChange: (v: string) => void;
}) {
  const t = useT();
  const [text, setText] = React.useState(defaultName);
  const [fontIdx, setFontIdx] = React.useState<number | null>(null);
  const job = React.useRef(0);

  async function apply(nextText: string, idx: number | null) {
    if (idx === null) return;
    const id = ++job.current;
    const trimmed = nextText.trim();
    const url = trimmed
      ? await renderTyped(trimmed, TYPE_FONTS[idx].style.fontFamily)
      : "";
    // Ignore results from keystrokes that have since been superseded.
    if (id === job.current) onChange(url);
  }

  // `@container`: the style grid follows the editor column's width, not the
  // screen's — the editor is narrow beside the preview on laptops.
  return (
    <div className="@container space-y-2">
      <Input
        value={text}
        placeholder={t("sig.typePh")}
        aria-label={t("sig.typePh")}
        onChange={(e) => {
          setText(e.target.value);
          void apply(e.target.value, fontIdx);
        }}
      />
      <p className="text-xs text-[#6b6b6b]">{t("sig.style")}</p>
      <div className="grid grid-cols-1 gap-2 @xl:grid-cols-3">
        {TYPE_FONTS.map((f, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={fontIdx === i}
            onClick={() => {
              setFontIdx(i);
              void apply(text, i);
            }}
            className={cn(
              "flex h-16 min-w-0 items-center justify-center overflow-hidden rounded-lg border bg-white px-3 transition-colors",
              fontIdx === i
                ? "border-[#1A1919] ring-1 ring-[#1A1919]"
                : "border-[#e8e6df] hover:border-[#A3CBA9]",
            )}
          >
            <span
              className={cn(f.className, "truncate text-[26px] leading-none")}
              style={{ color: INK }}
            >
              {text.trim() || t("sig.typePh")}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

async function renderTyped(text: string, fontFamily: string): Promise<string> {
  const size = 96;
  const font = `${size}px ${fontFamily}`;
  try {
    await document.fonts.load(font, text);
  } catch {
    // Fall back to whatever the browser has; still better than nothing.
  }
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) return "";
  probe.font = font;
  const m = probe.measureText(text);
  const left = m.actualBoundingBoxLeft || 0;
  const right = m.actualBoundingBoxRight || m.width;
  const ascent = m.actualBoundingBoxAscent || size * 0.8;
  const descent = m.actualBoundingBoxDescent || size * 0.3;
  const pad = 8;
  const c = document.createElement("canvas");
  c.width = Math.ceil(left + right + pad * 2);
  c.height = Math.ceil(ascent + descent + pad * 2);
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  ctx.font = font;
  ctx.fillStyle = INK;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, pad + left, pad + ascent);
  return c.toDataURL("image/png");
}

// ---------------------------------------------------------------------------
// Upload: a photo/scan of a wet signature. Paper white becomes transparent and
// the image is cropped to the ink.
// ---------------------------------------------------------------------------

function UploadPanel({ onChange }: { onChange: (v: string) => void }) {
  const t = useT();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const url = await cleanUpload(file);
      if (url) onChange(url);
      else alert(t("sig.error"));
    } catch {
      alert(t("sig.error"));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={onFile}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        <ImageUp />
        {t("sig.uploadButton")}
      </Button>
      <p className="text-xs leading-relaxed text-[#6b6b6b]">
        {t("sig.uploadHint")}
      </p>
    </div>
  );
}

async function cleanUpload(file: File): Promise<string> {
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = src;
  });

  const MAX = 900;
  const ratio = Math.min(1, MAX / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "";
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;

  // Light pixels fade to transparent (soft edge between 150 and 215 luma).
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const luma = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      const ink = Math.max(0, Math.min(1, (215 - luma) / 65));
      const a = Math.round(Math.min(px[i + 3], ink * 255));
      px[i + 3] = a;
      if (a > 24) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return "";
  ctx.putImageData(data, 0, 0);

  const pad = 4;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(w, maxX + pad + 1) - sx;
  const sh = Math.min(h, maxY + pad + 1) - sy;
  const out = document.createElement("canvas");
  out.width = sw;
  out.height = sh;
  out.getContext("2d")?.drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh);
  return out.toDataURL("image/png");
}
