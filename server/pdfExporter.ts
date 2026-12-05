import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import {
  CERTIFICATION_CATEGORY_LABELS,
  SKILL_CATEGORY_LABELS,
  SKILL_LEVEL_LABELS,
  type CareerInventory,
  type Certification,
  type Skill,
  type WorkProject,
} from '../src/types/career.ts';

export type PdfExportScope = 'all' | 'resume' | 'work' | 'certs_skills';

const VALID_SCOPES = new Set<PdfExportScope>(['all', 'resume', 'work', 'certs_skills']);

export function normalizePdfScope(raw: unknown): PdfExportScope {
  if (typeof raw === 'string' && VALID_SCOPES.has(raw as PdfExportScope)) {
    return raw as PdfExportScope;
  }
  return 'all';
}

const FONT_PATH = path.resolve(
  process.cwd(),
  'node_modules',
  '@fontpkg',
  'ip-aex-gothic',
  'IPAexGothic.ttf',
);

// A4 portrait dimensions in PDF points (72 pt/in)
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 42;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const MAX_Y = PAGE_HEIGHT - MARGIN_BOTTOM;

const COLORS = {
  ink: '#0F172A',
  body: '#1E293B',
  muted: '#475569',
  subtle: '#64748B',
  accent: '#1D4ED8',
  border: '#CBD5E1',
  borderLight: '#E2E8F0',
  headerFill: '#F1F5F9',
  tintFill: '#F8FAFC',
  valid: '#15803D',
  warn: '#B45309',
  danger: '#B91C1C',
};

const KINSOKU_NO_START = new Set([
  '、',
  '。',
  '，',
  '．',
  '・',
  '：',
  '；',
  '？',
  '！',
  '）',
  '」',
  '』',
  '】',
  '］',
  ')',
  ']',
  ',',
  '.',
  ':',
  ';',
  '!',
  '?',
]);

function formatYm(ym: string): string {
  if (!ym) return '—';
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  return `${m[1]}年${Number(m[2])}月`;
}

function formatPeriod(startYm: string, endYm: string, isOngoing: boolean): string {
  const start = startYm ? formatYm(startYm) : '未設定';
  const end = isOngoing ? '現在' : endYm ? formatYm(endYm) : '未設定';
  return `${start} 〜 ${end}`;
}

function getCertStatusText(expiresYm: string): { label: string; color: string } {
  if (!expiresYm) return { label: '無期限', color: COLORS.valid };
  const match = expiresYm.match(/^(\d{4})-(\d{2})$/);
  if (!match) return { label: '有効', color: COLORS.valid };
  const now = new Date();
  const curMonths = now.getFullYear() * 12 + (now.getMonth() + 1);
  const expMonths = Number(match[1]) * 12 + Number(match[2]);
  if (expMonths < curMonths) return { label: '期限切れ', color: COLORS.danger };
  if (expMonths - curMonths <= 6) return { label: '更新時期', color: COLORS.warn };
  return { label: '有効', color: COLORS.valid };
}

function decodeSupportedPhoto(dataUrl: string): Buffer | null {
  if (!dataUrl) return null;
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  try {
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length === 0 || buf.length > 2_000_000) return null;
    return buf;
  } catch {
    return null;
  }
}

/**
 * Character-accurate line wrapper for mixed Japanese & ASCII text.
 * Guarantees no line ever exceeds `maxWidth` horizontally (zero clipping).
 */
function wrapText(
  doc: PDFKit.PDFDocument,
  rawText: string,
  maxWidth: number,
  fontSize: number,
): string[] {
  const normalized = (rawText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized) return [''];

  doc.fontSize(fontSize);
  const safeMax = Math.max(24, maxWidth);
  const result: string[] = [];

  for (const paragraph of normalized.split('\n')) {
    if (paragraph.length === 0) {
      result.push('');
      continue;
    }

    const chars = Array.from(paragraph);
    let current = '';

    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const candidate = current + ch;
      if (doc.widthOfString(candidate) <= safeMax) {
        current = candidate;
      } else {
        if (current.length === 0) {
          // Single character wider than box (extremely rare), emit to prevent infinite loop
          result.push(ch);
          current = '';
          continue;
        }

        // Mild kinsoku handling: avoid starting next line with closing punctuation if feasible
        if (KINSOKU_NO_START.has(ch) && current.length > 2) {
          const prevChar = current[current.length - 1];
          const trimmed = current.slice(0, -1);
          if (doc.widthOfString(prevChar + ch) <= safeMax) {
            result.push(trimmed);
            current = prevChar + ch;
            continue;
          }
        }

        // Prefer breaking at ASCII space when wrapping long English phrases
        const lastSpace = current.lastIndexOf(' ');
        if (lastSpace > Math.floor(current.length * 0.55) && /[A-Za-z0-9]/.test(ch)) {
          result.push(current.slice(0, lastSpace));
          current = current.slice(lastSpace + 1) + ch;
        } else {
          result.push(current);
          current = ch === ' ' ? '' : ch;
        }
      }
    }

    if (current.length > 0) {
      result.push(current);
    }
  }

  return result.length > 0 ? result : [''];
}

class PdfLayoutWriter {
  public doc: PDFKit.PDFDocument;
  public y: number = MARGIN_TOP;
  private documentTitle: string;
  private dateLabel: string;

  constructor(documentTitle: string) {
    this.documentTitle = documentTitle;
    const now = new Date();
    this.dateLabel = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 作成`;

    this.doc = new PDFDocument({
      size: 'A4',
      margins: { top: MARGIN_TOP, bottom: MARGIN_BOTTOM, left: MARGIN_X, right: MARGIN_X },
      bufferPages: true,
      autoFirstPage: true,
      info: {
        Title: documentTitle,
        Creator: 'CareerStack',
      },
    });

    if (!fs.existsSync(FONT_PATH)) {
      throw new Error('日本語フォントファイル（IPAexGothic.ttf）が見つかりません。');
    }
    this.doc.registerFont('JP', FONT_PATH);
    this.doc.font('JP');
  }

  public addPage(): void {
    this.doc.addPage({
      size: 'A4',
      margins: { top: MARGIN_TOP, bottom: MARGIN_BOTTOM, left: MARGIN_X, right: MARGIN_X },
    });
    this.doc.font('JP');
    this.y = MARGIN_TOP;
  }

  public ensureSpace(neededHeight: number): void {
    if (this.y + neededHeight > MAX_Y && this.y > MARGIN_TOP + 4) {
      this.addPage();
    }
  }

  public drawDocumentBanner(title: string, subtitle?: string): void {
    const dateColW = 108;
    const titleMaxW = CONTENT_WIDTH - dateColW - 8;
    const titleLines = wrapText(this.doc, title, titleMaxW, 14.5);

    this.drawWrappedLines(titleLines, MARGIN_X, this.y, 14.5, 20, COLORS.ink, 'left', titleMaxW);

    this.doc
      .font('JP')
      .fontSize(8)
      .fillColor(COLORS.subtle)
      .text(this.dateLabel, MARGIN_X + CONTENT_WIDTH - dateColW, this.y + 4, {
        width: dateColW,
        align: 'right',
        lineBreak: false,
      });

    this.y += Math.max(22, titleLines.length * 20 + 2);
    if (subtitle) {
      const subLines = wrapText(this.doc, subtitle, CONTENT_WIDTH, 8.5);
      this.drawWrappedLines(subLines, MARGIN_X, this.y, 8.5, 13, COLORS.muted, 'left', CONTENT_WIDTH);
      this.y += subLines.length * 13 + 4;
    }

    this.doc
      .strokeColor(COLORS.ink)
      .lineWidth(1.5)
      .moveTo(MARGIN_X, this.y)
      .lineTo(MARGIN_X + CONTENT_WIDTH, this.y)
      .stroke();

    this.y += 14;
  }

  public drawSectionTitle(title: string, minFollowingSpace = 56): void {
    this.ensureSpace(24 + minFollowingSpace);

    this.doc
      .font('JP')
      .fontSize(11)
      .fillColor(COLORS.ink)
      .text(title, MARGIN_X, this.y, { lineBreak: false });

    this.y += 16;

    this.doc
      .strokeColor(COLORS.accent)
      .lineWidth(1.2)
      .moveTo(MARGIN_X, this.y)
      .lineTo(MARGIN_X + 42, this.y)
      .stroke();

    this.doc
      .strokeColor(COLORS.border)
      .lineWidth(0.6)
      .moveTo(MARGIN_X + 42, this.y)
      .lineTo(MARGIN_X + CONTENT_WIDTH, this.y)
      .stroke();

    this.y += 10;
  }

  public drawWrappedLines(
    lines: string[],
    x: number,
    y: number,
    fontSize: number,
    lineHeight: number,
    color: string,
    align: 'left' | 'right' | 'center' = 'left',
    width?: number,
  ): void {
    this.doc.font('JP').fontSize(fontSize).fillColor(color);
    let cy = y;
    for (const line of lines) {
      if (line.length > 0) {
        this.doc.text(line, x, cy, {
          width: width ?? CONTENT_WIDTH,
          align,
          lineBreak: false,
        });
      }
      cy += lineHeight;
    }
  }

  /**
   * Draws a bordered labeled prose box that flows gracefully across pages
   * without ever clipping or losing a single line of text.
   */
  public drawFlowingLabeledBox(label: string, text: string): void {
    const contentText = text.trim() || '（記載なし）';
    const fontSize = 8.5;
    const lineHeight = 13.5;
    const padX = 10;
    const padY = 8;
    const innerWidth = CONTENT_WIDTH - padX * 2;
    const lines = wrapText(this.doc, contentText, innerWidth, fontSize);

    const headerHeight = 19;
    this.ensureSpace(headerHeight + padY * 2 + lineHeight * Math.min(lines.length, 3));

    // Draw box label header bar
    this.doc
      .rect(MARGIN_X, this.y, CONTENT_WIDTH, headerHeight)
      .fillAndStroke(COLORS.headerFill, COLORS.border);
    this.doc
      .font('JP')
      .fontSize(8.5)
      .fillColor(COLORS.ink)
      .text(label, MARGIN_X + padX, this.y + 5, { lineBreak: false });
    this.y += headerHeight;

    // Flow lines across pages cleanly in bordered chunks
    let idx = 0;
    while (idx < lines.length) {
      const available = MAX_Y - this.y - padY * 2;
      const linesFit = Math.max(1, Math.floor(available / lineHeight));

      if (available < lineHeight && this.y > MARGIN_TOP + 20) {
        this.addPage();
        // Repeat continuation header
        this.doc
          .rect(MARGIN_X, this.y, CONTENT_WIDTH, headerHeight)
          .fillAndStroke(COLORS.headerFill, COLORS.border);
        this.doc
          .font('JP')
          .fontSize(8.5)
          .fillColor(COLORS.muted)
          .text(`${label}（続き）`, MARGIN_X + padX, this.y + 5, { lineBreak: false });
        this.y += headerHeight;
        continue;
      }

      const slice = lines.slice(idx, idx + linesFit);
      const chunkHeight = slice.length * lineHeight + padY * 2;

      this.doc
        .rect(MARGIN_X, this.y, CONTENT_WIDTH, chunkHeight)
        .strokeColor(COLORS.border)
        .lineWidth(0.6)
        .stroke();

      this.drawWrappedLines(
        slice,
        MARGIN_X + padX,
        this.y + padY,
        fontSize,
        lineHeight,
        text.trim() ? COLORS.body : COLORS.subtle,
        'left',
        innerWidth,
      );

      this.y += chunkHeight;
      idx += slice.length;

      if (idx < lines.length) {
        this.addPage();
        this.doc
          .rect(MARGIN_X, this.y, CONTENT_WIDTH, headerHeight)
          .fillAndStroke(COLORS.headerFill, COLORS.border);
        this.doc
          .font('JP')
          .fontSize(8.5)
          .fillColor(COLORS.muted)
          .text(`${label}（続き）`, MARGIN_X + padX, this.y + 5, { lineBreak: false });
        this.y += headerHeight;
      }
    }

    this.y += 10;
  }

  /**
   * Draws a multi-column table with exact per-cell wrapped heights, automatic
   * page breaks between rows, and repeated column headers on continuation pages.
   */
  public drawTable(
    columns: Array<{
      header: string;
      width: number;
      align?: 'left' | 'right' | 'center';
    }>,
    rows: Array<Array<{ text: string; color?: string }>>,
    options?: { fontSize?: number; emptyText?: string },
  ): void {
    const fontSize = options?.fontSize ?? 8;
    const lineHeight = fontSize + 4.5;
    const padX = 6;
    const padY = 5.5;
    const headerHeight = 20;

    const drawHeaderRow = () => {
      let x = MARGIN_X;
      this.doc
        .rect(MARGIN_X, this.y, CONTENT_WIDTH, headerHeight)
        .fillAndStroke(COLORS.headerFill, COLORS.border);
      this.doc.font('JP').fontSize(8).fillColor(COLORS.ink);

      for (const col of columns) {
        this.doc.text(col.header, x + padX, this.y + 5.5, {
          width: col.width - padX * 2,
          align: col.align ?? 'left',
          lineBreak: false,
        });
        if (x > MARGIN_X) {
          this.doc
            .strokeColor(COLORS.border)
            .lineWidth(0.5)
            .moveTo(x, this.y)
            .lineTo(x, this.y + headerHeight)
            .stroke();
        }
        x += col.width;
      }
      this.y += headerHeight;
    };

    if (rows.length === 0) {
      this.ensureSpace(headerHeight + 26);
      drawHeaderRow();
      this.doc
        .rect(MARGIN_X, this.y, CONTENT_WIDTH, 24)
        .strokeColor(COLORS.border)
        .lineWidth(0.6)
        .stroke();
      this.doc
        .font('JP')
        .fontSize(8)
        .fillColor(COLORS.subtle)
        .text(options?.emptyText ?? '登録なし', MARGIN_X + padX, this.y + 7, {
          lineBreak: false,
        });
      this.y += 34;
      return;
    }

    // Pre-wrap first row to ensure header + first row stay together
    const firstRowPrepared = rows[0].map((cell, i) => ({
      lines: wrapText(this.doc, cell.text, columns[i].width - padX * 2, fontSize),
      color: cell.color ?? COLORS.body,
    }));
    const firstRowHeight =
      Math.max(...firstRowPrepared.map((c) => c.lines.length)) * lineHeight + padY * 2;
    this.ensureSpace(headerHeight + Math.min(firstRowHeight, 120));
    drawHeaderRow();

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      const prepared = row.map((cell, i) => ({
        lines: wrapText(this.doc, cell.text, columns[i].width - padX * 2, fontSize),
        color: cell.color ?? COLORS.body,
      }));
      const maxLines = Math.max(1, ...prepared.map((c) => c.lines.length));
      const rowHeight = maxLines * lineHeight + padY * 2;

      // Handle very tall row gracefully (chunk if taller than full page)
      if (this.y + rowHeight > MAX_Y) {
        if (this.y > MARGIN_TOP + headerHeight + 4) {
          this.addPage();
          drawHeaderRow();
        }
      }

      // If single row STILL exceeds page height, split lines safely across pages
      let lineOffset = 0;
      while (lineOffset < maxLines) {
        const availLines = Math.max(1, Math.floor((MAX_Y - this.y - padY * 2) / lineHeight));
        const take = Math.min(availLines, maxLines - lineOffset);
        const chunkH = take * lineHeight + padY * 2;

        // Subtle zebra shading on odd rows
        if (rIdx % 2 === 1) {
          this.doc
            .rect(MARGIN_X, this.y, CONTENT_WIDTH, chunkH)
            .fill(COLORS.tintFill);
        }

        this.doc
          .rect(MARGIN_X, this.y, CONTENT_WIDTH, chunkH)
          .strokeColor(COLORS.border)
          .lineWidth(0.55)
          .stroke();

        let x = MARGIN_X;
        for (let cIdx = 0; cIdx < columns.length; cIdx++) {
          const col = columns[cIdx];
          if (cIdx > 0) {
            this.doc
              .strokeColor(COLORS.borderLight)
              .lineWidth(0.5)
              .moveTo(x, this.y)
              .lineTo(x, this.y + chunkH)
              .stroke();
          }
          const cellSlice = prepared[cIdx].lines.slice(lineOffset, lineOffset + take);
          this.drawWrappedLines(
            cellSlice,
            x + padX,
            this.y + padY,
            fontSize,
            lineHeight,
            prepared[cIdx].color,
            col.align ?? 'left',
            col.width - padX * 2,
          );
          x += col.width;
        }

        this.y += chunkH;
        lineOffset += take;

        if (lineOffset < maxLines) {
          this.addPage();
          drawHeaderRow();
        }
      }
    }

    this.y += 12;
  }

  public finalizeFooters(): Promise<Buffer> {
    const range = this.doc.bufferedPageRange();
    const totalPages = range.count;

    for (let i = range.start; i < range.start + totalPages; i++) {
      this.doc.switchToPage(i);
      const savedBottomMargin = this.doc.page.margins.bottom;
      this.doc.page.margins.bottom = 0;

      const footerY = PAGE_HEIGHT - 30;
      const pageNumLabel = `${i - range.start + 1} / ${totalPages}`;

      this.doc
        .strokeColor(COLORS.borderLight)
        .lineWidth(0.5)
        .moveTo(MARGIN_X, footerY - 6)
        .lineTo(MARGIN_X + CONTENT_WIDTH, footerY - 6)
        .stroke();

      this.doc
        .font('JP')
        .fontSize(7.5)
        .fillColor(COLORS.subtle)
        .text(this.documentTitle, MARGIN_X, footerY, {
          lineBreak: false,
        });

      const pageNumWidth = this.doc.widthOfString(pageNumLabel);
      this.doc.text(pageNumLabel, MARGIN_X + CONTENT_WIDTH - pageNumWidth, footerY, {
        lineBreak: false,
      });

      this.doc.page.margins.bottom = savedBottomMargin;
    }

    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      this.doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      this.doc.on('end', () => resolve(Buffer.concat(chunks)));
      this.doc.on('error', reject);
      this.doc.end();
    });
  }
}

function renderResumeSection(writer: PdfLayoutWriter, inv: CareerInventory): void {
  const p = inv.resumeProfile;
  const doc = writer.doc;

  writer.drawSectionTitle('履歴書（基本情報・学歴・職歴）', 130);

  // Profile grid + optional photo column on right
  const photoBuf = decodeSupportedPhoto(p.photoDataUrl);
  const photoBoxW = 82;
  const photoGap = 12;
  const infoW = photoBuf ? CONTENT_WIDTH - photoBoxW - photoGap : CONTENT_WIDTH;

  const profileRows: Array<{ label: string; value: string }> = [
    {
      label: '氏名（ふりがな）',
      value: `${p.fullName || '（未入力）'}${p.furigana ? `（${p.furigana}）` : ''}`,
    },
    {
      label: '生年月日 / 性別',
      value: `${p.birthDate || '—'}  /  ${p.gender || '—'}`,
    },
    {
      label: '現住所',
      value:
        `${p.postalCode ? `〒${p.postalCode} ` : ''}${p.address || '—'}` +
        (p.nearestStation ? `（最寄り駅: ${p.nearestStation}）` : ''),
    },
    {
      label: '連絡先',
      value: `Email: ${p.email || '—'}   /   TEL: ${p.phone || '—'}`,
    },
  ];

  if (p.githubUrl || p.portfolioUrl) {
    profileRows.push({
      label: 'GitHub / ポートフォリオ',
      value: [p.githubUrl, p.portfolioUrl].filter(Boolean).join('\n'),
    });
  }

  const labelColW = 104;
  const valueColW = infoW - labelColW;
  const fontSize = 8.5;
  const lineHeight = 13;
  const padX = 6;
  const padY = 5;

  const preparedRows = profileRows.map((row) => {
    const valLines = wrapText(doc, row.value, valueColW - padX * 2, fontSize);
    const height = Math.max(1, valLines.length) * lineHeight + padY * 2;
    return { label: row.label, valLines, height };
  });

  const totalInfoHeight = preparedRows.reduce((sum, r) => sum + r.height, 0);
  const blockHeight = Math.max(totalInfoHeight, photoBuf ? 106 : 0);
  writer.ensureSpace(blockHeight + 12);

  const startY = writer.y;
  let cy = startY;

  for (const row of preparedRows) {
    doc
      .rect(MARGIN_X, cy, labelColW, row.height)
      .fillAndStroke(COLORS.headerFill, COLORS.border);
    doc
      .rect(MARGIN_X + labelColW, cy, valueColW, row.height)
      .strokeColor(COLORS.border)
      .lineWidth(0.55)
      .stroke();

    doc
      .font('JP')
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(row.label, MARGIN_X + padX, cy + padY + 0.5, {
        width: labelColW - padX * 2,
        lineBreak: false,
      });

    writer.drawWrappedLines(
      row.valLines,
      MARGIN_X + labelColW + padX,
      cy + padY,
      fontSize,
      lineHeight,
      COLORS.ink,
      'left',
      valueColW - padX * 2,
    );

    cy += row.height;
  }

  if (photoBuf) {
    const photoX = MARGIN_X + infoW + photoGap;
    const photoH = 104;
    doc
      .rect(photoX, startY, photoBoxW, photoH)
      .strokeColor(COLORS.border)
      .lineWidth(0.7)
      .stroke();
    try {
      doc.image(photoBuf, photoX + 3, startY + 3, {
        fit: [photoBoxW - 6, photoH - 6],
        align: 'center',
        valign: 'center',
      });
    } catch {
      doc
        .font('JP')
        .fontSize(7.5)
        .fillColor(COLORS.subtle)
        .text('写真', photoX, startY + 46, { width: photoBoxW, align: 'center', lineBreak: false });
    }
  }

  writer.y = startY + blockHeight + 12;

  // Education & Career Timeline Table
  const edu = inv.resumeEntries.filter((e) => e.entryType === 'education');
  const car = inv.resumeEntries.filter((e) => e.entryType === 'career');

  const historyRows: Array<Array<{ text: string; color?: string }>> = [];
  for (const e of edu) {
    historyRows.push([
      { text: '学歴', color: COLORS.muted },
      { text: formatYm(e.yearMonth), color: COLORS.body },
      { text: e.description || '—', color: COLORS.ink },
    ]);
  }
  for (const e of car) {
    historyRows.push([
      { text: '職歴', color: COLORS.accent },
      { text: formatYm(e.yearMonth), color: COLORS.body },
      { text: e.description || '—', color: COLORS.ink },
    ]);
  }

  writer.drawTable(
    [
      { header: '区分', width: 46, align: 'center' },
      { header: '年月', width: 78, align: 'left' },
      { header: '学歴・職歴内容', width: CONTENT_WIDTH - 46 - 78, align: 'left' },
    ],
    historyRows,
    { emptyText: '学歴・職歴の登録がありません。' },
  );

  writer.drawFlowingLabeledBox('自己PR', p.selfPr);
  writer.drawFlowingLabeledBox('志望動機・今後のキャリア志向', p.careerVision);
}

function renderProjectCard(writer: PdfLayoutWriter, proj: WorkProject, index: number): void {
  const doc = writer.doc;
  const padX = 10;
  const innerW = CONTENT_WIDTH - padX * 2;

  const titleText = `${String(index + 1).padStart(2, '0')}. ${proj.projectName || '（プロジェクト名未設定）'}`;
  const titleLines = wrapText(doc, titleText, innerW, 10);

  const metaText = [
    proj.companyName || '所属企業未設定',
    formatPeriod(proj.startYm, proj.endYm, proj.isOngoing),
    proj.role ? `役割: ${proj.role}` : '',
    proj.teamSize ? `規模: ${proj.teamSize}` : '',
  ]
    .filter(Boolean)
    .join('  /  ');
  const metaLines = wrapText(doc, metaText, innerW, 8);

  const phasesText = `担当工程: ${proj.phases.length > 0 ? proj.phases.join(' / ') : '未設定'}`;
  const phasesLines = wrapText(doc, phasesText, innerW, 8);

  const techText = `使用技術: ${proj.techStack.length > 0 ? proj.techStack.join(', ') : '未設定'}`;
  const techLines = wrapText(doc, techText, innerW, 8);

  const overviewLines = wrapText(doc, proj.overview || '（記載なし）', innerW, 8.5);
  const achieveLines = wrapText(doc, proj.achievements || '（記載なし）', innerW, 8.5);

  const headerBlockH =
    8 + titleLines.length * 14.5 + 3 + metaLines.length * 12 + 8;
  const specBlockH =
    6 + phasesLines.length * 12 + 3 + techLines.length * 12 + 6;
  const bodyEstimateH =
    18 + overviewLines.length * 13.5 + 18 + achieveLines.length * 13.5 + 16;
  const totalProjectH = headerBlockH + specBlockH + bodyEstimateH;

  // Keep whole project intact on one page whenever it fits cleanly on a single page
  if (totalProjectH <= MAX_Y - MARGIN_TOP && writer.y + totalProjectH > MAX_Y) {
    writer.addPage();
  } else {
    // Otherwise ensure header + spec + at least 3 body lines don't orphan
    writer.ensureSpace(headerBlockH + specBlockH + 46);
  }

  // 1. Project Header Band
  doc
    .rect(MARGIN_X, writer.y, CONTENT_WIDTH, headerBlockH)
    .fillAndStroke(COLORS.headerFill, COLORS.border);

  writer.drawWrappedLines(
    titleLines,
    MARGIN_X + padX,
    writer.y + 8,
    10,
    14.5,
    COLORS.ink,
    'left',
    innerW,
  );
  writer.drawWrappedLines(
    metaLines,
    MARGIN_X + padX,
    writer.y + 8 + titleLines.length * 14.5 + 3,
    8,
    12,
    COLORS.muted,
    'left',
    innerW,
  );
  writer.y += headerBlockH;

  // 2. Phases & Tech Stack Strip
  doc
    .rect(MARGIN_X, writer.y, CONTENT_WIDTH, specBlockH)
    .fillAndStroke(COLORS.tintFill, COLORS.border);
  writer.drawWrappedLines(
    phasesLines,
    MARGIN_X + padX,
    writer.y + 6,
    8,
    12,
    COLORS.body,
    'left',
    innerW,
  );
  writer.drawWrappedLines(
    techLines,
    MARGIN_X + padX,
    writer.y + 6 + phasesLines.length * 12 + 3,
    8,
    12,
    COLORS.body,
    'left',
    innerW,
  );
  writer.y += specBlockH;

  // 3. Flowing Overview & Achievements (guaranteed zero clipping even for long narratives)
  const drawSubNarrative = (subLabel: string, lines: string[], isEmpty: boolean) => {
    const lineHeight = 13.5;
    const subHeaderH = 16;
    let idx = 0;

    while (idx < lines.length) {
      const labelH = idx === 0 ? subHeaderH : 14;
      const padY = 6;
      const avail = MAX_Y - writer.y - labelH - padY * 2;

      if (avail < lineHeight && writer.y > MARGIN_TOP + 20) {
        writer.addPage();
        continue;
      }

      const fitCount = Math.max(1, Math.floor((MAX_Y - writer.y - labelH - padY * 2) / lineHeight));
      const slice = lines.slice(idx, idx + fitCount);
      const boxH = labelH + slice.length * lineHeight + padY * 2;

      doc
        .rect(MARGIN_X, writer.y, CONTENT_WIDTH, boxH)
        .strokeColor(COLORS.border)
        .lineWidth(0.55)
        .stroke();

      doc
        .font('JP')
        .fontSize(8)
        .fillColor(COLORS.accent)
        .text(idx === 0 ? subLabel : `${subLabel}（続き）`, MARGIN_X + padX, writer.y + padY, {
          lineBreak: false,
        });

      writer.drawWrappedLines(
        slice,
        MARGIN_X + padX,
        writer.y + padY + labelH,
        8.5,
        lineHeight,
        isEmpty ? COLORS.subtle : COLORS.body,
        'left',
        innerW,
      );

      writer.y += boxH;
      idx += slice.length;

      if (idx < lines.length) {
        writer.addPage();
      }
    }
  };

  drawSubNarrative('■ プロジェクト概要・担当業務', overviewLines, !proj.overview.trim());
  drawSubNarrative('■ 工夫した点・定量的な成果', achieveLines, !proj.achievements.trim());

  writer.y += 12;
}

function renderWorkHistorySection(writer: PdfLayoutWriter, inv: CareerInventory): void {
  writer.drawSectionTitle('職務経歴書（職務要約・参画プロジェクト）', 90);

  writer.drawFlowingLabeledBox('職務要約', inv.workSummary.summaryText);
  writer.drawFlowingLabeledBox('活かせる経験・知識・技術', inv.workSummary.coreStrengths);

  if (inv.workSummary.preferredRoles.trim()) {
    writer.drawFlowingLabeledBox('希望ポジション・働き方メモ', inv.workSummary.preferredRoles);
  }

  writer.drawSectionTitle(`参画プロジェクト一覧（全 ${inv.workProjects.length} 件）`, 90);

  if (inv.workProjects.length === 0) {
    writer.drawFlowingLabeledBox('参画プロジェクト', '参画プロジェクトの登録がありません。');
    return;
  }

  inv.workProjects.forEach((proj, idx) => {
    renderProjectCard(writer, proj, idx);
  });
}

function renderCertificationsSection(writer: PdfLayoutWriter, certs: Certification[]): void {
  writer.drawSectionTitle(`保有資格（全 ${certs.length} 件）`, 80);

  const rows = certs.map((c) => {
    const status = getCertStatusText(c.expiresYm);
    const expiryText = c.expiresYm ? `${formatYm(c.expiresYm)}\n(${status.label})` : '無期限';
    const nameWithNotes = c.notes
      ? `${c.name}\n${c.notes}`
      : c.name;

    return [
      { text: formatYm(c.acquiredYm), color: COLORS.body },
      { text: CERTIFICATION_CATEGORY_LABELS[c.category], color: COLORS.muted },
      { text: nameWithNotes, color: COLORS.ink },
      { text: c.issuer || '—', color: COLORS.body },
      { text: expiryText, color: status.color },
      { text: c.credentialId || '—', color: COLORS.muted },
    ];
  });

  writer.drawTable(
    [
      { header: '取得年月', width: 62 },
      { header: 'カテゴリ', width: 66 },
      { header: '資格名・メモ', width: 152 },
      { header: '発行機関', width: 88 },
      { header: '有効期限', width: 62 },
      { header: '認定番号', width: CONTENT_WIDTH - (62 + 66 + 152 + 88 + 62) },
    ],
    rows,
    { fontSize: 7.8, emptyText: '保有資格の登録がありません。' },
  );
}

function renderSkillsSection(writer: PdfLayoutWriter, skills: Skill[]): void {
  writer.drawSectionTitle(`保有スキル（全 ${skills.length} 件）`, 80);

  const rows = skills.map((s) => [
    { text: SKILL_CATEGORY_LABELS[s.category], color: COLORS.muted },
    { text: s.name, color: COLORS.ink },
    { text: `${s.years.toFixed(1)}年`, color: COLORS.ink },
    { text: `Lv.${s.level}\n${SKILL_LEVEL_LABELS[s.level]}`, color: COLORS.accent },
    { text: s.lastUsedYear || '—', color: COLORS.body },
    { text: s.notes || '—', color: COLORS.body },
  ]);

  writer.drawTable(
    [
      { header: 'カテゴリ', width: 88 },
      { header: 'スキル名', width: 92 },
      { header: '経験年数', width: 44, align: 'right' },
      { header: '熟練度', width: 92 },
      { header: '最終利用', width: 44, align: 'center' },
      { header: '実務での利用範囲・メモ', width: CONTENT_WIDTH - (88 + 92 + 44 + 92 + 44) },
    ],
    rows,
    { fontSize: 7.8, emptyText: '保有スキルの登録がありません。' },
  );
}

export async function generateCareerPdf(
  inventory: CareerInventory,
  scope: PdfExportScope = 'all',
): Promise<{ buffer: Buffer; filename: string }> {
  const today = new Date().toISOString().slice(0, 10);
  const fullName = inventory.resumeProfile.fullName?.trim();

  const titleByScope: Record<PdfExportScope, string> = {
    all: 'キャリア棚卸しシート',
    resume: '履 歴 書',
    work: '職 務 経 歴 書',
    certs_skills: '保有資格・保有スキルシート',
  };

  const subtitleDetailByScope: Record<PdfExportScope, string> = {
    all: '履歴書・職務経歴書・保有資格・保有スキル',
    resume: '',
    work: '',
    certs_skills: '',
  };

  const filePrefixByScope: Record<PdfExportScope, string> = {
    all: 'career_inventory',
    resume: 'resume',
    work: 'work_history',
    certs_skills: 'certifications_skills',
  };

  const docTitle = titleByScope[scope];
  const writer = new PdfLayoutWriter(
    fullName ? `${docTitle} — ${fullName}` : docTitle,
  );

  const bannerSubtitle = [
    fullName ? `氏名: ${fullName}` : '',
    subtitleDetailByScope[scope],
  ]
    .filter(Boolean)
    .join('  /  ');

  writer.drawDocumentBanner(docTitle, bannerSubtitle || undefined);

  if (scope === 'resume') {
    renderResumeSection(writer, inventory);
  } else if (scope === 'work') {
    renderWorkHistorySection(writer, inventory);
  } else if (scope === 'certs_skills') {
    renderCertificationsSection(writer, inventory.certifications);
    renderSkillsSection(writer, inventory.skills);
  } else {
    renderResumeSection(writer, inventory);
    writer.addPage();
    renderWorkHistorySection(writer, inventory);
    writer.addPage();
    renderCertificationsSection(writer, inventory.certifications);
    renderSkillsSection(writer, inventory.skills);
  }

  const buffer = await writer.finalizeFooters();
  return {
    buffer,
    filename: `${filePrefixByScope[scope]}_${today}.pdf`,
  };
}
