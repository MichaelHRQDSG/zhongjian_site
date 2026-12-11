/**
 * 企业站测评报告 PDF：按结果页同一套可视化模型（report-visual-model）用 Canvas 逐页绘制，
 * 再由 pdf-writer 拼成 A4 PDF 下载。不依赖第三方库，内容超出自动分页。
 */
import { buildImagePdf, type PdfImagePage } from "@/lib/pdf-writer";
import {
  bandForScore,
  buildReportVisualModel,
  formatVisualScore,
  type ReportVisualModel,
  type VisualAssessmentInput,
  type VisualMatch,
  type VisualQuadrant,
  type VisualResultInput,
  type VisualScore,
  type VisualTone,
} from "@/lib/report-visual-model";

export interface ReportPdfSection {
  /** 量表名称（优先使用企业定制展示名） */
  title: string;
  subtitle?: string;
  /** 报告编号（publicId） */
  publicId?: string;
  /** 量表测评说明 */
  reportIntro?: string;
  /** 答卷完成时间（ISO） */
  completedAt?: string;
  /** 量表计分结构（scale.report），用于还原分段、维度、界值等 */
  structure?: VisualAssessmentInput | null;
  /** 服务端计分结果（report.result） */
  result?: (VisualResultInput & {
    scoringVariant?: { id?: string; title?: string; description?: string } | null;
  }) | null;
  resultSummary?: string;
  disclaimer?: string;
}

export interface ReportPdfOptions {
  siteName: string;
  companyName?: string;
  sections: ReportPdfSection[];
}

const SANS = '"PingFang SC","Microsoft YaHei","Noto Sans SC","Hiragino Sans GB",sans-serif';
const SERIF = '"Songti SC","Noto Serif SC","STSong","SimSun",serif';
const COLORS = {
  primary: "#1E4C9A",
  primaryDark: "#0F2E5F",
  primaryDeep: "#0A1E42",
  accent: "#C8161D",
  warm: "#F5EFE6",
  warmLight: "#FBF7F0",
  subtleBg: "#F7F9FC",
  text: "#1A2846",
  strong: "#0F2E5F",
  muted: "#4A5A78",
  faint: "#8B96A8",
  border: "#E5EAF2",
  track: "#EDF0F5",
};
const TONE_COLORS: Record<VisualTone, string> = {
  good: "#1F9D73",
  mild: "#D89B1C",
  moderate: "#DF7332",
  severe: "#C8232C",
  neutral: "#1E4C9A",
};
const DEFAULT_DISCLAIMER = "本结果仅供参考，不作为临床诊断依据。分数与解读根据本次真实作答计算。";

const SCALE = 2;
const PAGE_W = 794;
const PAGE_H = 1123;
const MARGIN = 48;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER_RESERVE = 56;

type Page = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  y: number;
};

export function sanitizeFilename(name: string) {
  return String(name || "").replace(/[\\/:*?"<>|\s]+/g, "_").replace(/_+/g, "_").slice(0, 60) || "report";
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function hasExplicitBounds(item: VisualScore, preset: ReportVisualModel["preset"]): boolean {
  return item.bands.length > 0 || item.markers.length > 0 || preset !== "generic";
}

function hexAlpha(hex: string, alpha: number) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of String(text ?? "").split(/\n/)) {
    if (!para) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const ch of para) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [""];
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) {
  if (w <= 0 || h <= 0) return;
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  stroke: string,
  lineWidth = 1,
) {
  if (w <= 0 || h <= 0) return;
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function formatDateTime(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseCompletedDate(raw?: string): Date | null {
  const value = String(raw || "").trim();
  if (!value) return null;
  const normalized = /(?:z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** 报告编号与结果页一致：取 publicId 末 8 位大写。 */
export function formatPdfReportNo(publicId?: string) {
  const raw = String(publicId || "").replace(/-/g, "");
  return raw ? raw.slice(-8).toUpperCase() : "—";
}

function formatPdfRadarLines(label: string, maxChars = 6): string[] {
  const cleaned = String(label || "").replace(/^维度[一二三四五六七八九十\d]+[：:]\s*/, "").trim() || "维度";
  if (cleaned.includes(" · ")) {
    const [rawParent, ...rest] = cleaned.split(" · ");
    const dimName = rest.join(" · ").trim() || cleaned;
    const parentShort = rawParent.trim().length > maxChars
      ? `${rawParent.trim().slice(0, maxChars - 1)}…`
      : rawParent.trim();
    const dimLines: string[] = [];
    for (let i = 0; i < dimName.length; i += maxChars) {
      dimLines.push(dimName.slice(i, i + maxChars));
    }
    const capped = dimLines.slice(0, 2);
    if (dimLines.length > 2 && capped[1]) {
      capped[1] = `${capped[1].slice(0, Math.max(1, maxChars - 1))}…`;
    }
    return [parentShort, ...capped];
  }
  const lines: string[] = [];
  for (let j = 0; j < cleaned.length; j += maxChars) {
    lines.push(cleaned.slice(j, j + maxChars));
  }
  if (lines.length > 3) {
    const sliced = lines.slice(0, 3);
    sliced[2] = `${sliced[2].slice(0, Math.max(1, maxChars - 1))}…`;
    return sliced;
  }
  return lines;
}

class ReportCanvas {
  pages: Page[] = [];
  page!: Page;
  private continuation = "";

  constructor(private readonly siteName: string) {
    this.newPage();
  }

  get ctx() {
    return this.page.ctx;
  }

  get y() {
    return this.page.y;
  }

  set y(value: number) {
    this.page.y = value;
  }

  newPage(continuation = "") {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(PAGE_W * SCALE);
    canvas.height = Math.round(PAGE_H * SCALE);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法创建画布，请换用其它浏览器重试");
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    this.page = { canvas, ctx, y: MARGIN };
    this.pages.push(this.page);
    this.continuation = continuation;
    if (continuation) {
      this.text(`${this.siteName} · ${continuation}（续）`, { size: 11, color: COLORS.primary, weight: "600", lineHeight: 16 });
      this.rule(8);
    }
  }

  /** 剩余空间不足 need 时换页 */
  ensure(need: number) {
    if (this.y + need <= PAGE_H - MARGIN - FOOTER_RESERVE) return;
    this.newPage(this.continuation);
  }

  setContinuation(title: string) {
    this.continuation = title;
  }

  text(
    value: string,
    opts: { size: number; color: string; weight?: string; lineHeight?: number; gapAfter?: number; indent?: number; serif?: boolean; width?: number },
  ) {
    const { size, color, weight = "400", gapAfter = 0, indent = 0, serif = false } = opts;
    const lineHeight = opts.lineHeight ?? Math.round(size * 1.6);
    const width = (opts.width ?? CONTENT_W) - indent;
    const font = `${weight} ${size}px ${serif ? SERIF : SANS}`;
    this.ctx.font = font;
    for (const line of wrapText(this.ctx, value, width)) {
      this.ensure(lineHeight);
      const ctx = this.ctx;
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(line, MARGIN + indent, this.y);
      this.y += lineHeight;
    }
    this.y += gapAfter;
  }

  rule(gap = 12, color = COLORS.border) {
    this.ensure(gap * 2);
    const ctx = this.ctx;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN, this.y + 0.5);
    ctx.lineTo(MARGIN + CONTENT_W, this.y + 0.5);
    ctx.stroke();
    this.y += gap;
  }

  sectionHeading(title: string) {
    this.ensure(44);
    const ctx = this.ctx;
    roundRect(ctx, MARGIN, this.y + 2, 4, 16, 2, COLORS.primary);
    ctx.font = `700 15px ${SERIF}`;
    ctx.fillStyle = COLORS.strong;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(title, MARGIN + 14, this.y);
    this.y += 28;
  }

  /** 分数条：名称 + 等级徽标 + 得分 + 连续分段色带 + 当前位置指针 + 参考界值 */
  scoreBlock(item: VisualScore, label: string, preset: ReportVisualModel["preset"], indent = 0) {
    this.ensure(96);
    const ctx = this.ctx;
    const x = MARGIN + indent;
    const w = CONTENT_W - indent;
    const color = TONE_COLORS[item.tone] || COLORS.primary;
    const level = item.level || "—";
    const knownBounds = hasExplicitBounds(item, preset);

    ctx.font = `600 11px ${SANS}`;
    const badgeW = Math.ceil(ctx.measureText(level).width) + 20;
    const badgeH = 20;
    roundRect(ctx, x + w - badgeW, this.y, badgeW, badgeH, 10, hexAlpha(color, 0.14));
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(level, x + w - badgeW / 2, this.y + badgeH / 2 + 0.5);

    ctx.font = `700 13.5px ${SANS}`;
    ctx.fillStyle = COLORS.strong;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const titleLines = wrapText(ctx, label, w - badgeW - 16);
    titleLines.forEach((line, index) => ctx.fillText(line, x, this.y + 2 + index * 18));
    this.y += Math.max(badgeH, titleLines.length * 18) + 6;

    if (item.conditional) {
      ctx.font = `400 11.5px ${SANS}`;
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(`综合判定结果：${level}（多维条件组合判定）`, x, this.y);
      this.y += 20;
      return;
    }

    ctx.font = `400 11px ${SANS}`;
    ctx.fillStyle = COLORS.muted;
    const scoreMeta = knownBounds
      ? `得分 ${formatVisualScore(item.score)}  ·  分值范围 ${formatVisualScore(item.min)}–${formatVisualScore(item.max)}`
      : `本次得分 ${formatVisualScore(item.score)}`;
    ctx.fillText(scoreMeta, x, this.y);
    this.y += 18;

    if (!knownBounds) {
      this.y += 4;
      return;
    }

    const barH = 10;
    const span = item.max - item.min || 1;
    const toX = (value: number) => x + w * clamp01((value - item.min) / span);
    const activeBand = bandForScore(item.score, item.bands);

    if (item.bands.length > 1) {
      // 连续区间色带：当前命中区间高亮，其余淡色展示，避免整数区间留缝或被实心条覆盖
      item.bands.forEach((band, idx) => {
        const next = item.bands[idx + 1];
        const left = toX(band.min);
        const right = toX(next ? next.min : item.max);
        const segW = Math.max(2, right - left - (idx < item.bands.length - 1 ? 1.5 : 0));
        const bandColor = TONE_COLORS[band.tone] || COLORS.primary;
        roundRect(ctx, left, this.y, segW, barH, 3, hexAlpha(bandColor, band === activeBand ? 0.88 : 0.22));
      });
    } else {
      roundRect(ctx, x, this.y, w, barH, 5, COLORS.track);
      const fillW = item.score > item.min ? Math.max(4, Math.round(w * clamp01(item.ratio))) : 0;
      if (fillW > 0) roundRect(ctx, x, this.y, fillW, barH, 5, color);
    }

    for (const marker of item.markers) {
      ctx.fillStyle = "rgba(15,46,95,0.68)";
      ctx.fillRect(toX(marker.value) - 1, this.y - 3, 2, barH + 6);
    }

    // 当前位置圆点与上方小三角
    const px = Math.min(x + w - 4, Math.max(x + 4, x + w * clamp01(item.ratio)));
    ctx.beginPath();
    ctx.moveTo(px, this.y - 1);
    ctx.lineTo(px - 4.5, this.y - 7);
    ctx.lineTo(px + 4.5, this.y - 7);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(px, this.y + barH / 2, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = color;
    ctx.stroke();
    this.y += barH + 12;
  }

  /** 维度条形总览（用于 2 维度或 CBCL 参考界值量表） */
  bars(items: VisualScore[], preset: ReportVisualModel["preset"]) {
    if (!items.length) return;
    for (const item of items) {
      this.ensure(46);
      const ctx = this.ctx;
      const color = TONE_COLORS[item.tone] || COLORS.primary;
      const knownBounds = hasExplicitBounds(item, preset);
      const span = item.max - item.min || 1;

      ctx.font = `600 12px ${SANS}`;
      ctx.fillStyle = COLORS.strong;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(item.label || item.title, MARGIN, this.y);

      const rightText = [
        knownBounds ? `${formatVisualScore(item.score)} / ${formatVisualScore(item.max)}` : formatVisualScore(item.score),
        item.level ? `· ${item.level}` : "",
      ]
        .filter(Boolean)
        .join(" ");
      ctx.font = `600 11.5px ${SANS}`;
      ctx.fillStyle = color;
      ctx.textAlign = "right";
      ctx.fillText(rightText, MARGIN + CONTENT_W, this.y);
      this.y += 18;

      const barH = 8;
      roundRect(ctx, MARGIN, this.y, CONTENT_W, barH, 4, COLORS.track);
      const fillW = knownBounds
        ? (item.score > item.min ? Math.max(4, Math.round(CONTENT_W * clamp01(item.ratio))) : 0)
        : Math.round(CONTENT_W * 0.65);
      if (fillW > 0) {
        roundRect(ctx, MARGIN, this.y, fillW, barH, 4, color);
      }
      for (const marker of item.markers) {
        const mx = MARGIN + CONTENT_W * clamp01((marker.value - item.min) / span);
        ctx.fillStyle = "rgba(15,46,95,0.68)";
        ctx.fillRect(mx - 1, this.y - 2, 2, barH + 4);
      }
      this.y += barH + 12;
    }
    this.y += 4;
  }

  /** 心理画像雷达图：预留充足上下边距，左右标签外向对齐不撞图，顶点按等级着色 */
  radar(items: VisualScore[]) {
    if (items.length < 3) return;
    const boxH = 268;
    this.ensure(boxH + 16);
    const ctx = this.ctx;
    const cx = MARGIN + CONTENT_W / 2;
    const cy = this.y + boxH / 2 + 4;
    const radius = 84;
    const n = items.length;
    const pointAt = (index: number, ratio: number) => {
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / n;
      return {
        x: cx + Math.cos(angle) * radius * ratio,
        y: cy + Math.sin(angle) * radius * ratio,
        cos: Math.cos(angle),
      };
    };

    ctx.lineWidth = 1;
    for (const level of [0.25, 0.5, 0.75, 1]) {
      ctx.beginPath();
      for (let i = 0; i < n; i += 1) {
        const p = pointAt(i, level);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      if (level === 1) {
        ctx.fillStyle = "#FBFCFE";
        ctx.fill();
      }
      ctx.strokeStyle = level === 1 ? "#D5DFEE" : COLORS.border;
      ctx.stroke();
    }

    for (let i = 0; i < n; i += 1) {
      const tip = pointAt(i, 1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tip.x, tip.y);
      ctx.strokeStyle = COLORS.border;
      ctx.stroke();
    }

    const points = items.map((item, i) => pointAt(i, Math.max(0.07, clamp01(item.ratio))));
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = hexAlpha(COLORS.primary, 0.2);
    ctx.fill();
    ctx.strokeStyle = COLORS.primary;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();

    points.forEach((p, i) => {
      const dotColor = TONE_COLORS[items[i].tone] || COLORS.primary;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
    });

    ctx.font = `600 10.5px ${SANS}`;
    ctx.fillStyle = COLORS.strong;
    ctx.textBaseline = "middle";
    items.forEach((item, i) => {
      const anchorPt = pointAt(i, 1);
      const offset = Math.abs(anchorPt.cos) > 0.35 ? 16 : 22;
      const lx = cx + (radius + offset) * Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / n);
      const ly = cy + (radius + offset) * Math.sin(-Math.PI / 2 + (i * 2 * Math.PI) / n);
      ctx.textAlign = anchorPt.cos > 0.28 ? "left" : anchorPt.cos < -0.28 ? "right" : "center";
      const lines = formatPdfRadarLines(item.label || item.title, n >= 9 ? 5 : 6);
      const lineH = 13;
      const startY = ly - ((lines.length - 1) * lineH) / 2;
      lines.forEach((line, li) => ctx.fillText(line, lx, startY + li * lineH));
    });

    this.y += boxH + 12;
  }

  /** PBI 二维象限图（支持单张或双张并排绘制） */
  quadrants(quadrants: VisualQuadrant[]) {
    if (!quadrants.length) return;
    const gap = 18;
    const cols = quadrants.length > 1 ? 2 : 1;
    const cardW = cols === 2 ? (CONTENT_W - gap) / 2 : Math.min(340, CONTENT_W);
    const cardH = 266;

    for (let index = 0; index < quadrants.length; index += cols) {
      this.ensure(cardH + 14);
      const rowItems = quadrants.slice(index, index + cols);
      const ctx = this.ctx;
      rowItems.forEach((q, colIdx) => {
        const cardX = cols === 2 ? MARGIN + colIdx * (cardW + gap) : MARGIN + (CONTENT_W - cardW) / 2;
        const cardY = this.y;
        roundRect(ctx, cardX, cardY, cardW, cardH, 8, "#FFFFFF");
        strokeRoundRect(ctx, cardX, cardY, cardW, cardH, 8, COLORS.border, 1);

        ctx.font = `700 13px ${SERIF}`;
        ctx.fillStyle = COLORS.strong;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(q.title, cardX + 14, cardY + 12);

        ctx.font = `600 11px ${SANS}`;
        const badgeW = Math.ceil(ctx.measureText(q.result).width) + 18;
        roundRect(ctx, cardX + cardW - 14 - badgeW, cardY + 10, badgeW, 18, 9, hexAlpha(COLORS.primary, 0.12));
        ctx.fillStyle = COLORS.primary;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(q.result, cardX + cardW - 14 - badgeW / 2, cardY + 19);

        const plotSize = 172;
        const plotX = cardX + (cardW - plotSize) / 2 + 6;
        const plotY = cardY + 42;
        roundRect(ctx, plotX, plotY, plotSize, plotSize, 6, "#FBFAF7");
        strokeRoundRect(ctx, plotX, plotY, plotSize, plotSize, 6, "#E2E7F0", 1);

        const xSpan = q.x.max - q.x.min || 1;
        const ySpan = q.y.max - q.y.min || 1;
        const xAt = (v: number) => plotX + clamp01((v - q.x.min) / xSpan) * plotSize;
        const yAt = (v: number) => plotY + plotSize - clamp01((v - q.y.min) / ySpan) * plotSize;

        const cells = [
          { text: q.cells.lowHigh, rx: plotX, ry: plotY, tx: plotX + 8, ty: plotY + 14, align: "left" as const },
          { text: q.cells.highHigh, rx: plotX + plotSize / 2, ry: plotY, tx: plotX + plotSize - 8, ty: plotY + 14, align: "right" as const },
          { text: q.cells.lowLow, rx: plotX, ry: plotY + plotSize / 2, tx: plotX + 8, ty: plotY + plotSize - 10, align: "left" as const },
          { text: q.cells.highLow, rx: plotX + plotSize / 2, ry: plotY + plotSize / 2, tx: plotX + plotSize - 8, ty: plotY + plotSize - 10, align: "right" as const },
        ];
        cells.forEach((cell) => {
          if (cell.text === q.result) {
            roundRect(ctx, cell.rx, cell.ry, plotSize / 2, plotSize / 2, 0, hexAlpha(COLORS.primary, 0.08));
          }
        });

        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = hexAlpha(COLORS.primary, 0.55);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xAt(q.x.high), plotY);
        ctx.lineTo(xAt(q.x.high), plotY + plotSize);
        ctx.moveTo(plotX, yAt(q.y.high));
        ctx.lineTo(plotX + plotSize, yAt(q.y.high));
        ctx.stroke();

        ctx.setLineDash([2, 4]);
        ctx.strokeStyle = hexAlpha(COLORS.faint, 0.55);
        ctx.beginPath();
        ctx.moveTo(xAt(q.x.low), plotY);
        ctx.lineTo(xAt(q.x.low), plotY + plotSize);
        ctx.moveTo(plotX, yAt(q.y.low));
        ctx.lineTo(plotX + plotSize, yAt(q.y.low));
        ctx.stroke();
        ctx.restore();

        cells.forEach((cell) => {
          const active = cell.text === q.result;
          const pillW = 46;
          const px = cell.align === "left" ? cell.tx : cell.tx - pillW;
          roundRect(ctx, px, cell.ty - 9, pillW, 16, 4, active ? COLORS.primary : "rgba(255,255,255,0.9)");
          ctx.font = `${active ? "700" : "500"} 10.5px ${SANS}`;
          ctx.fillStyle = active ? "#fff" : COLORS.muted;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(cell.text, px + pillW / 2, cell.ty - 0.5);
        });

        const ptX = xAt(q.x.score);
        const ptY = yAt(q.y.score);
        ctx.beginPath();
        ctx.arc(ptX, ptY, 10, 0, Math.PI * 2);
        ctx.fillStyle = hexAlpha(COLORS.primary, 0.16);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ptX, ptY, 5, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.primary;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#fff";
        ctx.stroke();

        ctx.font = `500 10.5px ${SANS}`;
        ctx.fillStyle = COLORS.muted;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(
          `${q.x.label} ${formatVisualScore(q.x.score)}/${q.x.max}  ·  ${q.y.label} ${formatVisualScore(q.y.score)}/${q.y.max}`,
          cardX + cardW / 2,
          plotY + plotSize + 10,
        );
      });
      this.y += cardH + 14;
    }
  }

  /** AAS 2×2 依恋类型坐标示意 */
  matchMap(map: NonNullable<VisualMatch["map"]>) {
    const ordered = [...map.cells].sort((a, b) => b.row - a.row || a.column - b.column);
    const boxH = 186;
    this.ensure(boxH + 16);
    const ctx = this.ctx;
    const gridW = Math.min(440, CONTENT_W - 40);
    const startX = MARGIN + 26;
    const startY = this.y + 4;
    const gap = 10;
    const cellW = (gridW - gap) / 2;
    const cellH = 72;

    ctx.save();
    ctx.translate(MARGIN + 10, startY + cellH + gap / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `500 10.5px ${SANS}`;
    ctx.fillStyle = COLORS.faint;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${map.yLabel}：低 → 高`, 0, 0);
    ctx.restore();

    ordered.forEach((cell, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = startX + col * (cellW + gap);
      const cy = startY + row * (cellH + gap);
      roundRect(ctx, cx, cy, cellW, cellH, 6, cell.active ? hexAlpha(COLORS.primary, 0.09) : "#FBFAF7");
      strokeRoundRect(ctx, cx, cy, cellW, cellH, 6, cell.active ? COLORS.primary : COLORS.border, cell.active ? 1.6 : 1);

      ctx.font = `${cell.active ? "700" : "600"} 14px ${SERIF}`;
      ctx.fillStyle = cell.active ? COLORS.primary : COLORS.muted;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(cell.title, cx + cellW / 2, cy + (cell.active ? 26 : 36));

      if (cell.active) {
        const tagW = 64;
        roundRect(ctx, cx + (cellW - tagW) / 2, cy + 44, tagW, 18, 9, COLORS.primary);
        ctx.font = `600 10px ${SANS}`;
        ctx.fillStyle = "#fff";
        ctx.fillText("你的类型", cx + cellW / 2, cy + 53.5);
      }
    });

    ctx.font = `500 10.5px ${SANS}`;
    ctx.fillStyle = COLORS.faint;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(`${map.xLabel}：低 → 高`, startX + gridW / 2, startY + cellH * 2 + gap + 10);

    this.y += boxH + 8;
  }

  footer(pageNo: number, total: number) {
    const ctx = this.pages[pageNo - 1].ctx;
    const lineY = PAGE_H - MARGIN - 18;
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN, lineY + 0.5);
    ctx.lineTo(MARGIN + CONTENT_W, lineY + 0.5);
    ctx.stroke();
    ctx.font = `400 10px ${SANS}`;
    ctx.fillStyle = COLORS.faint;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(`${this.siteName} · 心理测评报告 · 结果仅供参考，请妥善保管`, MARGIN, lineY + 14);
    ctx.textAlign = "right";
    ctx.fillText(`${pageNo} / ${total}`, MARGIN + CONTENT_W, lineY + 14);
  }
}

function drawCover(doc: ReportCanvas, options: ReportPdfOptions, generatedAt: Date) {
  const ctx = doc.ctx;
  const bandH = 150;
  const gradient = ctx.createLinearGradient(0, 0, PAGE_W, bandH);
  gradient.addColorStop(0, COLORS.primary);
  gradient.addColorStop(1, COLORS.primaryDark);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, PAGE_W, bandH);
  ctx.beginPath();
  ctx.arc(PAGE_W - 40, -10, 120, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fill();

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(255,255,255,0.78)";
  ctx.font = `500 11px ${SANS}`;
  ctx.fillText("YOUR PSYCHOLOGICAL BASELINE · 个人专属测评报告", MARGIN, 36);
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 26px ${SERIF}`;
  ctx.fillText(`${options.siteName} · 心理测评报告`, MARGIN, 58);
  ctx.font = `400 12px ${SANS}`;
  ctx.fillStyle = "rgba(255,255,255,0.86)";
  const meta = [
    options.companyName ? options.companyName : "",
    `导出于 ${formatDateTime(generatedAt)}`,
    `共 ${options.sections.length} 个量表`,
  ]
    .filter(Boolean)
    .join("  ·  ");
  ctx.fillText(meta, MARGIN, 104);
  doc.y = bandH + 28;
}

function drawScoreSection(
  doc: ReportCanvas,
  item: VisualScore,
  label: string,
  preset: ReportVisualModel["preset"],
  depth = 0,
) {
  const indent = depth * 14;
  doc.scoreBlock(item, label, preset, indent);
  if (item.bands.length > 1 && depth === 0) {
    doc.text(
      `得分区间：${item.bands.map((band) => `${band.level}（${formatVisualScore(band.min)}–${formatVisualScore(band.max)}）`).join("；")}`,
      { size: 10.5, color: COLORS.faint, indent, gapAfter: 4 },
    );
  }
  if (item.markers.length) {
    doc.text(item.markers.map((marker) => marker.label).join("；"), { size: 10.5, color: COLORS.faint, indent, gapAfter: 4 });
  }
  if (item.intro) doc.text(`说明：${item.intro}`, { size: 11, color: COLORS.muted, indent, gapAfter: 4 });
  if (item.description) doc.text(`解读：${item.description}`, { size: 11.5, color: COLORS.text, indent, gapAfter: 4 });
  if (item.suggestions.length) {
    doc.text("建议项：", { size: 11.5, color: COLORS.text, weight: "600", indent, gapAfter: 2 });
  }
  item.suggestions.forEach((tip, index) => {
    doc.text(`${index + 1}. ${tip}`, { size: 11, color: COLORS.muted, indent: indent + 10, gapAfter: 2 });
  });
  doc.y += 6;
  item.children.forEach((child) => drawScoreSection(doc, child, `子维度 · ${child.title}`, preset, depth + 1));
}

function drawCalloutBox(doc: ReportCanvas, heading: string, body: string, bg: string, accentColor: string) {
  const text = String(body || "").trim();
  if (!text) return;
  doc.ctx.font = `400 11.5px ${SANS}`;
  const lines = wrapText(doc.ctx, text, CONTENT_W - 32);
  const boxH = lines.length * 19 + (heading ? 42 : 24);
  if (boxH < 240) {
    doc.ensure(boxH + 10);
    roundRect(doc.ctx, MARGIN, doc.y, CONTENT_W, boxH, 8, bg);
    roundRect(doc.ctx, MARGIN, doc.y, 3.5, boxH, 1.5, accentColor);
    doc.y += 12;
    if (heading) {
      doc.text(heading, { size: 12, color: COLORS.strong, weight: "700", serif: true, lineHeight: 18, indent: 16, gapAfter: 2 });
    }
    doc.text(text, { size: 11.5, color: COLORS.text, lineHeight: 19, indent: 16, width: CONTENT_W - 16 });
    doc.y += 18;
  } else {
    if (heading) doc.sectionHeading(heading);
    doc.text(text, { size: 11.5, color: COLORS.text, lineHeight: 19, gapAfter: 12 });
  }
}

function drawSection(doc: ReportCanvas, section: ReportPdfSection, index: number, total: number) {
  doc.setContinuation(section.title);
  doc.ensure(96);
  const ctx = doc.ctx;
  roundRect(ctx, MARGIN, doc.y, CONTENT_W, 4, 2, COLORS.primary);
  doc.y += 16;
  doc.text(total > 1 ? `量表 ${index + 1} / ${total}` : "测评量表", { size: 11, color: COLORS.primary, weight: "600", lineHeight: 16, gapAfter: 2 });
  doc.text(section.title, { size: 20, color: COLORS.strong, weight: "700", serif: true, lineHeight: 28, gapAfter: 4 });
  if (section.subtitle) doc.text(section.subtitle, { size: 12, color: COLORS.muted, lineHeight: 18, gapAfter: 2 });

  const completedDate = parseCompletedDate(section.completedAt);
  const variantTitle = String(section.result?.scoringVariant?.title || "").trim();
  const metaParts = [
    `报告编号 ${formatPdfReportNo(section.publicId)}`,
    completedDate ? `完成时间 ${formatDateTime(completedDate)}` : "",
    variantTitle ? `计分方案：${variantTitle}` : "",
  ].filter(Boolean);
  doc.text(metaParts.join("  ·  "), { size: 11, color: COLORS.faint, lineHeight: 16, gapAfter: 12 });

  if (section.reportIntro && section.reportIntro.trim()) {
    drawCalloutBox(doc, "测评说明", section.reportIntro, COLORS.subtleBg, COLORS.primary);
  }

  const model = section.result ? buildReportVisualModel(section.structure || {}, section.result) : null;
  const summary = model ? model.summary : (section.resultSummary || "").trim();
  if (summary) {
    drawCalloutBox(doc, "结果概览", summary, COLORS.warmLight, COLORS.primary);
  }

  if (model?.kind === "score" && model.hero) {
    doc.sectionHeading("量表得分与解读");
    drawScoreSection(doc, model.hero, "测评得分", model.preset);
  } else if (model?.kind === "profile") {
    if (model.hero) {
      doc.sectionHeading(`${model.hero.title || "总分"}解读`);
      drawScoreSection(doc, model.hero, model.hero.title || "总分", model.preset);
    }
    if (model.quadrants.length) {
      doc.sectionHeading("类型象限定位");
      doc.quadrants(model.quadrants);
    }
    if (model.overview === "radar" && model.radar.length >= 3) {
      doc.sectionHeading("心理画像");
      doc.radar(model.radar);
    } else if (model.overview === "bars" && model.bars.length > 0) {
      doc.sectionHeading("维度对比");
      doc.bars(model.bars, model.preset);
    }
    const items = model.groups.flatMap((group) => group.items);
    if (items.length) {
      doc.sectionHeading(items.length > 1 ? "各维度详解" : "结果详解");
      model.groups.forEach((group) => {
        if (group.title) doc.text(group.title, { size: 13.5, color: COLORS.strong, weight: "700", serif: true, gapAfter: 6 });
        group.items.forEach((item, itemIndex) => {
          const label = item.id.endsWith("-total") && item.title !== "总分" ? item.title : item.id.endsWith("-total") ? `${item.title}（量表总分）` : item.title;
          drawScoreSection(doc, item, label, model.preset);
          if (itemIndex < group.items.length - 1) doc.rule(12, "#F0EBE0");
        });
      });
    }
  } else if (model?.kind === "match" && model.match) {
    doc.sectionHeading("类型解读");
    doc.text(`你的结果：${model.match.title}`, { size: 14.5, color: COLORS.strong, weight: "700", serif: true, gapAfter: 6 });
    if (model.match.description) doc.text(model.match.description, { size: 12, color: COLORS.text, lineHeight: 20, gapAfter: 8 });
    if (model.match.suggestions.length) {
      doc.text("建议项：", { size: 11.5, color: COLORS.text, weight: "600", gapAfter: 2 });
    }
    model.match.suggestions.forEach((tip, i) => doc.text(`${i + 1}. ${tip}`, { size: 11, color: COLORS.muted, indent: 10, gapAfter: 2 }));
    if (model.match.shareText) doc.text(`「${model.match.shareText}」`, { size: 11, color: COLORS.primary, gapAfter: 8 });
    if (model.match.map) {
      doc.sectionHeading("类型坐标定位");
      doc.matchMap(model.match.map);
    }
  } else if (!summary) {
    doc.text("已成功提交本量表，详细解读请以页面结果为准。", { size: 12, color: COLORS.muted, gapAfter: 8 });
  }

  doc.y += 8;
  doc.ensure(60);
  doc.rule(10);
  doc.text(`关于本报告：${(section.disclaimer || "").trim() || DEFAULT_DISCLAIMER}`, { size: 10.5, color: COLORS.faint, lineHeight: 17 });
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<PdfImagePage> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("报告页面导出失败"));
          return;
        }
        blob.arrayBuffer().then(
          (buffer) => resolve({ jpeg: new Uint8Array(buffer), widthPx: canvas.width, heightPx: canvas.height }),
          reject,
        );
      },
      "image/jpeg",
      0.92,
    );
  });
}

/** 生成整份报告 PDF（每个量表从新的一页开始）。 */
export async function buildOnboardingReportPdf(options: ReportPdfOptions): Promise<Blob> {
  const sections = options.sections.filter(Boolean);
  if (!sections.length) throw new Error("暂无可下载的测评结果");
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined);
  }
  const doc = new ReportCanvas(options.siteName || "心安 EAP");
  drawCover(doc, { ...options, sections }, new Date());
  sections.forEach((section, index) => {
    if (index > 0) doc.newPage();
    drawSection(doc, section, index, sections.length);
  });
  const total = doc.pages.length;
  doc.pages.forEach((_, i) => doc.footer(i + 1, total));
  const images: PdfImagePage[] = [];
  for (const page of doc.pages) {
    images.push(await canvasToJpeg(page.canvas));
  }
  const bytes = buildImagePdf(images);
  // buildImagePdf 用 new Uint8Array(length) 构造，底层就是普通 ArrayBuffer（非 SharedArrayBuffer）
  return new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
}

/** 已知会拦截或无法可靠触发文件下载的内置浏览器 */
export type RestrictedInAppBrowserKind = "wechat" | "wxwork" | "dingtalk" | "feishu";

export function isWeChatBrowser() {
  return typeof navigator !== "undefined" && /MicroMessenger/i.test(navigator.userAgent || "");
}

/**
 * 检测当前是否在受限内置浏览器中。
 * 企业微信 UA 常同时含 wxwork 与 MicroMessenger，优先判为 wxwork。
 */
export function detectRestrictedInAppBrowser(): RestrictedInAppBrowserKind | null {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent || "";
  if (/wxwork/i.test(ua)) return "wxwork";
  if (/MicroMessenger/i.test(ua)) return "wechat";
  if (/DingTalk/i.test(ua)) return "dingtalk";
  if (/Lark|Feishu/i.test(ua)) return "feishu";
  return null;
}

export function isRestrictedInAppBrowser() {
  return detectRestrictedInAppBrowser() !== null;
}

/** 引导层文案：按 App 微调菜单说法，箭头统一指向视口右上 */
export function getOpenInBrowserGuideLines(
  kind: RestrictedInAppBrowserKind | null = detectRestrictedInAppBrowser(),
): string[] {
  switch (kind) {
    case "dingtalk":
      return ["请点击右上角菜单", "选择「浏览器打开」", "再下载报告"];
    case "feishu":
      return ["请点击右上角 ···", "选择「在浏览器打开」", "再下载报告"];
    case "wxwork":
      return ["请点击右上角 ···", "选择「在浏览器打开」", "再下载报告"];
    case "wechat":
    default:
      return ["请点击右上角 ···", "选择「在浏览器打开」", "再下载报告"];
  }
}

export function saveBlobAsFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function reportPdfFilename(siteName: string, sections: ReportPdfSection[], now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const head = sections.length === 1 ? sections[0].title : `${siteName || "心理测评"}`;
  return `${sanitizeFilename(head)}_测评报告_${stamp}.pdf`;
}

export async function downloadOnboardingReportPdf(options: ReportPdfOptions) {
  const blob = await buildOnboardingReportPdf(options);
  saveBlobAsFile(blob, reportPdfFilename(options.siteName, options.sections));
  return blob;
}
