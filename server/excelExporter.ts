import ExcelJS from 'exceljs';
import {
  CERTIFICATION_CATEGORY_LABELS,
  SKILL_CATEGORY_LABELS,
  SKILL_LEVEL_LABELS,
  type CareerInventory,
} from '../src/types/career.ts';
import type { PdfExportScope } from './pdfExporter.ts';

const FONT_NAME = 'Meiryo UI';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const TITLE_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E293B' },
};

const SUBHEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' },
};

/**
 * Neutralize spreadsheet formula injection characters at the start of user text.
 */
function safeExcelText(value: string): string {
  const raw = (value ?? '').replace(/\r\n/g, '\n');
  if (/^[=+@\t\r]/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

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

function getCertStatusInfo(expiresYm: string): { label: string; argb: string } {
  if (!expiresYm) return { label: '無期限', argb: 'FF15803D' };
  const match = expiresYm.match(/^(\d{4})-(\d{2})$/);
  if (!match) return { label: '有効', argb: 'FF15803D' };
  const now = new Date();
  const curMonths = now.getFullYear() * 12 + (now.getMonth() + 1);
  const expMonths = Number(match[1]) * 12 + Number(match[2]);
  if (expMonths < curMonths) return { label: '期限切れ', argb: 'FFB91C1C' };
  if (expMonths - curMonths <= 6) return { label: '更新時期', argb: 'FFB45309' };
  return { label: '有効', argb: 'FF15803D' };
}

function estimateDisplayWidth(line: string): number {
  let width = 0;
  for (const ch of line) {
    // Full-width CJK / Japanese characters occupy ~2 ASCII columns
    width += ch.charCodeAt(0) > 0x00ff ? 2.0 : 1.05;
  }
  return width;
}

function estimateRowHeight(
  cells: Array<{ text: string; colWidth: number }>,
  minHeight = 22,
): number {
  let maxLines = 1;
  for (const { text, colWidth } of cells) {
    const usable = Math.max(8, colWidth - 2.5);
    const lines = (text || '').split('\n');
    let wrapped = 0;
    for (const line of lines) {
      wrapped += Math.max(1, Math.ceil(estimateDisplayWidth(line) / usable));
    }
    if (wrapped > maxLines) maxLines = wrapped;
  }
  return Math.max(minHeight, maxLines * 16.5 + 10);
}

function applyTitleBanner(
  sheet: ExcelJS.Worksheet,
  title: string,
  subtitle: string,
  colCount: number,
): void {
  const titleRow = sheet.addRow([title]);
  sheet.mergeCells(titleRow.number, 1, titleRow.number, colCount);
  const titleCell = titleRow.getCell(1);
  titleCell.font = { name: FONT_NAME, size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = TITLE_FILL;
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  titleRow.height = 30;

  const subRow = sheet.addRow([subtitle]);
  sheet.mergeCells(subRow.number, 1, subRow.number, colCount);
  const subCell = subRow.getCell(1);
  subCell.font = { name: FONT_NAME, size: 9, color: { argb: 'FF475569' } };
  subCell.fill = SUBHEADER_FILL;
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  subRow.height = 20;

  sheet.addRow([]).height = 8;
}

function applySectionRow(sheet: ExcelJS.Worksheet, title: string, colCount: number): void {
  const row = sheet.addRow([title]);
  sheet.mergeCells(row.number, 1, row.number, colCount);
  const cell = row.getCell(1);
  cell.font = { name: FONT_NAME, size: 10.5, bold: true, color: { argb: 'FF1D4ED8' } };
  cell.alignment = { vertical: 'middle', horizontal: 'left' };
  cell.border = { bottom: { style: 'medium', color: { argb: 'FF1D4ED8' } } };
  row.height = 24;
}

function styleTableHeaderRow(row: ExcelJS.Row, colCount: number): void {
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF334155' } };
    cell.fill = HEADER_FILL;
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  }
}

function styleDataRow(
  row: ExcelJS.Row,
  colCount: number,
  height: number,
  alignRightCols: Set<number> = new Set(),
): void {
  row.height = height;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: FONT_NAME, size: 9.5, color: { argb: 'FF0F172A' } };
    cell.border = THIN_BORDER;
    cell.alignment = {
      vertical: 'top',
      horizontal: alignRightCols.has(c) ? 'right' : 'left',
      wrapText: true,
    };
  }
}

function addResumeSheet(workbook: ExcelJS.Workbook, inventory: CareerInventory, dateJa: string): void {
  const sheet = workbook.addWorksheet('履歴書', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    },
  });

  const colWidths = [22, 18, 66];
  sheet.columns = colWidths.map((width) => ({ width }));

  const p = inventory.resumeProfile;
  applyTitleBanner(
    sheet,
    '履 歴 書',
    `作成日: ${dateJa}${p.fullName ? `  /  氏名: ${p.fullName}` : ''}`,
    3,
  );

  applySectionRow(sheet, '基本情報', 3);

  const profileFields: Array<[string, string]> = [
    ['ふりがな', p.furigana || '—'],
    ['氏名', p.fullName || '（氏名未入力）'],
    ['生年月日', p.birthDate || '—'],
    ['性別', p.gender || '—'],
    ['郵便番号', p.postalCode ? `〒${p.postalCode}` : '—'],
    ['現住所', p.address || '—'],
    ['最寄り駅', p.nearestStation || '—'],
    ['メールアドレス', p.email || '—'],
    ['電話番号', p.phone || '—'],
    ['GitHub URL', p.githubUrl || '—'],
    ['ポートフォリオ URL', p.portfolioUrl || '—'],
  ];

  for (const [label, value] of profileFields) {
    const safeVal = safeExcelText(value);
    const row = sheet.addRow([label, safeVal]);
    sheet.mergeCells(row.number, 2, row.number, 3);
    const h = estimateRowHeight([{ text: safeVal, colWidth: colWidths[1] + colWidths[2] }], 22);
    styleDataRow(row, 3, h);
    row.getCell(1).fill = HEADER_FILL;
    row.getCell(1).font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF334155' } };
    if (label === '氏名') {
      row.getCell(2).font = { name: FONT_NAME, size: 11.5, bold: true, color: { argb: 'FF0F172A' } };
    }
  }

  sheet.addRow([]).height = 10;
  applySectionRow(sheet, '学歴・職歴', 3);

  const histHeader = sheet.addRow(['区分', '年月', '内容（学校名・企業名・異動など）']);
  styleTableHeaderRow(histHeader, 3);

  if (inventory.resumeEntries.length === 0) {
    const emptyRow = sheet.addRow(['—', '—', '登録された学歴・職歴はありません。']);
    styleDataRow(emptyRow, 3, 22);
  } else {
    for (const entry of inventory.resumeEntries) {
      const desc = safeExcelText(entry.description || '—');
      const row = sheet.addRow([
        entry.entryType === 'education' ? '学歴' : '職歴',
        formatYm(entry.yearMonth),
        desc,
      ]);
      const h = estimateRowHeight([{ text: desc, colWidth: colWidths[2] }], 22);
      styleDataRow(row, 3, h);
    }
  }

  sheet.addRow([]).height = 10;
  applySectionRow(sheet, '自己PR・志望動機', 3);

  const narratives: Array<[string, string]> = [
    ['自己PR', p.selfPr || '—'],
    ['志望動機・キャリア志向', p.careerVision || '—'],
  ];
  for (const [label, text] of narratives) {
    const safe = safeExcelText(text);
    const row = sheet.addRow([label, safe]);
    sheet.mergeCells(row.number, 2, row.number, 3);
    const h = estimateRowHeight([{ text: safe, colWidth: colWidths[1] + colWidths[2] }], 42);
    styleDataRow(row, 3, h);
    row.getCell(1).fill = HEADER_FILL;
    row.getCell(1).font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF334155' } };
  }
}

function addWorkSheet(workbook: ExcelJS.Workbook, inventory: CareerInventory, dateJa: string): void {
  const sheet = workbook.addWorksheet('職務経歴書', {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
    },
  });

  const colWidths = [6, 22, 28, 22, 20, 16, 24, 28, 42, 42];
  sheet.columns = colWidths.map((width) => ({ width }));

  const ws = inventory.workSummary;
  const fullName = inventory.resumeProfile.fullName;

  applyTitleBanner(
    sheet,
    '職 務 経 歴 書',
    `作成日: ${dateJa}${fullName ? `  /  氏名: ${fullName}` : ''}  /  参画プロジェクト ${inventory.workProjects.length} 件`,
    colWidths.length,
  );

  applySectionRow(sheet, '職務要約・活かせる経験', colWidths.length);

  const summaryItems: Array<[string, string]> = [
    ['職務要約', ws.summaryText || '—'],
    ['活かせる経験・知識・技術', ws.coreStrengths || '—'],
    ['希望ポジション・働き方', ws.preferredRoles || '—'],
  ];
  const mergedValWidth = colWidths.slice(2).reduce((a, b) => a + b, 0);

  for (const [label, val] of summaryItems) {
    const safeVal = safeExcelText(val);
    const row = sheet.addRow([label, '', safeVal]);
    sheet.mergeCells(row.number, 1, row.number, 2);
    sheet.mergeCells(row.number, 3, row.number, colWidths.length);
    const h = estimateRowHeight([{ text: safeVal, colWidth: mergedValWidth }], 30);
    styleDataRow(row, colWidths.length, h);
    row.getCell(1).fill = HEADER_FILL;
    row.getCell(1).font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF334155' } };
  }

  sheet.addRow([]).height = 10;
  applySectionRow(sheet, `参画プロジェクト一覧（全 ${inventory.workProjects.length} 件）`, colWidths.length);

  const projHeader = sheet.addRow([
    'No.',
    '所属企業',
    'プロジェクト・システム名',
    '期間',
    '役割・ポジション',
    'チーム規模',
    '担当工程',
    '使用技術・環境',
    'プロジェクト概要・担当業務',
    '工夫した点・定量的な成果',
  ]);
  styleTableHeaderRow(projHeader, colWidths.length);

  if (inventory.workProjects.length === 0) {
    const emptyRow = sheet.addRow(['—', '登録された参画プロジェクトはありません。']);
    sheet.mergeCells(emptyRow.number, 2, emptyRow.number, colWidths.length);
    styleDataRow(emptyRow, colWidths.length, 24);
  } else {
    inventory.workProjects.forEach((proj, idx) => {
      const vals = [
        idx + 1,
        safeExcelText(proj.companyName || '—'),
        safeExcelText(proj.projectName || '—'),
        formatPeriod(proj.startYm, proj.endYm, proj.isOngoing),
        safeExcelText(proj.role || '—'),
        safeExcelText(proj.teamSize || '—'),
        proj.phases.length > 0 ? proj.phases.join(' / ') : '未設定',
        proj.techStack.length > 0 ? proj.techStack.join(', ') : '未設定',
        safeExcelText(proj.overview || '—'),
        safeExcelText(proj.achievements || '—'),
      ];
      const row = sheet.addRow(vals);
      const h = estimateRowHeight(
        vals.map((v, i) => ({ text: String(v), colWidth: colWidths[i] })),
        32,
      );
      styleDataRow(row, colWidths.length, h, new Set([1]));
      row.getCell(3).font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    });
  }
}

function addCertificationsSheet(
  workbook: ExcelJS.Workbook,
  inventory: CareerInventory,
  dateJa: string,
): void {
  const sheet = workbook.addWorksheet('保有資格', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
    },
  });

  const colWidths = [6, 36, 18, 24, 14, 14, 12, 22, 42];
  sheet.columns = colWidths.map((width) => ({ width }));

  const fullName = inventory.resumeProfile.fullName;
  applyTitleBanner(
    sheet,
    '保有資格一覧',
    `作成日: ${dateJa}${fullName ? `  /  氏名: ${fullName}` : ''}  /  全 ${inventory.certifications.length} 件`,
    colWidths.length,
  );

  const headerRow = sheet.addRow([
    'No.',
    '資格名',
    'カテゴリ',
    '発行機関',
    '取得年月',
    '有効期限',
    '状態',
    '認定番号・スコア',
    '実務活用・メモ',
  ]);
  styleTableHeaderRow(headerRow, colWidths.length);

  if (inventory.certifications.length === 0) {
    const emptyRow = sheet.addRow(['—', '登録された保有資格はありません。']);
    sheet.mergeCells(emptyRow.number, 2, emptyRow.number, colWidths.length);
    styleDataRow(emptyRow, colWidths.length, 24);
    return;
  }

  inventory.certifications.forEach((cert, idx) => {
    const status = getCertStatusInfo(cert.expiresYm);
    const vals = [
      idx + 1,
      safeExcelText(cert.name || '—'),
      CERTIFICATION_CATEGORY_LABELS[cert.category],
      safeExcelText(cert.issuer || '—'),
      formatYm(cert.acquiredYm),
      cert.expiresYm ? formatYm(cert.expiresYm) : '—',
      status.label,
      safeExcelText(cert.credentialId || '—'),
      safeExcelText(cert.notes || '—'),
    ];
    const row = sheet.addRow(vals);
    const h = estimateRowHeight(
      vals.map((v, i) => ({ text: String(v), colWidth: colWidths[i] })),
      24,
    );
    styleDataRow(row, colWidths.length, h, new Set([1]));
    row.getCell(2).font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    row.getCell(7).font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: status.argb } };
  });
}

function addSkillsSheet(
  workbook: ExcelJS.Workbook,
  inventory: CareerInventory,
  dateJa: string,
): void {
  const sheet = workbook.addWorksheet('保有スキル', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
    },
  });

  const colWidths = [6, 26, 24, 12, 10, 26, 12, 48];
  sheet.columns = colWidths.map((width) => ({ width }));

  const fullName = inventory.resumeProfile.fullName;
  applyTitleBanner(
    sheet,
    '保有スキル一覧',
    `作成日: ${dateJa}${fullName ? `  /  氏名: ${fullName}` : ''}  /  全 ${inventory.skills.length} 件`,
    colWidths.length,
  );

  const headerRow = sheet.addRow([
    'No.',
    'スキル名',
    'カテゴリ',
    '経験年数',
    '熟練度',
    '熟練度基準',
    '最終利用',
    '実務での利用範囲・実績メモ',
  ]);
  styleTableHeaderRow(headerRow, colWidths.length);

  if (inventory.skills.length === 0) {
    const emptyRow = sheet.addRow(['—', '登録された保有スキルはありません。']);
    sheet.mergeCells(emptyRow.number, 2, emptyRow.number, colWidths.length);
    styleDataRow(emptyRow, colWidths.length, 24);
    return;
  }

  inventory.skills.forEach((sk, idx) => {
    const vals = [
      idx + 1,
      safeExcelText(sk.name || '—'),
      SKILL_CATEGORY_LABELS[sk.category],
      sk.years,
      sk.level,
      SKILL_LEVEL_LABELS[sk.level],
      safeExcelText(sk.lastUsedYear || '—'),
      safeExcelText(sk.notes || '—'),
    ];
    const row = sheet.addRow(vals);
    const h = estimateRowHeight(
      vals.map((v, i) => ({ text: String(v), colWidth: colWidths[i] })),
      24,
    );
    styleDataRow(row, colWidths.length, h, new Set([1, 4, 5]));
    row.getCell(2).font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    row.getCell(4).numFmt = '0.0" 年"';
    row.getCell(5).numFmt = '"Lv."0';
    row.getCell(5).font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF1D4ED8' } };
  });
}

export async function generateCareerExcel(
  inventory: CareerInventory,
  scope: PdfExportScope = 'all',
): Promise<{ buffer: Buffer; filename: string }> {
  const today = new Date().toISOString().slice(0, 10);
  const dateJa = new Date().toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'CareerStack';
  workbook.created = new Date();
  workbook.modified = new Date();

  if (scope === 'all' || scope === 'resume') {
    addResumeSheet(workbook, inventory, dateJa);
  }
  if (scope === 'all' || scope === 'work') {
    addWorkSheet(workbook, inventory, dateJa);
  }
  if (scope === 'all' || scope === 'certs_skills') {
    addCertificationsSheet(workbook, inventory, dateJa);
    addSkillsSheet(workbook, inventory, dateJa);
  }

  const rawBuffer = await workbook.xlsx.writeBuffer();
  const buffer = Buffer.from(rawBuffer);

  const nameMap: Record<PdfExportScope, string> = {
    all: `career_inventory_${today}.xlsx`,
    resume: `resume_${today}.xlsx`,
    work: `work_history_${today}.xlsx`,
    certs_skills: `certifications_skills_${today}.xlsx`,
  };

  return { buffer, filename: nameMap[scope] };
}
