import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import {
  CERTIFICATION_CATEGORY_LABELS,
  SKILL_CATEGORY_LABELS,
  SKILL_LEVEL_LABELS,
  type CareerInventory,
  type Certification,
  type Skill,
  type WorkProject,
} from '../src/types/career.ts';
import type { PdfExportScope } from './pdfExporter.ts';

const FONT_JA = 'Yu Gothic';
const FONT_ASCII = 'Calibri';

// A4 portrait: 210mm x 297mm = 11906 x 16838 twips; margins 18mm = 1020 twips
const PAGE_WIDTH_DXA = 11906;
const PAGE_HEIGHT_DXA = 16838;
const MARGIN_DXA = 1020;
const CONTENT_WIDTH_DXA = PAGE_WIDTH_DXA - MARGIN_DXA * 2; // 9866 twips

const COLOR = {
  ink: '0F172A',
  body: '1E293B',
  muted: '475569',
  subtle: '64748B',
  accent: '1D4ED8',
  border: 'CBD5E1',
  borderLight: 'E2E8F0',
  headerFill: 'F1F5F9',
  tintFill: 'F8FAFC',
  valid: '15803D',
  warn: 'B45309',
  danger: 'B91C1C',
};

const CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
  left: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
  right: { style: BorderStyle.SINGLE, size: 4, color: COLOR.border },
};

const CELL_MARGINS = {
  top: 80,
  bottom: 80,
  left: 110,
  right: 110,
};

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

function getCertStatus(expiresYm: string): { label: string; color: string } {
  if (!expiresYm) return { label: '無期限', color: COLOR.valid };
  const match = expiresYm.match(/^(\d{4})-(\d{2})$/);
  if (!match) return { label: '有効', color: COLOR.valid };
  const now = new Date();
  const curMonths = now.getFullYear() * 12 + (now.getMonth() + 1);
  const expMonths = Number(match[1]) * 12 + Number(match[2]);
  if (expMonths < curMonths) return { label: '期限切れ', color: COLOR.danger };
  if (expMonths - curMonths <= 6) return { label: '更新時期', color: COLOR.warn };
  return { label: '有効', color: COLOR.valid };
}

function decodePhotoForDocx(dataUrl: string): { data: Buffer; type: 'png' | 'jpg' } | null {
  if (!dataUrl) return null;
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  try {
    const data = Buffer.from(match[2], 'base64');
    if (data.length < 32 || data.length > 2_000_000) return null;
    const type: 'png' | 'jpg' = match[1] === 'png' ? 'png' : 'jpg';
    return { data, type };
  } catch {
    return null;
  }
}

function textRun(
  text: string,
  opts?: { bold?: boolean; size?: number; color?: string },
): TextRun {
  return new TextRun({
    text,
    bold: opts?.bold ?? false,
    size: opts?.size ?? 19, // half-points: 19 = 9.5pt
    color: opts?.color ?? COLOR.body,
    font: {
      ascii: FONT_ASCII,
      hAnsi: FONT_ASCII,
      eastAsia: FONT_JA,
      cs: FONT_ASCII,
    },
  });
}

function multilineParagraphs(
  text: string,
  opts?: { size?: number; color?: string; bold?: boolean },
): Paragraph[] {
  const normalized = (text || '—').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  return lines.map(
    (line, idx) =>
      new Paragraph({
        spacing: {
          before: idx === 0 ? 0 : 25,
          after: idx === lines.length - 1 ? 0 : 25,
          line: 290,
        },
        children: [textRun(line, opts)],
      }),
  );
}

function makeCell(
  widthDxa: number,
  children: Paragraph[],
  opts?: {
    shading?: string;
    verticalAlign?: 'top' | 'center' | 'bottom';
    columnSpan?: number;
    rowSpan?: number;
  },
): TableCell {
  return new TableCell({
    width: { size: widthDxa, type: WidthType.DXA },
    columnSpan: opts?.columnSpan,
    rowSpan: opts?.rowSpan,
    verticalAlign: opts?.verticalAlign ?? VerticalAlign.TOP,
    borders: CELL_BORDERS,
    margins: CELL_MARGINS,
    shading: opts?.shading
      ? { type: ShadingType.CLEAR, color: 'auto', fill: opts.shading }
      : undefined,
    children,
  });
}

function makeDocTitleBanner(title: string, subtitle: string, dateStr: string): Paragraph[] {
  return [
    new Paragraph({
      spacing: { before: 0, after: 60 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 12, color: COLOR.accent, space: 6 },
      },
      children: [
        textRun(title, { bold: true, size: 32, color: COLOR.ink }),
        textRun(`    作成日: ${dateStr}`, { size: 17, color: COLOR.subtle }),
      ],
    }),
    new Paragraph({
      spacing: { before: 40, after: 180 },
      children: [textRun(subtitle, { size: 18, color: COLOR.muted })],
    }),
  ];
}

function makeSectionHeading(title: string): Paragraph {
  return new Paragraph({
    spacing: { before: 220, after: 100 },
    keepNext: true,
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 6, color: COLOR.border, space: 4 },
    },
    children: [textRun(title, { bold: true, size: 23, color: COLOR.ink })],
  });
}

function buildResumeBlocks(inventory: CareerInventory, dateStr: string): Array<Paragraph | Table> {
  const blocks: Array<Paragraph | Table> = [];
  const p = inventory.resumeProfile;

  blocks.push(
    ...makeDocTitleBanner(
      '履 歴 書',
      p.fullName ? `${p.fullName}${p.furigana ? `（${p.furigana}）` : ''}` : '基本情報・学歴・職歴・自己PR',
      dateStr,
    ),
  );

  blocks.push(makeSectionHeading('基本情報'));

  const photo = decodePhotoForDocx(p.photoDataUrl);
  const labelW = 1900;
  const photoW = photo ? 2100 : 0;
  const valueW = CONTENT_WIDTH_DXA - labelW - photoW;

  const profileRowsData: Array<{ label: string; value: string }> = [
    { label: 'ふりがな', value: p.furigana || '—' },
    { label: '氏名', value: p.fullName || '（氏名未入力）' },
    {
      label: '生年月日 / 性別',
      value: `${p.birthDate || '—'}${p.gender ? `  /  ${p.gender}` : ''}`,
    },
    {
      label: '現住所',
      value: `${p.postalCode ? `〒${p.postalCode} ` : ''}${p.address || '—'}${p.nearestStation ? `\n最寄り駅: ${p.nearestStation}` : ''}`,
    },
    {
      label: '連絡先',
      value: `Email: ${p.email || '—'}\nTEL: ${p.phone || '—'}`,
    },
  ];
  if (p.githubUrl || p.portfolioUrl) {
    const links: string[] = [];
    if (p.githubUrl) links.push(`GitHub: ${p.githubUrl}`);
    if (p.portfolioUrl) links.push(`Portfolio: ${p.portfolioUrl}`);
    profileRowsData.push({ label: '技術リンク', value: links.join('\n') });
  }

  const profileRows: TableRow[] = profileRowsData.map((row, idx) => {
    const cells: TableCell[] = [
      makeCell(
        labelW,
        [new Paragraph({ children: [textRun(row.label, { bold: true, size: 18, color: COLOR.muted })] })],
        { shading: COLOR.headerFill, verticalAlign: VerticalAlign.CENTER },
      ),
      makeCell(
        valueW,
        multilineParagraphs(row.value, {
          bold: idx === 1,
          size: idx === 1 ? 24 : 19,
          color: idx === 1 ? COLOR.ink : COLOR.body,
        }),
        { verticalAlign: VerticalAlign.CENTER },
      ),
    ];

    if (photo && idx === 0) {
      cells.push(
        makeCell(
          photoW,
          [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new ImageRun({
                  data: photo.data,
                  type: photo.type,
                  transformation: { width: 105, height: 140 },
                }),
              ],
            }),
          ],
          { rowSpan: profileRowsData.length, verticalAlign: VerticalAlign.CENTER },
        ),
      );
    }

    return new TableRow({ cantSplit: true, children: cells });
  });

  blocks.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: photo ? [labelW, valueW, photoW] : [labelW, valueW],
      rows: profileRows,
    }),
  );

  // Education & Career Timeline
  blocks.push(makeSectionHeading('学歴・職歴'));

  const ymW = 2000;
  const descW = CONTENT_WIDTH_DXA - ymW;
  const eduEntries = inventory.resumeEntries.filter((e) => e.entryType === 'education');
  const carEntries = inventory.resumeEntries.filter((e) => e.entryType === 'career');

  const historyRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        makeCell(
          ymW,
          [new Paragraph({ children: [textRun('年月', { bold: true, size: 18, color: COLOR.muted })] })],
          { shading: COLOR.headerFill },
        ),
        makeCell(
          descW,
          [new Paragraph({ children: [textRun('学歴・職歴', { bold: true, size: 18, color: COLOR.muted })] })],
          { shading: COLOR.headerFill },
        ),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        makeCell(ymW, [new Paragraph({ children: [] })], { shading: COLOR.tintFill }),
        makeCell(
          descW,
          [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [textRun('学 歴', { bold: true, size: 19, color: COLOR.ink })],
            }),
          ],
          { shading: COLOR.tintFill },
        ),
      ],
    }),
  ];

  if (eduEntries.length === 0) {
    historyRows.push(
      new TableRow({
        cantSplit: true,
        children: [
          makeCell(ymW, [new Paragraph({ children: [textRun('—', { color: COLOR.subtle })] })]),
          makeCell(descW, [new Paragraph({ children: [textRun('記載なし', { color: COLOR.subtle })] })]),
        ],
      }),
    );
  } else {
    for (const e of eduEntries) {
      historyRows.push(
        new TableRow({
          cantSplit: true,
          children: [
            makeCell(ymW, [new Paragraph({ children: [textRun(formatYm(e.yearMonth), { size: 18 })] })]),
            makeCell(descW, multilineParagraphs(e.description)),
          ],
        }),
      );
    }
  }

  historyRows.push(
    new TableRow({
      cantSplit: true,
      children: [
        makeCell(ymW, [new Paragraph({ children: [] })], { shading: COLOR.tintFill }),
        makeCell(
          descW,
          [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [textRun('職 歴', { bold: true, size: 19, color: COLOR.ink })],
            }),
          ],
          { shading: COLOR.tintFill },
        ),
      ],
    }),
  );

  if (carEntries.length === 0) {
    historyRows.push(
      new TableRow({
        cantSplit: true,
        children: [
          makeCell(ymW, [new Paragraph({ children: [textRun('—', { color: COLOR.subtle })] })]),
          makeCell(descW, [new Paragraph({ children: [textRun('記載なし', { color: COLOR.subtle })] })]),
        ],
      }),
    );
  } else {
    for (const e of carEntries) {
      historyRows.push(
        new TableRow({
          cantSplit: true,
          children: [
            makeCell(ymW, [new Paragraph({ children: [textRun(formatYm(e.yearMonth), { size: 18 })] })]),
            makeCell(descW, multilineParagraphs(e.description)),
          ],
        }),
      );
    }
  }

  historyRows.push(
    new TableRow({
      cantSplit: true,
      children: [
        makeCell(ymW, [new Paragraph({ children: [] })]),
        makeCell(descW, [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [textRun('以上', { size: 18, color: COLOR.muted })],
          }),
        ]),
      ],
    }),
  );

  blocks.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [ymW, descW],
      rows: historyRows,
    }),
  );

  // Self PR & Career Vision
  blocks.push(makeSectionHeading('自己PR'));
  blocks.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [CONTENT_WIDTH_DXA],
      rows: [
        new TableRow({
          cantSplit: true,
          children: [makeCell(CONTENT_WIDTH_DXA, multilineParagraphs(p.selfPr))],
        }),
      ],
    }),
  );

  blocks.push(makeSectionHeading('志望動機・今後のキャリア志向'));
  blocks.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [CONTENT_WIDTH_DXA],
      rows: [
        new TableRow({
          cantSplit: true,
          children: [makeCell(CONTENT_WIDTH_DXA, multilineParagraphs(p.careerVision))],
        }),
      ],
    }),
  );

  return blocks;
}

function buildProjectTable(proj: WorkProject, index: number): Table {
  const col1 = 2100;
  const col2 = CONTENT_WIDTH_DXA - col1;
  const periodStr = formatPeriod(proj.startYm, proj.endYm, proj.isOngoing);
  const metaLine = [
    proj.companyName || '所属企業未設定',
    periodStr,
    proj.teamSize || '',
  ]
    .filter(Boolean)
    .join('  /  ');

  const rows: TableRow[] = [
    new TableRow({
      cantSplit: true,
      children: [
        makeCell(
          CONTENT_WIDTH_DXA,
          [
            new Paragraph({
              spacing: { after: 30 },
              children: [
                textRun(`${String(index + 1).padStart(2, '0')}. `, {
                  bold: true,
                  size: 20,
                  color: COLOR.accent,
                }),
                textRun(proj.projectName || '（プロジェクト名未設定）', {
                  bold: true,
                  size: 21,
                  color: COLOR.ink,
                }),
              ],
            }),
            new Paragraph({
              children: [textRun(metaLine, { size: 17, color: COLOR.muted })],
            }),
          ],
          { columnSpan: 2, shading: COLOR.headerFill },
        ),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        makeCell(
          col1,
          [new Paragraph({ children: [textRun('役割・ポジション', { bold: true, size: 18, color: COLOR.muted })] })],
          { shading: COLOR.tintFill },
        ),
        makeCell(col2, multilineParagraphs(proj.role || '—')),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        makeCell(
          col1,
          [new Paragraph({ children: [textRun('担当工程', { bold: true, size: 18, color: COLOR.muted })] })],
          { shading: COLOR.tintFill },
        ),
        makeCell(col2, multilineParagraphs(proj.phases.length > 0 ? proj.phases.join(' / ') : '未設定')),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        makeCell(
          col1,
          [new Paragraph({ children: [textRun('使用技術・環境', { bold: true, size: 18, color: COLOR.muted })] })],
          { shading: COLOR.tintFill },
        ),
        makeCell(col2, multilineParagraphs(proj.techStack.length > 0 ? proj.techStack.join(' · ') : '未設定')),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        makeCell(
          col1,
          [new Paragraph({ children: [textRun('プロジェクト概要・\n担当業務', { bold: true, size: 18, color: COLOR.muted })] })],
          { shading: COLOR.tintFill },
        ),
        makeCell(col2, multilineParagraphs(proj.overview)),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        makeCell(
          col1,
          [new Paragraph({ children: [textRun('工夫した点・\n定量的な成果', { bold: true, size: 18, color: COLOR.muted })] })],
          { shading: COLOR.tintFill },
        ),
        makeCell(col2, multilineParagraphs(proj.achievements)),
      ],
    }),
  ];

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [col1, col2],
    rows,
  });
}

function buildWorkBlocks(inventory: CareerInventory, dateStr: string): Array<Paragraph | Table> {
  const blocks: Array<Paragraph | Table> = [];
  const ws = inventory.workSummary;
  const fullName = inventory.resumeProfile.fullName;

  blocks.push(
    ...makeDocTitleBanner(
      '職 務 経 歴 書',
      fullName ? `氏名: ${fullName}  /  参画プロジェクト ${inventory.workProjects.length} 件` : `参画プロジェクト ${inventory.workProjects.length} 件`,
      dateStr,
    ),
  );

  blocks.push(makeSectionHeading('職務要約'));
  blocks.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [CONTENT_WIDTH_DXA],
      rows: [
        new TableRow({
          cantSplit: true,
          children: [makeCell(CONTENT_WIDTH_DXA, multilineParagraphs(ws.summaryText))],
        }),
      ],
    }),
  );

  blocks.push(makeSectionHeading('活かせる経験・知識・技術'));
  blocks.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [CONTENT_WIDTH_DXA],
      rows: [
        new TableRow({
          cantSplit: true,
          children: [makeCell(CONTENT_WIDTH_DXA, multilineParagraphs(ws.coreStrengths))],
        }),
      ],
    }),
  );

  if (ws.preferredRoles) {
    blocks.push(makeSectionHeading('希望ポジション・働き方'));
    blocks.push(
      new Table({
        width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [CONTENT_WIDTH_DXA],
        rows: [
          new TableRow({
            cantSplit: true,
            children: [makeCell(CONTENT_WIDTH_DXA, multilineParagraphs(ws.preferredRoles))],
          }),
        ],
      }),
    );
  }

  blocks.push(makeSectionHeading(`参画プロジェクト詳細（全 ${inventory.workProjects.length} 件）`));

  if (inventory.workProjects.length === 0) {
    blocks.push(
      new Paragraph({
        spacing: { before: 80, after: 120 },
        children: [textRun('登録された参画プロジェクトはありません。', { color: COLOR.subtle })],
      }),
    );
  } else {
    inventory.workProjects.forEach((proj, idx) => {
      blocks.push(buildProjectTable(proj, idx));
      if (idx < inventory.workProjects.length - 1) {
        blocks.push(new Paragraph({ spacing: { before: 120, after: 60 }, children: [] }));
      }
    });
  }

  return blocks;
}

function buildCertsTable(certs: Certification[]): Table {
  // Total = 9866 DXA
  const widths = [2850, 1250, 1150, 1300, 1400, 1916];
  const headers = ['資格名・発行機関', 'カテゴリ', '取得年月', '有効期限・状態', '認定番号', '実務メモ'];

  const rows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: headers.map((label, i) =>
        makeCell(
          widths[i],
          [new Paragraph({ children: [textRun(label, { bold: true, size: 17, color: COLOR.muted })] })],
          { shading: COLOR.headerFill },
        ),
      ),
    }),
  ];

  for (const cert of certs) {
    const status = getCertStatus(cert.expiresYm);
    const expiresLine = cert.expiresYm ? `${formatYm(cert.expiresYm)}\n${status.label}` : status.label;
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          makeCell(widths[0], [
            new Paragraph({ children: [textRun(cert.name || '—', { bold: true, size: 18, color: COLOR.ink })] }),
            ...(cert.issuer
              ? [new Paragraph({ spacing: { before: 20 }, children: [textRun(cert.issuer, { size: 16, color: COLOR.subtle })] })]
              : []),
          ]),
          makeCell(widths[1], [new Paragraph({ children: [textRun(CERTIFICATION_CATEGORY_LABELS[cert.category], { size: 17 })] })]),
          makeCell(widths[2], [new Paragraph({ children: [textRun(formatYm(cert.acquiredYm), { size: 17 })] })]),
          makeCell(widths[3], multilineParagraphs(expiresLine, { size: 17, color: status.color })),
          makeCell(widths[4], [new Paragraph({ children: [textRun(cert.credentialId || '—', { size: 16 })] })]),
          makeCell(widths[5], multilineParagraphs(cert.notes || '—', { size: 17 })),
        ],
      }),
    );
  }

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: widths,
    rows,
  });
}

function buildSkillsTable(skills: Skill[]): Table {
  // Total = 9866 DXA
  const widths = [1950, 1550, 950, 1750, 950, 2716];
  const headers = ['スキル名', 'カテゴリ', '経験年数', '熟練度（5段階）', '最終利用', '実務での利用範囲'];

  const rows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: headers.map((label, i) =>
        makeCell(
          widths[i],
          [new Paragraph({ children: [textRun(label, { bold: true, size: 17, color: COLOR.muted })] })],
          { shading: COLOR.headerFill },
        ),
      ),
    }),
  ];

  for (const sk of skills) {
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          makeCell(widths[0], [new Paragraph({ children: [textRun(sk.name || '—', { bold: true, size: 18, color: COLOR.ink })] })]),
          makeCell(widths[1], [new Paragraph({ children: [textRun(SKILL_CATEGORY_LABELS[sk.category], { size: 17 })] })]),
          makeCell(widths[2], [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [textRun(`${sk.years.toFixed(1)} 年`, { size: 17 })],
            }),
          ]),
          makeCell(widths[3], [
            new Paragraph({
              children: [textRun(`Lv.${sk.level}`, { bold: true, size: 17, color: COLOR.accent })],
            }),
            new Paragraph({
              spacing: { before: 15 },
              children: [textRun(SKILL_LEVEL_LABELS[sk.level], { size: 15, color: COLOR.muted })],
            }),
          ]),
          makeCell(widths[4], [new Paragraph({ children: [textRun(sk.lastUsedYear || '—', { size: 17 })] })]),
          makeCell(widths[5], multilineParagraphs(sk.notes || '—', { size: 17 })),
        ],
      }),
    );
  }

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: widths,
    rows,
  });
}

function buildCertsSkillsBlocks(inventory: CareerInventory, dateStr: string): Array<Paragraph | Table> {
  const blocks: Array<Paragraph | Table> = [];
  const fullName = inventory.resumeProfile.fullName;

  blocks.push(
    ...makeDocTitleBanner(
      '保有資格・保有スキル一覧',
      `${fullName ? `氏名: ${fullName}  /  ` : ''}資格 ${inventory.certifications.length} 件 · スキル ${inventory.skills.length} 件`,
      dateStr,
    ),
  );

  blocks.push(makeSectionHeading(`保有資格（全 ${inventory.certifications.length} 件）`));
  if (inventory.certifications.length === 0) {
    blocks.push(
      new Paragraph({
        spacing: { before: 60, after: 120 },
        children: [textRun('登録された保有資格はありません。', { color: COLOR.subtle })],
      }),
    );
  } else {
    blocks.push(buildCertsTable(inventory.certifications));
  }

  blocks.push(makeSectionHeading(`保有スキル（全 ${inventory.skills.length} 件）`));
  if (inventory.skills.length === 0) {
    blocks.push(
      new Paragraph({
        spacing: { before: 60, after: 120 },
        children: [textRun('登録された保有スキルはありません。', { color: COLOR.subtle })],
      }),
    );
  } else {
    blocks.push(buildSkillsTable(inventory.skills));
  }

  return blocks;
}

export async function generateCareerWord(
  inventory: CareerInventory,
  scope: PdfExportScope = 'all',
): Promise<{ buffer: Buffer; filename: string }> {
  const today = new Date().toISOString().slice(0, 10);
  const dateJa = new Date().toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const children: Array<Paragraph | Table> = [];
  const addPageBreak = () => {
    children.push(new Paragraph({ children: [new PageBreak()] }));
  };

  if (scope === 'all' || scope === 'resume') {
    children.push(...buildResumeBlocks(inventory, dateJa));
  }
  if (scope === 'all' || scope === 'work') {
    if (children.length > 0) addPageBreak();
    children.push(...buildWorkBlocks(inventory, dateJa));
  }
  if (scope === 'all' || scope === 'certs_skills') {
    if (children.length > 0) addPageBreak();
    children.push(...buildCertsSkillsBlocks(inventory, dateJa));
  }

  const headerName = inventory.resumeProfile.fullName
    ? `CareerStack  |  ${inventory.resumeProfile.fullName}`
    : 'CareerStack キャリアシート';

  const doc = new Document({
    creator: 'CareerStack',
    title: 'キャリアシート',
    styles: {
      default: {
        document: {
          run: {
            font: {
              ascii: FONT_ASCII,
              hAnsi: FONT_ASCII,
              eastAsia: FONT_JA,
              cs: FONT_ASCII,
            },
            size: 19,
            color: COLOR.body,
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_WIDTH_DXA, height: PAGE_HEIGHT_DXA },
            margin: {
              top: MARGIN_DXA,
              bottom: MARGIN_DXA,
              left: MARGIN_DXA,
              right: MARGIN_DXA,
              header: 520,
              footer: 520,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [textRun(headerName, { size: 16, color: COLOR.subtle })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  textRun('Page ', { size: 16, color: COLOR.subtle }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 16,
                    color: COLOR.subtle,
                  }),
                  textRun(' / ', { size: 16, color: COLOR.subtle }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 16,
                    color: COLOR.subtle,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const nameMap: Record<PdfExportScope, string> = {
    all: `career_inventory_${today}.docx`,
    resume: `resume_${today}.docx`,
    work: `work_history_${today}.docx`,
    certs_skills: `certifications_skills_${today}.docx`,
  };

  return { buffer, filename: nameMap[scope] };
}
