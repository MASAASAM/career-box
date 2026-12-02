import {
  CERTIFICATION_CATEGORY_LABELS,
  SKILL_CATEGORY_LABELS,
  SKILL_LEVEL_LABELS,
  type CareerInventory,
  type Certification,
  type Skill,
} from '../types/career';

export function formatYm(ym: string): string {
  if (!ym) return '—';
  const match = ym.match(/^(\d{4})-(\d{2})$/);
  if (!match) return ym;
  return `${match[1]}年${Number(match[2])}月`;
}

export function formatPeriod(startYm: string, endYm: string, isOngoing: boolean): string {
  const start = startYm ? formatYm(startYm) : '未設定';
  const end = isOngoing ? '現在' : endYm ? formatYm(endYm) : '未設定';
  return `${start} 〜 ${end}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTimeJa(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}/${m}/${day} ${hh}:${mm}`;
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export type CertStatus = 'no-expiry' | 'valid' | 'expiring-soon' | 'expired';

export function getCertificationStatus(expiresYm: string): CertStatus {
  if (!expiresYm) return 'no-expiry';
  const match = expiresYm.match(/^(\d{4})-(\d{2})$/);
  if (!match) return 'valid';

  const expYear = Number(match[1]);
  const expMonth = Number(match[2]);
  const now = new Date();
  const curMonths = now.getFullYear() * 12 + (now.getMonth() + 1);
  const expMonths = expYear * 12 + expMonth;

  if (expMonths < curMonths) return 'expired';
  if (expMonths - curMonths <= 6) return 'expiring-soon';
  return 'valid';
}

export function getCertStatusLabel(status: CertStatus): string {
  switch (status) {
    case 'no-expiry':
      return '無期限';
    case 'valid':
      return '有効';
    case 'expiring-soon':
      return '更新時期（6ヶ月以内）';
    case 'expired':
      return '有効期限切れ';
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  // Neutralize spreadsheet formula prefixes
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildSkillsCsv(skills: Skill[]): string {
  const header = ['スキル名', 'カテゴリ', '経験年数', '熟練度(1-5)', '熟練度基準', '最終利用', '実務メモ'];
  const rows = skills.map((s) => [
    s.name,
    SKILL_CATEGORY_LABELS[s.category],
    s.years.toFixed(1),
    s.level,
    SKILL_LEVEL_LABELS[s.level],
    s.lastUsedYear,
    s.notes,
  ]);
  return '\uFEFF' + [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildCertificationsCsv(certs: Certification[]): string {
  const header = ['資格名', 'カテゴリ', '発行機関', '取得年月', '有効期限', 'ステータス', '認定番号', 'メモ'];
  const rows = certs.map((c) => [
    c.name,
    CERTIFICATION_CATEGORY_LABELS[c.category],
    c.issuer,
    c.acquiredYm,
    c.expiresYm || '無期限',
    getCertStatusLabel(getCertificationStatus(c.expiresYm)),
    c.credentialId,
    c.notes,
  ]);
  return '\uFEFF' + [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildCareerMarkdown(inv: CareerInventory): string {
  const p = inv.resumeProfile;
  const lines: string[] = [];

  lines.push(`# キャリア棚卸しシート（${p.fullName || '氏名未設定'}）`);
  lines.push('');
  lines.push('## 1. 基本情報（履歴書）');
  lines.push(`- **氏名**: ${p.fullName || '—'}（${p.furigana || '—'}）`);
  if (p.birthDate) lines.push(`- **生年月日**: ${p.birthDate}`);
  if (p.email) lines.push(`- **メール**: ${p.email}`);
  if (p.phone) lines.push(`- **電話番号**: ${p.phone}`);
  if (p.address) lines.push(`- **住所**: ${p.postalCode ? `〒${p.postalCode} ` : ''}${p.address}`);
  if (p.nearestStation) lines.push(`- **最寄り駅**: ${p.nearestStation}`);
  if (p.githubUrl) lines.push(`- **GitHub**: ${p.githubUrl}`);
  if (p.portfolioUrl) lines.push(`- **ポートフォリオ**: ${p.portfolioUrl}`);
  lines.push('');

  const edu = inv.resumeEntries.filter((e) => e.entryType === 'education');
  const car = inv.resumeEntries.filter((e) => e.entryType === 'career');

  if (edu.length > 0) {
    lines.push('### 学歴');
    for (const e of edu) {
      lines.push(`- ${formatYm(e.yearMonth)}：${e.description}`);
    }
    lines.push('');
  }

  if (car.length > 0) {
    lines.push('### 職歴');
    for (const e of car) {
      lines.push(`- ${formatYm(e.yearMonth)}：${e.description}`);
    }
    lines.push('');
  }

  if (p.selfPr) {
    lines.push('### 自己PR');
    lines.push(p.selfPr);
    lines.push('');
  }

  if (p.careerVision) {
    lines.push('### 志望動機・キャリア志向');
    lines.push(p.careerVision);
    lines.push('');
  }

  lines.push('## 2. 職務経歴書');
  if (inv.workSummary.summaryText) {
    lines.push('### 職務要約');
    lines.push(inv.workSummary.summaryText);
    lines.push('');
  }
  if (inv.workSummary.coreStrengths) {
    lines.push('### 活かせる経験・知識・技術');
    lines.push(inv.workSummary.coreStrengths);
    lines.push('');
  }

  if (inv.workProjects.length > 0) {
    lines.push('### 参画プロジェクト');
    for (const proj of inv.workProjects) {
      lines.push(`#### ${proj.projectName || 'プロジェクト名未設定'}`);
      lines.push(`- **所属**: ${proj.companyName || '—'}`);
      lines.push(`- **期間**: ${formatPeriod(proj.startYm, proj.endYm, proj.isOngoing)}`);
      lines.push(`- **役割**: ${proj.role || '—'} / **規模**: ${proj.teamSize || '—'}`);
      if (proj.phases.length > 0) {
        lines.push(`- **担当工程**: ${proj.phases.join(' / ')}`);
      }
      if (proj.techStack.length > 0) {
        lines.push(`- **技術環境**: ${proj.techStack.join(', ')}`);
      }
      if (proj.overview) {
        lines.push('');
        lines.push('**業務内容**');
        lines.push(proj.overview);
      }
      if (proj.achievements) {
        lines.push('');
        lines.push('**工夫した点・成果**');
        lines.push(proj.achievements);
      }
      lines.push('');
    }
  }

  lines.push('## 3. 保有資格');
  if (inv.certifications.length === 0) {
    lines.push('登録なし');
  } else {
    lines.push('| 取得年月 | 資格名 | カテゴリ | 発行機関 | 有効期限 |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const c of inv.certifications) {
      lines.push(
        `| ${formatYm(c.acquiredYm)} | ${c.name} | ${CERTIFICATION_CATEGORY_LABELS[c.category]} | ${c.issuer} | ${c.expiresYm ? formatYm(c.expiresYm) : '無期限'} |`,
      );
    }
  }
  lines.push('');

  lines.push('## 4. 保有スキル');
  if (inv.skills.length === 0) {
    lines.push('登録なし');
  } else {
    lines.push('| カテゴリ | スキル名 | 経験年数 | 熟練度 | 最終利用 | 実務メモ |');
    lines.push('| --- | --- | ---: | --- | --- | --- |');
    for (const s of inv.skills) {
      lines.push(
        `| ${SKILL_CATEGORY_LABELS[s.category]} | ${s.name} | ${s.years.toFixed(1)}年 | Lv.${s.level} (${SKILL_LEVEL_LABELS[s.level]}) | ${s.lastUsedYear || '—'} | ${s.notes.replace(/\n/g, ' ')} |`,
      );
    }
  }
  lines.push('');

  return lines.join('\n');
}
