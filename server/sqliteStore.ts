import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';
import type { Database, SqlJsStatic } from 'sql.js';
import type {
  CareerInventory,
  Certification,
  CertificationCategory,
  ProjectPhase,
  ResumeEntry,
  ResumeEntryType,
  ResumeProfile,
  Skill,
  SkillCategory,
  SkillLevel,
  SqliteBackupCounts,
  SqliteBackupEntry,
  SqliteBackupReason,
  SqliteMeta,
  WorkProject,
  WorkSummary,
} from '../src/types/career.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILENAME = 'career_inventory.sqlite';
const DB_PATH = path.resolve(DATA_DIR, DB_FILENAME);
const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
const BACKUP_MANIFEST_PATH = path.resolve(BACKUPS_DIR, 'manifest.json');
const MAX_AUTO_BACKUPS = 25;
const VALID_BACKUP_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const VALID_BACKUP_FILENAME_RE = /^[a-zA-Z0-9._-]+\.sqlite$/;

const SQLITE_MAGIC_HEADER = 'SQLite format 3\0';
const MAX_PHOTO_DATA_URL_LENGTH = 2_200_000;

const VALID_CERT_CATEGORIES = new Set<CertificationCategory>([
  'ipa',
  'cloud',
  'vendor',
  'language',
  'other',
]);

const VALID_SKILL_CATEGORIES = new Set<SkillCategory>([
  'language',
  'framework',
  'cloud_infra',
  'database',
  'tooling',
  'methodology',
]);

const VALID_PHASES = new Set<ProjectPhase>([
  '要件定義',
  '基本設計',
  '詳細設計',
  '実装・開発',
  '単体・結合テスト',
  '総合テスト',
  'リリース・運用保守',
  'マネジメント・レビュー',
]);

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS resume_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  full_name TEXT NOT NULL DEFAULT '',
  furigana TEXT NOT NULL DEFAULT '',
  birth_date TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  nearest_station TEXT NOT NULL DEFAULT '',
  github_url TEXT NOT NULL DEFAULT '',
  portfolio_url TEXT NOT NULL DEFAULT '',
  photo_data_url TEXT NOT NULL DEFAULT '',
  self_pr TEXT NOT NULL DEFAULT '',
  career_vision TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS resume_entries (
  id TEXT PRIMARY KEY,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('education', 'career')),
  year_month TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS work_summary (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  summary_text TEXT NOT NULL DEFAULT '',
  core_strengths TEXT NOT NULL DEFAULT '',
  preferred_roles TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS work_projects (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL DEFAULT '',
  project_name TEXT NOT NULL DEFAULT '',
  start_ym TEXT NOT NULL DEFAULT '',
  end_ym TEXT NOT NULL DEFAULT '',
  is_ongoing INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT '',
  team_size TEXT NOT NULL DEFAULT '',
  phases_json TEXT NOT NULL DEFAULT '[]',
  tech_stack_json TEXT NOT NULL DEFAULT '[]',
  overview TEXT NOT NULL DEFAULT '',
  achievements TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS certifications (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other',
  issuer TEXT NOT NULL DEFAULT '',
  acquired_ym TEXT NOT NULL DEFAULT '',
  expires_ym TEXT NOT NULL DEFAULT '',
  credential_id TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'language',
  years REAL NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 3,
  last_used_year TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
`;

function ensureConfinedPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('データベース保存先のパス検証に失敗しました。');
  }
  return resolved;
}

function ensureConfinedBackupPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
    throw new Error('バックアップ保存先のパス検証に失敗しました。');
  }
  return resolved;
}

function formatBackupStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '_',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

const VALID_BACKUP_REASONS = new Set<SqliteBackupReason>([
  'manual',
  'auto_before_restore',
  'auto_before_import',
  'auto_before_reset',
]);

function asString(value: unknown, maxLength = 10000): string {
  if (typeof value !== 'string') return '';
  return value.slice(0, maxLength);
}

function sanitizeSafeUrl(value: unknown): string {
  const raw = asString(value, 500).trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function sanitizePhotoDataUrl(value: unknown): string {
  const raw = asString(value, MAX_PHOTO_DATA_URL_LENGTH).trim();
  if (!raw) return '';
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw)) {
    return raw;
  }
  return '';
}

function sanitizeId(value: unknown): string {
  const raw = asString(value, 80).trim();
  if (raw && /^[a-zA-Z0-9_-]+$/.test(raw)) {
    return raw;
  }
  return crypto.randomUUID();
}

function sanitizeYearMonth(value: unknown): string {
  const raw = asString(value, 10).trim();
  if (/^\d{4}-\d{2}$/.test(raw)) return raw;
  if (/^\d{4}\/\d{2}$/.test(raw)) return raw.replace('/', '-');
  return raw.slice(0, 7);
}

function sanitizeLevel(value: unknown): SkillLevel {
  const num = Number(value);
  if (num >= 1 && num <= 5) {
    return Math.round(num) as SkillLevel;
  }
  return 3;
}

function sanitizeYears(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(50, Math.round(num * 10) / 10);
}

function parseJsonStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => asString(item, 100).trim())
      .filter((item) => item.length > 0)
      .slice(0, 40);
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => asString(item, 100).trim())
          .filter((item) => item.length > 0)
          .slice(0, 40);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function sanitizePhases(raw: unknown): ProjectPhase[] {
  return parseJsonStringArray(raw).filter((item): item is ProjectPhase =>
    VALID_PHASES.has(item as ProjectPhase),
  );
}

export function createEmptyInventory(): CareerInventory {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    resumeProfile: {
      fullName: '',
      furigana: '',
      birthDate: '',
      gender: '',
      email: '',
      phone: '',
      postalCode: '',
      address: '',
      nearestStation: '',
      githubUrl: '',
      portfolioUrl: '',
      photoDataUrl: '',
      selfPr: '',
      careerVision: '',
      updatedAt: now,
    },
    resumeEntries: [],
    workSummary: {
      summaryText: '',
      coreStrengths: '',
      preferredRoles: '',
      updatedAt: now,
    },
    workProjects: [],
    certifications: [],
    skills: [],
  };
}

export function createSampleInventory(): CareerInventory {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    resumeProfile: {
      fullName: '佐藤 健太',
      furigana: 'さとう けんた',
      birthDate: '1993-06-18',
      gender: '回答しない',
      email: 'kenta.sato@example.jp',
      phone: '090-1234-5678',
      postalCode: '150-0002',
      address: '東京都渋谷区渋谷2-10-12',
      nearestStation: 'JR山手線 渋谷駅',
      githubUrl: 'https://github.com/kenta-sato-dev',
      portfolioUrl: 'https://zenn.dev/kenta_sato_dev',
      photoDataUrl: '',
      selfPr:
        'Web系SaaSおよび決済基盤のバックエンド・フロントエンド開発に約8年間従事してきました。ビジネス要件の整理からアーキテクチャ設計、パフォーマンスチューニング、CI/CD基盤整備まで一貫して推進できる点が強みです。数値計測に基づいた改善と、保守しやすい設計・ドキュメント整備を大切にしています。',
      careerVision:
        'これまでの大規模Webアプリケーション開発およびチームリードの経験を活かし、プロダクトの事業成長に直結する技術選定・基盤改善を担うシニアエンジニア／テックリードとして貢献したいと考えています。',
      updatedAt: now,
    },
    resumeEntries: [
      {
        id: 'edu-1',
        entryType: 'education',
        yearMonth: '2012-04',
        description: '東京情報工科大学 情報工学部 ソフトウェア工学科 入学',
        sortOrder: 0,
      },
      {
        id: 'edu-2',
        entryType: 'education',
        yearMonth: '2016-03',
        description: '東京情報工科大学 情報工学部 ソフトウェア工学科 卒業',
        sortOrder: 1,
      },
      {
        id: 'car-1',
        entryType: 'career',
        yearMonth: '2016-04',
        description: '株式会社ネクストシステムソリューションズ 入社（エンタープライズ開発部）',
        sortOrder: 2,
      },
      {
        id: 'car-2',
        entryType: 'career',
        yearMonth: '2019-09',
        description: '株式会社ネクストシステムソリューションズ 一身上の都合により退職',
        sortOrder: 3,
      },
      {
        id: 'car-3',
        entryType: 'career',
        yearMonth: '2019-10',
        description: '株式会社クラウドペイメント 入社（プロダクト開発本部 プラットフォームチーム）',
        sortOrder: 4,
      },
      {
        id: 'car-4',
        entryType: 'career',
        yearMonth: '2022-04',
        description: '株式会社クラウドペイメント テックリードに昇格（現在に至る）',
        sortOrder: 5,
      },
    ],
    workSummary: {
      summaryText:
        '新卒でSIerに入社し、Java / Spring Bootを用いた金融系業務システムの設計・開発を3年半経験。その後SaaSプロダクト企業へ転職し、TypeScript / Go / AWSを中心とした高トラフィック決済・請求管理プラットフォームの設計、マイクロサービス移行、開発生産性改善を主導しています。',
      coreStrengths:
        '・要件定義〜運用保守までの一気通貫したWebアプリケーション設計・開発力\n・Go / TypeScript / PostgreSQLによる高可用性API設計とクエリ最適化\n・Terraform / GitHub Actionsを用いたIaCおよびデプロイ自動化\n・5〜10名規模のスクラムチームにおける技術リード・コードレビュー・採用面接経験',
      preferredRoles:
        'シニアソフトウェアエンジニア / テックリード / バックエンド中心のフルスタック開発（リモート併用可）',
      updatedAt: now,
    },
    workProjects: [
      {
        id: 'proj-1',
        companyName: '株式会社クラウドペイメント',
        projectName: 'B2B法人向け請求・決済SaaSプラットフォーム刷新',
        startYm: '2022-04',
        endYm: '',
        isOngoing: true,
        role: 'テックリード / バックエンド・インフラ設計',
        teamSize: '9名（BE 4名 / FE 3名 / SRE 1名 / PM 1名）',
        phases: [
          '要件定義',
          '基本設計',
          '詳細設計',
          '実装・開発',
          'リリース・運用保守',
          'マネジメント・レビュー',
        ],
        techStack: ['Go', 'TypeScript', 'React', 'PostgreSQL', 'Redis', 'AWS ECS', 'Terraform'],
        overview:
          '月間トランザクション数800万件を超える法人決済・請求書発行SaaSのモノリスから段階的なモジュラモノリス／一部マイクロサービス化を主導。決済確定処理の冪等性担保と非同期バッチ基盤の再設計を担当。',
        achievements:
          '・PostgreSQLのインデックス再設計とRedisキャッシュ導入により、ピーク時API P95レイテンシを420msから95msへ約77%改善\n・GitHub ActionsとBlue/Greenデプロイを整備し、リリース頻度を週1回から1日複数回へ向上、デプロイ起因障害をゼロ件に削減\n・OpenAPIスキーマ駆動開発を導入し、フロントエンド・バックエンド間の結合手戻りを大幅に圧縮',
        sortOrder: 0,
      },
      {
        id: 'proj-2',
        companyName: '株式会社クラウドペイメント',
        projectName: '加盟店向けリアルタイム売上分析・管理ダッシュボード開発',
        startYm: '2019-10',
        endYm: '2022-03',
        isOngoing: false,
        role: 'フルスタックエンジニア',
        teamSize: '6名（エンジニア 5名 / デザイナー 1名）',
        phases: [
          '基本設計',
          '詳細設計',
          '実装・開発',
          '単体・結合テスト',
          'リリース・運用保守',
        ],
        techStack: ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Docker', 'AWS Lambda'],
        overview:
          '加盟店が日次・月次の決済状況や入金予定を確認できる管理画面を新規開発。ロールベース権限管理（RBAC）、CSV一括出力、監査ログ閲覧機能などを担当。',
        achievements:
          '・集計テーブルの事前マテリアライズ化により、10万件規模のCSVエクスポート処理時間を38秒から4秒へ短縮\n・Jest / PlaywrightによるE2E自動テストカバレッジを整備し、リグレッションバグ発生率を60%削減',
        sortOrder: 1,
      },
      {
        id: 'proj-3',
        companyName: '株式会社ネクストシステムソリューションズ',
        projectName: '大手損害保険会社向け 契約・査定管理基幹システム更改',
        startYm: '2016-04',
        endYm: '2019-09',
        isOngoing: false,
        role: '開発メンバー → サブリーダー（最終年度）',
        teamSize: '18名（自社チーム6名）',
        phases: ['詳細設計', '実装・開発', '単体・結合テスト', '総合テスト'],
        techStack: ['Java', 'Spring Boot', 'Oracle Database', 'Linux', 'Jenkins'],
        overview:
          'レガシー環境で稼働していた保険契約・査定業務システムのWeb刷新プロジェクト。契約変更ワークフローおよび夜間バッチ処理の設計・実装・性能試験を担当。',
        achievements:
          '・夜間バッチの並列処理化とSQLチューニングにより、バッチ完了時刻を約1時間40分短縮\n・新人3名のオンボーディングおよびコードレビュー基準書の作成を主導',
        sortOrder: 2,
      },
    ],
    certifications: [
      {
        id: 'cert-1',
        name: '応用情報技術者試験（AP）',
        category: 'ipa',
        issuer: 'IPA（情報処理推進機構）',
        acquiredYm: '2018-06',
        expiresYm: '',
        credentialId: 'AP-2018-04192',
        notes: 'アルゴリズム・ネットワーク・DB設計の基礎体系化に活用。',
        sortOrder: 0,
      },
      {
        id: 'cert-2',
        name: 'AWS Certified Solutions Architect - Professional',
        category: 'cloud',
        issuer: 'Amazon Web Services',
        acquiredYm: '2024-05',
        expiresYm: '2027-05',
        credentialId: 'AWS-SAP-984210',
        notes: 'マルチAZ構成、ネットワーク分離、コスト最適化設計の実務に直結。',
        sortOrder: 1,
      },
      {
        id: 'cert-3',
        name: 'データベーススペシャリスト試験（DB）',
        category: 'ipa',
        issuer: 'IPA（情報処理推進機構）',
        acquiredYm: '2021-12',
        expiresYm: '',
        credentialId: 'DB-2021-01184',
        notes: '物理設計・実行計画分析・トランザクション分離レベルの設計指針として活用。',
        sortOrder: 2,
      },
      {
        id: 'cert-4',
        name: 'TOEIC Listening & Reading Test 820点',
        category: 'language',
        issuer: 'IIBC',
        acquiredYm: '2023-11',
        expiresYm: '',
        credentialId: 'Score 820',
        notes: '英語の公式ドキュメント・RFC・GitHub Issueでの技術調査に対応可能。',
        sortOrder: 3,
      },
    ],
    skills: [
      {
        id: 'skill-1',
        name: 'TypeScript',
        category: 'language',
        years: 6.0,
        level: 5,
        lastUsedYear: '現在',
        notes: '型安全なフロントエンド・Node.jsバックエンド双方でアーキテクチャ設計・レビューが可能。',
        sortOrder: 0,
      },
      {
        id: 'skill-2',
        name: 'Go',
        category: 'language',
        years: 4.5,
        level: 4,
        lastUsedYear: '現在',
        notes: '高負荷決済API、非同期ワーカー、クリーンアーキテクチャでの設計・運用経験。',
        sortOrder: 1,
      },
      {
        id: 'skill-3',
        name: 'Java',
        category: 'language',
        years: 3.5,
        level: 3,
        lastUsedYear: '2019',
        notes: 'Spring Bootによる業務Webアプリ・バッチ処理の設計と性能チューニング。',
        sortOrder: 2,
      },
      {
        id: 'skill-4',
        name: 'React / Next.js',
        category: 'framework',
        years: 5.5,
        level: 4,
        lastUsedYear: '現在',
        notes: '管理画面・データテーブル・状態管理設計およびパフォーマンス改善。',
        sortOrder: 3,
      },
      {
        id: 'skill-5',
        name: 'AWS (ECS / RDS / Lambda / IAM)',
        category: 'cloud_infra',
        years: 5.0,
        level: 4,
        lastUsedYear: '現在',
        notes: '本番環境のネットワーク・コンテナ基盤・監視アラートの構築およびコスト最適化。',
        sortOrder: 4,
      },
      {
        id: 'skill-6',
        name: 'PostgreSQL',
        category: 'database',
        years: 6.0,
        level: 4,
        lastUsedYear: '現在',
        notes: 'スキーマ設計、EXPLAIN ANALYZEによるクエリ最適化、ロック競合解消。',
        sortOrder: 5,
      },
      {
        id: 'skill-7',
        name: 'SQLite',
        category: 'database',
        years: 3.0,
        level: 4,
        lastUsedYear: '現在',
        notes: 'ローカルツール・組み込みキャッシュ・テスト用インメモリDBの設計。',
        sortOrder: 6,
      },
      {
        id: 'skill-8',
        name: 'Terraform / GitHub Actions',
        category: 'tooling',
        years: 4.0,
        level: 4,
        lastUsedYear: '現在',
        notes: 'インフラコード化、自動テスト・セキュリティスキャン・Blue/Greenデプロイ構築。',
        sortOrder: 7,
      },
      {
        id: 'skill-9',
        name: 'スクラム開発・テックリード',
        category: 'methodology',
        years: 4.0,
        level: 4,
        lastUsedYear: '現在',
        notes: '技術選定ADR作成、設計レビュー、障害ポストモーテム運用。',
        sortOrder: 8,
      },
    ],
  };
}

export function sanitizeInventoryInput(raw: unknown): CareerInventory {
  if (!raw || typeof raw !== 'object') {
    throw new Error('インポートデータの形式が正しくありません。');
  }
  const obj = raw as Record<string, unknown>;
  const now = new Date().toISOString();

  const rawProfile =
    obj.resumeProfile && typeof obj.resumeProfile === 'object'
      ? (obj.resumeProfile as Record<string, unknown>)
      : {};

  const resumeProfile: ResumeProfile = {
    fullName: asString(rawProfile.fullName, 120),
    furigana: asString(rawProfile.furigana, 120),
    birthDate: asString(rawProfile.birthDate, 20),
    gender: asString(rawProfile.gender, 40),
    email: asString(rawProfile.email, 200),
    phone: asString(rawProfile.phone, 50),
    postalCode: asString(rawProfile.postalCode, 20),
    address: asString(rawProfile.address, 300),
    nearestStation: asString(rawProfile.nearestStation, 120),
    githubUrl: sanitizeSafeUrl(rawProfile.githubUrl),
    portfolioUrl: sanitizeSafeUrl(rawProfile.portfolioUrl),
    photoDataUrl: sanitizePhotoDataUrl(rawProfile.photoDataUrl),
    selfPr: asString(rawProfile.selfPr, 5000),
    careerVision: asString(rawProfile.careerVision, 5000),
    updatedAt: asString(rawProfile.updatedAt, 40) || now,
  };

  const resumeEntries: ResumeEntry[] = Array.isArray(obj.resumeEntries)
    ? obj.resumeEntries.slice(0, 200).map((item, idx) => {
        const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const entryType: ResumeEntryType = row.entryType === 'education' ? 'education' : 'career';
        return {
          id: sanitizeId(row.id),
          entryType,
          yearMonth: sanitizeYearMonth(row.yearMonth),
          description: asString(row.description, 400),
          sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : idx,
        };
      })
    : [];

  const rawSummary =
    obj.workSummary && typeof obj.workSummary === 'object'
      ? (obj.workSummary as Record<string, unknown>)
      : {};

  const workSummary: WorkSummary = {
    summaryText: asString(rawSummary.summaryText, 6000),
    coreStrengths: asString(rawSummary.coreStrengths, 6000),
    preferredRoles: asString(rawSummary.preferredRoles, 2000),
    updatedAt: asString(rawSummary.updatedAt, 40) || now,
  };

  const workProjects: WorkProject[] = Array.isArray(obj.workProjects)
    ? obj.workProjects.slice(0, 200).map((item, idx) => {
        const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          id: sanitizeId(row.id),
          companyName: asString(row.companyName, 200),
          projectName: asString(row.projectName, 200),
          startYm: sanitizeYearMonth(row.startYm),
          endYm: sanitizeYearMonth(row.endYm),
          isOngoing: Boolean(row.isOngoing),
          role: asString(row.role, 200),
          teamSize: asString(row.teamSize, 120),
          phases: sanitizePhases(row.phases),
          techStack: parseJsonStringArray(row.techStack),
          overview: asString(row.overview, 6000),
          achievements: asString(row.achievements, 6000),
          sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : idx,
        };
      })
    : [];

  const certifications: Certification[] = Array.isArray(obj.certifications)
    ? obj.certifications.slice(0, 300).map((item, idx) => {
        const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const cat = VALID_CERT_CATEGORIES.has(row.category as CertificationCategory)
          ? (row.category as CertificationCategory)
          : 'other';
        return {
          id: sanitizeId(row.id),
          name: asString(row.name, 200),
          category: cat,
          issuer: asString(row.issuer, 200),
          acquiredYm: sanitizeYearMonth(row.acquiredYm),
          expiresYm: sanitizeYearMonth(row.expiresYm),
          credentialId: asString(row.credentialId, 120),
          notes: asString(row.notes, 2000),
          sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : idx,
        };
      })
    : [];

  const skills: Skill[] = Array.isArray(obj.skills)
    ? obj.skills.slice(0, 500).map((item, idx) => {
        const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const cat = VALID_SKILL_CATEGORIES.has(row.category as SkillCategory)
          ? (row.category as SkillCategory)
          : 'language';
        return {
          id: sanitizeId(row.id),
          name: asString(row.name, 160),
          category: cat,
          years: sanitizeYears(row.years),
          level: sanitizeLevel(row.level),
          lastUsedYear: asString(row.lastUsedYear, 20),
          notes: asString(row.notes, 2000),
          sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : idx,
        };
      })
    : [];

  return {
    schemaVersion: 1,
    resumeProfile,
    resumeEntries,
    workSummary,
    workProjects,
    certifications,
    skills,
  };
}

function sqlLiteral(val: string | number): string {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : '0';
  }
  return `'${val.replace(/'/g, "''")}'`;
}

export class SqliteCareerStore {
  private SQL!: SqlJsStatic;
  private db!: Database;
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;

    const wasmPath = path.resolve(
      process.cwd(),
      'node_modules',
      'sql.js',
      'dist',
      'sql-wasm.wasm',
    );
    this.SQL = await initSqlJs({
      locateFile: () => wasmPath,
    });

    fs.mkdirSync(DATA_DIR, { recursive: true });
    const safeDbPath = ensureConfinedPath(DB_PATH);

    if (fs.existsSync(safeDbPath)) {
      const fileBytes = fs.readFileSync(safeDbPath);
      this.db = new this.SQL.Database(fileBytes);
      this.db.run(SCHEMA_SQL);
      this.ensureSingletonRows();
      this.persistToDisk();
    } else {
      this.db = new this.SQL.Database();
      this.db.run(SCHEMA_SQL);
      this.replaceAllInTransaction(createSampleInventory());
      this.persistToDisk();
    }

    this.initialized = true;
  }

  private ensureSingletonRows(): void {
    const profileCount = this.queryScalarNumber('SELECT COUNT(*) FROM resume_profile');
    if (profileCount === 0) {
      const now = new Date().toISOString();
      this.db.run('INSERT INTO resume_profile (id, updated_at) VALUES (1, ?)', [now]);
    }
    const summaryCount = this.queryScalarNumber('SELECT COUNT(*) FROM work_summary');
    if (summaryCount === 0) {
      const now = new Date().toISOString();
      this.db.run('INSERT INTO work_summary (id, updated_at) VALUES (1, ?)', [now]);
    }
  }

  private persistToDisk(): void {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const safeDbPath = ensureConfinedPath(DB_PATH);
    const tempPath = ensureConfinedPath(path.resolve(DATA_DIR, `${DB_FILENAME}.tmp`));
    const data = this.db.export();
    fs.writeFileSync(tempPath, Buffer.from(data));
    fs.renameSync(tempPath, safeDbPath);
  }

  private queryScalarNumber(sql: string, targetDb: Database = this.db): number {
    const stmt = targetDb.prepare(sql);
    try {
      if (stmt.step()) {
        const row = stmt.get();
        return Number(row[0] ?? 0);
      }
      return 0;
    } finally {
      stmt.free();
    }
  }

  private queryScalarString(sql: string, targetDb: Database = this.db): string {
    const stmt = targetDb.prepare(sql);
    try {
      if (stmt.step()) {
        const row = stmt.get();
        return String(row[0] ?? '');
      }
      return '';
    } finally {
      stmt.free();
    }
  }

  private readInventoryFromDb(targetDb: Database): CareerInventory {
    const now = new Date().toISOString();

    let resumeProfile: ResumeProfile = createEmptyInventory().resumeProfile;
    const pStmt = targetDb.prepare(
      `SELECT full_name, furigana, birth_date, gender, email, phone, postal_code, address,
              nearest_station, github_url, portfolio_url, photo_data_url, self_pr, career_vision, updated_at
       FROM resume_profile WHERE id = 1 LIMIT 1`,
    );
    try {
      if (pStmt.step()) {
        const r = pStmt.getAsObject();
        resumeProfile = {
          fullName: asString(r.full_name, 120),
          furigana: asString(r.furigana, 120),
          birthDate: asString(r.birth_date, 20),
          gender: asString(r.gender, 40),
          email: asString(r.email, 200),
          phone: asString(r.phone, 50),
          postalCode: asString(r.postal_code, 20),
          address: asString(r.address, 300),
          nearestStation: asString(r.nearest_station, 120),
          githubUrl: sanitizeSafeUrl(r.github_url),
          portfolioUrl: sanitizeSafeUrl(r.portfolio_url),
          photoDataUrl: sanitizePhotoDataUrl(r.photo_data_url),
          selfPr: asString(r.self_pr, 5000),
          careerVision: asString(r.career_vision, 5000),
          updatedAt: asString(r.updated_at, 40) || now,
        };
      }
    } finally {
      pStmt.free();
    }

    const resumeEntries: ResumeEntry[] = [];
    const eStmt = targetDb.prepare(
      `SELECT id, entry_type, year_month, description, sort_order
       FROM resume_entries ORDER BY sort_order ASC, year_month ASC`,
    );
    try {
      while (eStmt.step()) {
        const r = eStmt.getAsObject();
        resumeEntries.push({
          id: sanitizeId(r.id),
          entryType: r.entry_type === 'education' ? 'education' : 'career',
          yearMonth: sanitizeYearMonth(r.year_month),
          description: asString(r.description, 400),
          sortOrder: Number(r.sort_order ?? 0),
        });
      }
    } finally {
      eStmt.free();
    }

    let workSummary: WorkSummary = createEmptyInventory().workSummary;
    const sStmt = targetDb.prepare(
      `SELECT summary_text, core_strengths, preferred_roles, updated_at
       FROM work_summary WHERE id = 1 LIMIT 1`,
    );
    try {
      if (sStmt.step()) {
        const r = sStmt.getAsObject();
        workSummary = {
          summaryText: asString(r.summary_text, 6000),
          coreStrengths: asString(r.core_strengths, 6000),
          preferredRoles: asString(r.preferred_roles, 2000),
          updatedAt: asString(r.updated_at, 40) || now,
        };
      }
    } finally {
      sStmt.free();
    }

    const workProjects: WorkProject[] = [];
    const projStmt = targetDb.prepare(
      `SELECT id, company_name, project_name, start_ym, end_ym, is_ongoing, role, team_size,
              phases_json, tech_stack_json, overview, achievements, sort_order
       FROM work_projects ORDER BY sort_order ASC, start_ym DESC`,
    );
    try {
      while (projStmt.step()) {
        const r = projStmt.getAsObject();
        workProjects.push({
          id: sanitizeId(r.id),
          companyName: asString(r.company_name, 200),
          projectName: asString(r.project_name, 200),
          startYm: sanitizeYearMonth(r.start_ym),
          endYm: sanitizeYearMonth(r.end_ym),
          isOngoing: Number(r.is_ongoing ?? 0) === 1,
          role: asString(r.role, 200),
          teamSize: asString(r.team_size, 120),
          phases: sanitizePhases(r.phases_json),
          techStack: parseJsonStringArray(r.tech_stack_json),
          overview: asString(r.overview, 6000),
          achievements: asString(r.achievements, 6000),
          sortOrder: Number(r.sort_order ?? 0),
        });
      }
    } finally {
      projStmt.free();
    }

    const certifications: Certification[] = [];
    const certStmt = targetDb.prepare(
      `SELECT id, name, category, issuer, acquired_ym, expires_ym, credential_id, notes, sort_order
       FROM certifications ORDER BY sort_order ASC, acquired_ym DESC`,
    );
    try {
      while (certStmt.step()) {
        const r = certStmt.getAsObject();
        const cat = VALID_CERT_CATEGORIES.has(r.category as CertificationCategory)
          ? (r.category as CertificationCategory)
          : 'other';
        certifications.push({
          id: sanitizeId(r.id),
          name: asString(r.name, 200),
          category: cat,
          issuer: asString(r.issuer, 200),
          acquiredYm: sanitizeYearMonth(r.acquired_ym),
          expiresYm: sanitizeYearMonth(r.expires_ym),
          credentialId: asString(r.credential_id, 120),
          notes: asString(r.notes, 2000),
          sortOrder: Number(r.sort_order ?? 0),
        });
      }
    } finally {
      certStmt.free();
    }

    const skills: Skill[] = [];
    const skillStmt = targetDb.prepare(
      `SELECT id, name, category, years, level, last_used_year, notes, sort_order
       FROM skills ORDER BY sort_order ASC, years DESC`,
    );
    try {
      while (skillStmt.step()) {
        const r = skillStmt.getAsObject();
        const cat = VALID_SKILL_CATEGORIES.has(r.category as SkillCategory)
          ? (r.category as SkillCategory)
          : 'language';
        skills.push({
          id: sanitizeId(r.id),
          name: asString(r.name, 160),
          category: cat,
          years: sanitizeYears(r.years),
          level: sanitizeLevel(r.level),
          lastUsedYear: asString(r.last_used_year, 20),
          notes: asString(r.notes, 2000),
          sortOrder: Number(r.sort_order ?? 0),
        });
      }
    } finally {
      skillStmt.free();
    }

    return {
      schemaVersion: 1,
      resumeProfile,
      resumeEntries,
      workSummary,
      workProjects,
      certifications,
      skills,
    };
  }

  getInventory(): CareerInventory {
    return this.readInventoryFromDb(this.db);
  }

  getMeta(): SqliteMeta {
    const safeDbPath = ensureConfinedPath(DB_PATH);
    let fileSizeBytes = 0;
    let lastModifiedAt = new Date().toISOString();

    if (fs.existsSync(safeDbPath)) {
      const stat = fs.statSync(safeDbPath);
      fileSizeBytes = stat.size;
      lastModifiedAt = stat.mtime.toISOString();
    }

    const sqliteVersion = this.queryScalarString('SELECT sqlite_version()');
    const backups = this.listBackups();

    return {
      filePath: `./data/${DB_FILENAME}`,
      fileSizeBytes,
      lastModifiedAt,
      sqliteVersion,
      backupDir: './data/backups/',
      backupCount: backups.length,
      tables: [
        {
          name: 'resume_profile',
          label: '履歴書・基本情報',
          rowCount: this.queryScalarNumber('SELECT COUNT(*) FROM resume_profile'),
        },
        {
          name: 'resume_entries',
          label: '学歴・職歴行',
          rowCount: this.queryScalarNumber('SELECT COUNT(*) FROM resume_entries'),
        },
        {
          name: 'work_summary',
          label: '職務経歴サマリー',
          rowCount: this.queryScalarNumber('SELECT COUNT(*) FROM work_summary'),
        },
        {
          name: 'work_projects',
          label: '参画プロジェクト',
          rowCount: this.queryScalarNumber('SELECT COUNT(*) FROM work_projects'),
        },
        {
          name: 'certifications',
          label: '保有資格',
          rowCount: this.queryScalarNumber('SELECT COUNT(*) FROM certifications'),
        },
        {
          name: 'skills',
          label: '保有スキル',
          rowCount: this.queryScalarNumber('SELECT COUNT(*) FROM skills'),
        },
      ],
    };
  }

  private replaceAllInTransaction(data: CareerInventory): void {
    const clean = sanitizeInventoryInput(data);
    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run('DELETE FROM resume_profile');
      this.db.run('DELETE FROM resume_entries');
      this.db.run('DELETE FROM work_summary');
      this.db.run('DELETE FROM work_projects');
      this.db.run('DELETE FROM certifications');
      this.db.run('DELETE FROM skills');

      const p = clean.resumeProfile;
      this.db.run(
        `INSERT INTO resume_profile
          (id, full_name, furigana, birth_date, gender, email, phone, postal_code, address,
           nearest_station, github_url, portfolio_url, photo_data_url, self_pr, career_vision, updated_at)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          p.fullName,
          p.furigana,
          p.birthDate,
          p.gender,
          p.email,
          p.phone,
          p.postalCode,
          p.address,
          p.nearestStation,
          p.githubUrl,
          p.portfolioUrl,
          p.photoDataUrl,
          p.selfPr,
          p.careerVision,
          p.updatedAt,
        ],
      );

      for (let i = 0; i < clean.resumeEntries.length; i++) {
        const e = clean.resumeEntries[i];
        this.db.run(
          `INSERT INTO resume_entries (id, entry_type, year_month, description, sort_order)
           VALUES (?, ?, ?, ?, ?)`,
          [e.id, e.entryType, e.yearMonth, e.description, i],
        );
      }

      const ws = clean.workSummary;
      this.db.run(
        `INSERT INTO work_summary (id, summary_text, core_strengths, preferred_roles, updated_at)
         VALUES (1, ?, ?, ?, ?)`,
        [ws.summaryText, ws.coreStrengths, ws.preferredRoles, ws.updatedAt],
      );

      for (let i = 0; i < clean.workProjects.length; i++) {
        const proj = clean.workProjects[i];
        this.db.run(
          `INSERT INTO work_projects
            (id, company_name, project_name, start_ym, end_ym, is_ongoing, role, team_size,
             phases_json, tech_stack_json, overview, achievements, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            proj.id,
            proj.companyName,
            proj.projectName,
            proj.startYm,
            proj.endYm,
            proj.isOngoing ? 1 : 0,
            proj.role,
            proj.teamSize,
            JSON.stringify(proj.phases),
            JSON.stringify(proj.techStack),
            proj.overview,
            proj.achievements,
            i,
          ],
        );
      }

      for (let i = 0; i < clean.certifications.length; i++) {
        const cert = clean.certifications[i];
        this.db.run(
          `INSERT INTO certifications
            (id, name, category, issuer, acquired_ym, expires_ym, credential_id, notes, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            cert.id,
            cert.name,
            cert.category,
            cert.issuer,
            cert.acquiredYm,
            cert.expiresYm,
            cert.credentialId,
            cert.notes,
            i,
          ],
        );
      }

      for (let i = 0; i < clean.skills.length; i++) {
        const sk = clean.skills[i];
        this.db.run(
          `INSERT INTO skills
            (id, name, category, years, level, last_used_year, notes, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [sk.id, sk.name, sk.category, sk.years, sk.level, sk.lastUsedYear, sk.notes, i],
        );
      }

      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  saveResumeProfile(input: Partial<ResumeProfile>): void {
    const current = this.getInventory().resumeProfile;
    const merged: ResumeProfile = {
      ...current,
      fullName: input.fullName !== undefined ? asString(input.fullName, 120) : current.fullName,
      furigana: input.furigana !== undefined ? asString(input.furigana, 120) : current.furigana,
      birthDate: input.birthDate !== undefined ? asString(input.birthDate, 20) : current.birthDate,
      gender: input.gender !== undefined ? asString(input.gender, 40) : current.gender,
      email: input.email !== undefined ? asString(input.email, 200) : current.email,
      phone: input.phone !== undefined ? asString(input.phone, 50) : current.phone,
      postalCode:
        input.postalCode !== undefined ? asString(input.postalCode, 20) : current.postalCode,
      address: input.address !== undefined ? asString(input.address, 300) : current.address,
      nearestStation:
        input.nearestStation !== undefined
          ? asString(input.nearestStation, 120)
          : current.nearestStation,
      githubUrl:
        input.githubUrl !== undefined ? sanitizeSafeUrl(input.githubUrl) : current.githubUrl,
      portfolioUrl:
        input.portfolioUrl !== undefined
          ? sanitizeSafeUrl(input.portfolioUrl)
          : current.portfolioUrl,
      photoDataUrl:
        input.photoDataUrl !== undefined
          ? sanitizePhotoDataUrl(input.photoDataUrl)
          : current.photoDataUrl,
      selfPr: input.selfPr !== undefined ? asString(input.selfPr, 5000) : current.selfPr,
      careerVision:
        input.careerVision !== undefined ? asString(input.careerVision, 5000) : current.careerVision,
      updatedAt: new Date().toISOString(),
    };

    this.db.run(
      `INSERT INTO resume_profile
        (id, full_name, furigana, birth_date, gender, email, phone, postal_code, address,
         nearest_station, github_url, portfolio_url, photo_data_url, self_pr, career_vision, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         full_name = excluded.full_name,
         furigana = excluded.furigana,
         birth_date = excluded.birth_date,
         gender = excluded.gender,
         email = excluded.email,
         phone = excluded.phone,
         postal_code = excluded.postal_code,
         address = excluded.address,
         nearest_station = excluded.nearest_station,
         github_url = excluded.github_url,
         portfolio_url = excluded.portfolio_url,
         photo_data_url = excluded.photo_data_url,
         self_pr = excluded.self_pr,
         career_vision = excluded.career_vision,
         updated_at = excluded.updated_at`,
      [
        merged.fullName,
        merged.furigana,
        merged.birthDate,
        merged.gender,
        merged.email,
        merged.phone,
        merged.postalCode,
        merged.address,
        merged.nearestStation,
        merged.githubUrl,
        merged.portfolioUrl,
        merged.photoDataUrl,
        merged.selfPr,
        merged.careerVision,
        merged.updatedAt,
      ],
    );
    this.persistToDisk();
  }

  saveResumeEntries(entries: ResumeEntry[]): void {
    const sanitized = entries.slice(0, 200).map((item, idx) => ({
      id: sanitizeId(item.id),
      entryType: item.entryType === 'education' ? 'education' : 'career',
      yearMonth: sanitizeYearMonth(item.yearMonth),
      description: asString(item.description, 400),
      sortOrder: idx,
    }));

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run('DELETE FROM resume_entries');
      for (const e of sanitized) {
        this.db.run(
          `INSERT INTO resume_entries (id, entry_type, year_month, description, sort_order)
           VALUES (?, ?, ?, ?, ?)`,
          [e.id, e.entryType, e.yearMonth, e.description, e.sortOrder],
        );
      }
      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
    this.persistToDisk();
  }

  saveWorkSummary(input: Partial<WorkSummary>): void {
    const current = this.getInventory().workSummary;
    const merged: WorkSummary = {
      summaryText:
        input.summaryText !== undefined ? asString(input.summaryText, 6000) : current.summaryText,
      coreStrengths:
        input.coreStrengths !== undefined
          ? asString(input.coreStrengths, 6000)
          : current.coreStrengths,
      preferredRoles:
        input.preferredRoles !== undefined
          ? asString(input.preferredRoles, 2000)
          : current.preferredRoles,
      updatedAt: new Date().toISOString(),
    };

    this.db.run(
      `INSERT INTO work_summary (id, summary_text, core_strengths, preferred_roles, updated_at)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         summary_text = excluded.summary_text,
         core_strengths = excluded.core_strengths,
         preferred_roles = excluded.preferred_roles,
         updated_at = excluded.updated_at`,
      [merged.summaryText, merged.coreStrengths, merged.preferredRoles, merged.updatedAt],
    );
    this.persistToDisk();
  }

  private resolveSortOrder(
    table: 'work_projects' | 'certifications' | 'skills',
    id: string,
    providedSortOrder: unknown,
  ): number {
    if (
      providedSortOrder !== undefined &&
      providedSortOrder !== null &&
      providedSortOrder !== '' &&
      Number.isFinite(Number(providedSortOrder))
    ) {
      return Math.max(0, Math.floor(Number(providedSortOrder)));
    }

    const existingStmt = this.db.prepare(`SELECT sort_order FROM ${table} WHERE id = ? LIMIT 1`);
    try {
      existingStmt.bind([id]);
      if (existingStmt.step()) {
        const row = existingStmt.get();
        return Number(row[0] ?? 0);
      }
    } finally {
      existingStmt.free();
    }

    const nextOrder = this.queryScalarNumber(
      `SELECT COALESCE(MAX(sort_order), -1) + 1 FROM ${table}`,
    );
    return nextOrder;
  }

  private recordExists(
    table: 'work_projects' | 'certifications' | 'skills',
    id: string,
  ): boolean {
    const stmt = this.db.prepare(`SELECT 1 FROM ${table} WHERE id = ? LIMIT 1`);
    try {
      stmt.bind([id]);
      return stmt.step();
    } finally {
      stmt.free();
    }
  }

  private reorderTable(
    table: 'work_projects' | 'certifications' | 'skills',
    rawOrderedIds: unknown,
  ): void {
    if (!Array.isArray(rawOrderedIds)) {
      throw new Error('並び順IDリストの形式が正しくありません。');
    }

    const requestedIds = Array.from(
      new Set(
        rawOrderedIds
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .slice(0, 2000)
          .map((id) => sanitizeId(id)),
      ),
    );

    const existingIds: string[] = [];
    const listStmt = this.db.prepare(`SELECT id FROM ${table} ORDER BY sort_order ASC`);
    try {
      while (listStmt.step()) {
        const row = listStmt.get();
        if (typeof row[0] === 'string') {
          existingIds.push(row[0]);
        }
      }
    } finally {
      listStmt.free();
    }

    const existingSet = new Set(existingIds);
    const validRequested = requestedIds.filter((id) => existingSet.has(id));
    const requestedSet = new Set(validRequested);
    const remaining = existingIds.filter((id) => !requestedSet.has(id));
    const finalOrder = [...validRequested, ...remaining];

    this.db.run('BEGIN TRANSACTION');
    try {
      for (let i = 0; i < finalOrder.length; i++) {
        this.db.run(`UPDATE ${table} SET sort_order = ? WHERE id = ?`, [i, finalOrder[i]]);
      }
      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
    this.persistToDisk();
  }

  reorderWorkProjects(orderedIds: unknown): void {
    this.reorderTable('work_projects', orderedIds);
  }

  reorderCertifications(orderedIds: unknown): void {
    this.reorderTable('certifications', orderedIds);
  }

  reorderSkills(orderedIds: unknown): void {
    this.reorderTable('skills', orderedIds);
  }

  upsertWorkProject(
    input: Partial<WorkProject>,
    options?: { requireExisting?: boolean },
  ): WorkProject {
    const id = sanitizeId(input.id);
    if (options?.requireExisting && !this.recordExists('work_projects', id)) {
      throw new Error('更新対象のプロジェクトが見つかりません。');
    }
    const projectName = asString(input.projectName, 200).trim();
    if (!projectName) {
      throw new Error('プロジェクト名は必須です。');
    }
    const sortOrder = this.resolveSortOrder('work_projects', id, input.sortOrder);
    const clean: WorkProject = {
      id,
      companyName: asString(input.companyName, 200),
      projectName,
      startYm: sanitizeYearMonth(input.startYm),
      endYm: input.isOngoing ? '' : sanitizeYearMonth(input.endYm),
      isOngoing: Boolean(input.isOngoing),
      role: asString(input.role, 200),
      teamSize: asString(input.teamSize, 120),
      phases: sanitizePhases(input.phases),
      techStack: parseJsonStringArray(input.techStack),
      overview: asString(input.overview, 6000),
      achievements: asString(input.achievements, 6000),
      sortOrder,
    };

    this.db.run(
      `INSERT INTO work_projects
        (id, company_name, project_name, start_ym, end_ym, is_ongoing, role, team_size,
         phases_json, tech_stack_json, overview, achievements, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         company_name = excluded.company_name,
         project_name = excluded.project_name,
         start_ym = excluded.start_ym,
         end_ym = excluded.end_ym,
         is_ongoing = excluded.is_ongoing,
         role = excluded.role,
         team_size = excluded.team_size,
         phases_json = excluded.phases_json,
         tech_stack_json = excluded.tech_stack_json,
         overview = excluded.overview,
         achievements = excluded.achievements,
         sort_order = excluded.sort_order`,
      [
        clean.id,
        clean.companyName,
        clean.projectName,
        clean.startYm,
        clean.endYm,
        clean.isOngoing ? 1 : 0,
        clean.role,
        clean.teamSize,
        JSON.stringify(clean.phases),
        JSON.stringify(clean.techStack),
        clean.overview,
        clean.achievements,
        clean.sortOrder,
      ],
    );
    this.persistToDisk();
    return clean;
  }

  deleteWorkProject(id: string): void {
    this.db.run('DELETE FROM work_projects WHERE id = ?', [sanitizeId(id)]);
    this.persistToDisk();
  }

  upsertCertification(
    input: Partial<Certification>,
    options?: { requireExisting?: boolean },
  ): Certification {
    const id = sanitizeId(input.id);
    if (options?.requireExisting && !this.recordExists('certifications', id)) {
      throw new Error('更新対象の保有資格が見つかりません。');
    }
    const name = asString(input.name, 200).trim();
    if (!name) {
      throw new Error('資格名は必須です。');
    }
    const sortOrder = this.resolveSortOrder('certifications', id, input.sortOrder);
    const cat = VALID_CERT_CATEGORIES.has(input.category as CertificationCategory)
      ? (input.category as CertificationCategory)
      : 'other';

    const clean: Certification = {
      id,
      name,
      category: cat,
      issuer: asString(input.issuer, 200),
      acquiredYm: sanitizeYearMonth(input.acquiredYm),
      expiresYm: sanitizeYearMonth(input.expiresYm),
      credentialId: asString(input.credentialId, 120),
      notes: asString(input.notes, 2000),
      sortOrder,
    };

    this.db.run(
      `INSERT INTO certifications
        (id, name, category, issuer, acquired_ym, expires_ym, credential_id, notes, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         category = excluded.category,
         issuer = excluded.issuer,
         acquired_ym = excluded.acquired_ym,
         expires_ym = excluded.expires_ym,
         credential_id = excluded.credential_id,
         notes = excluded.notes,
         sort_order = excluded.sort_order`,
      [
        clean.id,
        clean.name,
        clean.category,
        clean.issuer,
        clean.acquiredYm,
        clean.expiresYm,
        clean.credentialId,
        clean.notes,
        clean.sortOrder,
      ],
    );
    this.persistToDisk();
    return clean;
  }

  deleteCertification(id: string): void {
    this.db.run('DELETE FROM certifications WHERE id = ?', [sanitizeId(id)]);
    this.persistToDisk();
  }

  upsertSkill(
    input: Partial<Skill>,
    options?: { requireExisting?: boolean },
  ): Skill {
    const id = sanitizeId(input.id);
    if (options?.requireExisting && !this.recordExists('skills', id)) {
      throw new Error('更新対象の保有スキルが見つかりません。');
    }
    const name = asString(input.name, 160).trim();
    if (!name) {
      throw new Error('スキル名は必須です。');
    }
    const sortOrder = this.resolveSortOrder('skills', id, input.sortOrder);
    const cat = VALID_SKILL_CATEGORIES.has(input.category as SkillCategory)
      ? (input.category as SkillCategory)
      : 'language';

    const clean: Skill = {
      id,
      name,
      category: cat,
      years: sanitizeYears(input.years),
      level: sanitizeLevel(input.level),
      lastUsedYear: asString(input.lastUsedYear, 20),
      notes: asString(input.notes, 2000),
      sortOrder,
    };

    this.db.run(
      `INSERT INTO skills
        (id, name, category, years, level, last_used_year, notes, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         category = excluded.category,
         years = excluded.years,
         level = excluded.level,
         last_used_year = excluded.last_used_year,
         notes = excluded.notes,
         sort_order = excluded.sort_order`,
      [
        clean.id,
        clean.name,
        clean.category,
        clean.years,
        clean.level,
        clean.lastUsedYear,
        clean.notes,
        clean.sortOrder,
      ],
    );
    this.persistToDisk();
    return clean;
  }

  deleteSkill(id: string): void {
    this.db.run('DELETE FROM skills WHERE id = ?', [sanitizeId(id)]);
    this.persistToDisk();
  }

  private getCurrentCounts(): SqliteBackupCounts {
    return {
      resumeEntries: this.queryScalarNumber('SELECT COUNT(*) FROM resume_entries'),
      workProjects: this.queryScalarNumber('SELECT COUNT(*) FROM work_projects'),
      certifications: this.queryScalarNumber('SELECT COUNT(*) FROM certifications'),
      skills: this.queryScalarNumber('SELECT COUNT(*) FROM skills'),
    };
  }

  private extractCountsFromSqliteBuffer(buffer: Buffer): SqliteBackupCounts {
    try {
      const inv = this.extractInventoryFromSqliteBuffer(buffer);
      return {
        resumeEntries: inv.resumeEntries.length,
        workProjects: inv.workProjects.length,
        certifications: inv.certifications.length,
        skills: inv.skills.length,
      };
    } catch {
      return {
        resumeEntries: 0,
        workProjects: 0,
        certifications: 0,
        skills: 0,
      };
    }
  }

  private writeBackupManifest(entries: SqliteBackupEntry[]): void {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const manifestPath = ensureConfinedBackupPath(BACKUP_MANIFEST_PATH);
    const tempPath = ensureConfinedBackupPath(path.resolve(BACKUPS_DIR, 'manifest.json.tmp'));
    fs.writeFileSync(tempPath, JSON.stringify({ version: 1, backups: entries }, null, 2), 'utf8');
    fs.renameSync(tempPath, manifestPath);
  }

  listBackups(): SqliteBackupEntry[] {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const manifestPath = ensureConfinedBackupPath(BACKUP_MANIFEST_PATH);
    let rawEntries: SqliteBackupEntry[] = [];
    let manifestDirty = false;

    if (fs.existsSync(manifestPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
          backups?: unknown[];
        };
        if (Array.isArray(parsed?.backups)) {
          for (const item of parsed.backups) {
            if (!item || typeof item !== 'object') continue;
            const rec = item as Record<string, unknown>;
            const id = asString(rec.id, 80).trim();
            const fileName = asString(rec.fileName, 140).trim();
            if (!VALID_BACKUP_ID_RE.test(id) || !VALID_BACKUP_FILENAME_RE.test(fileName)) {
              manifestDirty = true;
              continue;
            }
            const filePath = ensureConfinedBackupPath(path.resolve(BACKUPS_DIR, fileName));
            if (!fs.existsSync(filePath)) {
              manifestDirty = true;
              continue;
            }
            const stat = fs.statSync(filePath);
            const reason: SqliteBackupReason = VALID_BACKUP_REASONS.has(
              rec.reason as SqliteBackupReason,
            )
              ? (rec.reason as SqliteBackupReason)
              : 'manual';
            const rawCounts =
              rec.counts && typeof rec.counts === 'object'
                ? (rec.counts as Record<string, unknown>)
                : {};
            rawEntries.push({
              id,
              fileName,
              relativePath: `./data/backups/${fileName}`,
              createdAt: asString(rec.createdAt, 40) || stat.mtime.toISOString(),
              reason,
              note: asString(rec.note, 200),
              fileSizeBytes: stat.size,
              counts: {
                resumeEntries: Number(rawCounts.resumeEntries ?? 0) || 0,
                workProjects: Number(rawCounts.workProjects ?? 0) || 0,
                certifications: Number(rawCounts.certifications ?? 0) || 0,
                skills: Number(rawCounts.skills ?? 0) || 0,
              },
            });
          }
        }
      } catch {
        manifestDirty = true;
      }
    }

    // Reconcile any .sqlite backup files placed directly in ./data/backups/
    const knownFiles = new Set(rawEntries.map((e) => e.fileName));
    const diskFiles = fs.readdirSync(BACKUPS_DIR);
    for (const fileName of diskFiles) {
      if (!VALID_BACKUP_FILENAME_RE.test(fileName) || knownFiles.has(fileName)) {
        continue;
      }
      const filePath = ensureConfinedBackupPath(path.resolve(BACKUPS_DIR, fileName));
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) continue;
      const buf = fs.readFileSync(filePath);
      const idBase = fileName.replace(/\.sqlite$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
      const id = VALID_BACKUP_ID_RE.test(idBase) ? idBase : `bak_${crypto.randomBytes(4).toString('hex')}`;
      rawEntries.push({
        id,
        fileName,
        relativePath: `./data/backups/${fileName}`,
        createdAt: stat.mtime.toISOString(),
        reason: 'manual',
        note: 'サンドボックス内で検出されたファイル',
        fileSizeBytes: stat.size,
        counts: this.extractCountsFromSqliteBuffer(buf),
      });
      manifestDirty = true;
    }

    rawEntries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    if (manifestDirty) {
      this.writeBackupManifest(rawEntries);
    }

    return rawEntries;
  }

  createBackup(options?: { reason?: SqliteBackupReason; note?: string }): SqliteBackupEntry {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const existing = this.listBackups();
    const now = new Date();
    const stamp = formatBackupStamp(now);
    const suffix = crypto.randomBytes(3).toString('hex');
    const id = `bak_${stamp}_${suffix}`;
    const fileName = `career_${stamp}_${suffix}.sqlite`;
    const targetPath = ensureConfinedBackupPath(path.resolve(BACKUPS_DIR, fileName));
    const tempPath = ensureConfinedBackupPath(path.resolve(BACKUPS_DIR, `${fileName}.tmp`));

    const buffer = this.exportSqliteBuffer();
    fs.writeFileSync(tempPath, buffer);
    fs.renameSync(tempPath, targetPath);

    const reason: SqliteBackupReason =
      options?.reason && VALID_BACKUP_REASONS.has(options.reason) ? options.reason : 'manual';
    const note = asString(options?.note, 200).trim();

    const entry: SqliteBackupEntry = {
      id,
      fileName,
      relativePath: `./data/backups/${fileName}`,
      createdAt: now.toISOString(),
      reason,
      note,
      fileSizeBytes: buffer.length,
      counts: this.getCurrentCounts(),
    };

    const nextList = [entry, ...existing.filter((item) => item.fileName !== fileName)];

    // Prune oldest auto_* backups beyond MAX_AUTO_BACKUPS while preserving manual backups
    let autoSeen = 0;
    const pruned: SqliteBackupEntry[] = [];
    for (const item of nextList) {
      if (item.reason === 'manual') {
        pruned.push(item);
        continue;
      }
      autoSeen++;
      if (autoSeen <= MAX_AUTO_BACKUPS) {
        pruned.push(item);
      } else {
        const oldPath = ensureConfinedBackupPath(path.resolve(BACKUPS_DIR, item.fileName));
        if (fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
        }
      }
    }

    this.writeBackupManifest(pruned);
    return entry;
  }

  getBackupFile(backupId: string): { entry: SqliteBackupEntry; buffer: Buffer } {
    const cleanId = asString(backupId, 80).trim();
    if (!VALID_BACKUP_ID_RE.test(cleanId)) {
      throw new Error('バックアップIDの形式が正しくありません。');
    }
    const entry = this.listBackups().find((item) => item.id === cleanId);
    if (!entry) {
      throw new Error('指定されたバックアップ履歴が見つかりません。');
    }
    const filePath = ensureConfinedBackupPath(path.resolve(BACKUPS_DIR, entry.fileName));
    if (!fs.existsSync(filePath)) {
      throw new Error('バックアップファイルがディスク上に見つかりません。');
    }
    return { entry, buffer: fs.readFileSync(filePath) };
  }

  restoreBackup(backupId: string): {
    restored: SqliteBackupEntry;
    safetyBackup: SqliteBackupEntry;
  } {
    const { entry, buffer } = this.getBackupFile(backupId);
    // Validate and extract BEFORE taking a safety snapshot or mutating live DB
    const extracted = this.extractInventoryFromSqliteBuffer(buffer);
    const safetyBackup = this.createBackup({
      reason: 'auto_before_restore',
      note: `復元前の自動保存（復元元: ${entry.note || entry.fileName}）`,
    });
    this.replaceAllInTransaction(extracted);
    this.persistToDisk();
    return { restored: entry, safetyBackup };
  }

  deleteBackup(backupId: string): void {
    const cleanId = asString(backupId, 80).trim();
    if (!VALID_BACKUP_ID_RE.test(cleanId)) {
      throw new Error('バックアップIDの形式が正しくありません。');
    }
    const existing = this.listBackups();
    const target = existing.find((item) => item.id === cleanId);
    if (!target) {
      throw new Error('削除対象のバックアップ履歴が見つかりません。');
    }
    const filePath = ensureConfinedBackupPath(path.resolve(BACKUPS_DIR, target.fileName));
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    const remaining = existing.filter((item) => item.id !== cleanId);
    this.writeBackupManifest(remaining);
  }

  importJson(rawPayload: unknown, mode: 'replace' | 'merge'): void {
    const incoming = sanitizeInventoryInput(rawPayload);

    this.createBackup({
      reason: 'auto_before_import',
      note: mode === 'merge' ? 'JSONマージ前の自動保存' : 'JSON上書きインポート前の自動保存',
    });

    if (mode === 'replace') {
      this.replaceAllInTransaction(incoming);
      this.persistToDisk();
      return;
    }

    // Merge mode: update profile/summary fields if non-empty, merge lists by ID or name
    const current = this.getInventory();
    const mergedProfile: ResumeProfile = { ...current.resumeProfile };
    (Object.keys(incoming.resumeProfile) as Array<keyof ResumeProfile>).forEach((key) => {
      if (key !== 'updatedAt' && incoming.resumeProfile[key]) {
        mergedProfile[key] = incoming.resumeProfile[key];
      }
    });
    mergedProfile.updatedAt = new Date().toISOString();

    const mergedSummary: WorkSummary = {
      summaryText: incoming.workSummary.summaryText || current.workSummary.summaryText,
      coreStrengths: incoming.workSummary.coreStrengths || current.workSummary.coreStrengths,
      preferredRoles: incoming.workSummary.preferredRoles || current.workSummary.preferredRoles,
      updatedAt: new Date().toISOString(),
    };

    const mergeById = <T extends { id: string }>(base: T[], extra: T[]): T[] => {
      const map = new Map<string, T>();
      for (const item of base) map.set(item.id, item);
      for (const item of extra) map.set(item.id, item);
      return Array.from(map.values());
    };

    const merged: CareerInventory = {
      schemaVersion: 1,
      resumeProfile: mergedProfile,
      resumeEntries: mergeById(current.resumeEntries, incoming.resumeEntries),
      workSummary: mergedSummary,
      workProjects: mergeById(current.workProjects, incoming.workProjects),
      certifications: mergeById(current.certifications, incoming.certifications),
      skills: mergeById(current.skills, incoming.skills),
    };

    this.replaceAllInTransaction(merged);
    this.persistToDisk();
  }

  exportSqliteBuffer(): Buffer {
    return Buffer.from(this.db.export());
  }

  private extractInventoryFromSqliteBuffer(buffer: Buffer): CareerInventory {
    if (!Buffer.isBuffer(buffer) || buffer.length < 100) {
      throw new Error('有効なSQLiteファイルではありません（ファイルサイズが不足しています）。');
    }
    const header = buffer.subarray(0, 16).toString('utf8');
    if (header !== SQLITE_MAGIC_HEADER) {
      throw new Error('SQLite 3形式のファイルではありません。');
    }

    let candidateDb: Database | null = null;
    try {
      candidateDb = new this.SQL.Database(new Uint8Array(buffer));

      // Verify expected tables exist inside uploaded SQLite file
      const tableStmt = candidateDb.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table'",
      );
      const existingTables = new Set<string>();
      try {
        while (tableStmt.step()) {
          const row = tableStmt.get();
          if (typeof row[0] === 'string') {
            existingTables.add(row[0]);
          }
        }
      } finally {
        tableStmt.free();
      }

      const requiredTables = [
        'resume_profile',
        'resume_entries',
        'work_summary',
        'work_projects',
        'certifications',
        'skills',
      ];
      const missing = requiredTables.filter((t) => !existingTables.has(t));
      if (missing.length > 0) {
        throw new Error(
          `CareerStack用のテーブルが不足しています（不足: ${missing.join(', ')}）。`,
        );
      }

      // Extract safely into typed objects, then rebuild in our clean DB schema
      // (neutralizes any foreign triggers, views, or malformed pages)
      return this.readInventoryFromDb(candidateDb);
    } finally {
      if (candidateDb) {
        candidateDb.close();
      }
    }
  }

  importSqliteBuffer(buffer: Buffer): void {
    const extracted = this.extractInventoryFromSqliteBuffer(buffer);
    this.createBackup({
      reason: 'auto_before_import',
      note: 'SQLiteインポート前の自動保存',
    });
    this.replaceAllInTransaction(extracted);
    this.persistToDisk();
  }

  exportSqlDump(): string {
    const data = this.getInventory();
    const lines: string[] = [
      '-- CareerStack SQLite Dump',
      `-- Exported at: ${new Date().toISOString()}`,
      'PRAGMA foreign_keys=OFF;',
      'BEGIN TRANSACTION;',
      SCHEMA_SQL.trim(),
      'DELETE FROM resume_profile;',
      'DELETE FROM resume_entries;',
      'DELETE FROM work_summary;',
      'DELETE FROM work_projects;',
      'DELETE FROM certifications;',
      'DELETE FROM skills;',
    ];

    const p = data.resumeProfile;
    lines.push(
      `INSERT INTO resume_profile (id, full_name, furigana, birth_date, gender, email, phone, postal_code, address, nearest_station, github_url, portfolio_url, photo_data_url, self_pr, career_vision, updated_at) VALUES (1, ${[
        p.fullName,
        p.furigana,
        p.birthDate,
        p.gender,
        p.email,
        p.phone,
        p.postalCode,
        p.address,
        p.nearestStation,
        p.githubUrl,
        p.portfolioUrl,
        p.photoDataUrl,
        p.selfPr,
        p.careerVision,
        p.updatedAt,
      ]
        .map(sqlLiteral)
        .join(', ')});`,
    );

    for (const e of data.resumeEntries) {
      lines.push(
        `INSERT INTO resume_entries (id, entry_type, year_month, description, sort_order) VALUES (${[
          e.id,
          e.entryType,
          e.yearMonth,
          e.description,
          e.sortOrder,
        ]
          .map(sqlLiteral)
          .join(', ')});`,
      );
    }

    const ws = data.workSummary;
    lines.push(
      `INSERT INTO work_summary (id, summary_text, core_strengths, preferred_roles, updated_at) VALUES (1, ${[
        ws.summaryText,
        ws.coreStrengths,
        ws.preferredRoles,
        ws.updatedAt,
      ]
        .map(sqlLiteral)
        .join(', ')});`,
    );

    for (const proj of data.workProjects) {
      lines.push(
        `INSERT INTO work_projects (id, company_name, project_name, start_ym, end_ym, is_ongoing, role, team_size, phases_json, tech_stack_json, overview, achievements, sort_order) VALUES (${[
          proj.id,
          proj.companyName,
          proj.projectName,
          proj.startYm,
          proj.endYm,
          proj.isOngoing ? 1 : 0,
          proj.role,
          proj.teamSize,
          JSON.stringify(proj.phases),
          JSON.stringify(proj.techStack),
          proj.overview,
          proj.achievements,
          proj.sortOrder,
        ]
          .map(sqlLiteral)
          .join(', ')});`,
      );
    }

    for (const cert of data.certifications) {
      lines.push(
        `INSERT INTO certifications (id, name, category, issuer, acquired_ym, expires_ym, credential_id, notes, sort_order) VALUES (${[
          cert.id,
          cert.name,
          cert.category,
          cert.issuer,
          cert.acquiredYm,
          cert.expiresYm,
          cert.credentialId,
          cert.notes,
          cert.sortOrder,
        ]
          .map(sqlLiteral)
          .join(', ')});`,
      );
    }

    for (const sk of data.skills) {
      lines.push(
        `INSERT INTO skills (id, name, category, years, level, last_used_year, notes, sort_order) VALUES (${[
          sk.id,
          sk.name,
          sk.category,
          sk.years,
          sk.level,
          sk.lastUsedYear,
          sk.notes,
          sk.sortOrder,
        ]
          .map(sqlLiteral)
          .join(', ')});`,
      );
    }

    lines.push('COMMIT;');
    return lines.join('\n') + '\n';
  }

  reset(mode: 'empty' | 'sample'): void {
    this.createBackup({
      reason: 'auto_before_reset',
      note: mode === 'sample' ? 'サンプル復元前の自動保存' : '白紙クリア前の自動保存',
    });
    const next = mode === 'sample' ? createSampleInventory() : createEmptyInventory();
    this.replaceAllInTransaction(next);
    this.persistToDisk();
  }
}
