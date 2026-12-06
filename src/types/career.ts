export type NavSection = 'resume' | 'work' | 'certifications' | 'skills' | 'data';

export type ResumeEntryType = 'education' | 'career';

export interface ResumeProfile {
  fullName: string;
  furigana: string;
  birthDate: string;
  gender: string;
  email: string;
  phone: string;
  postalCode: string;
  address: string;
  nearestStation: string;
  githubUrl: string;
  portfolioUrl: string;
  photoDataUrl: string;
  selfPr: string;
  careerVision: string;
  updatedAt: string;
}

export interface ResumeEntry {
  id: string;
  entryType: ResumeEntryType;
  yearMonth: string;
  description: string;
  sortOrder: number;
}

export interface WorkSummary {
  summaryText: string;
  coreStrengths: string;
  preferredRoles: string;
  updatedAt: string;
}

export type ProjectPhase =
  | '要件定義'
  | '基本設計'
  | '詳細設計'
  | '実装・開発'
  | '単体・結合テスト'
  | '総合テスト'
  | 'リリース・運用保守'
  | 'マネジメント・レビュー';

export const ALL_PROJECT_PHASES: ProjectPhase[] = [
  '要件定義',
  '基本設計',
  '詳細設計',
  '実装・開発',
  '単体・結合テスト',
  '総合テスト',
  'リリース・運用保守',
  'マネジメント・レビュー',
];

export interface WorkProject {
  id: string;
  companyName: string;
  projectName: string;
  startYm: string;
  endYm: string;
  isOngoing: boolean;
  role: string;
  teamSize: string;
  phases: ProjectPhase[];
  techStack: string[];
  overview: string;
  achievements: string;
  sortOrder: number;
}

export type CertificationCategory = 'ipa' | 'cloud' | 'vendor' | 'language' | 'other';

export const CERTIFICATION_CATEGORY_LABELS: Record<CertificationCategory, string> = {
  ipa: 'IPA・国家資格',
  cloud: 'クラウド',
  vendor: 'ベンダー・OSS',
  language: '語学',
  other: 'その他',
};

export interface Certification {
  id: string;
  name: string;
  category: CertificationCategory;
  issuer: string;
  acquiredYm: string;
  expiresYm: string;
  credentialId: string;
  notes: string;
  sortOrder: number;
}

export type SkillCategory =
  | 'language'
  | 'framework'
  | 'cloud_infra'
  | 'database'
  | 'tooling'
  | 'methodology';

export const SKILL_CATEGORY_LABELS: Record<SkillCategory, string> = {
  language: 'プログラミング言語',
  framework: 'フレームワーク・ライブラリ',
  cloud_infra: 'インフラ・クラウド',
  database: 'DB・ミドルウェア',
  tooling: '開発ツール・CI/CD',
  methodology: '設計・開発手法',
};

export type SkillLevel = 1 | 2 | 3 | 4 | 5;

export const SKILL_LEVEL_LABELS: Record<SkillLevel, string> = {
  1: '基礎学習・検証',
  2: '指示のもと実装可',
  3: '自走して設計・実装可',
  4: 'リード・レビュー可',
  5: 'アーキテクチャ策定・推進',
};

export interface Skill {
  id: string;
  name: string;
  category: SkillCategory;
  years: number;
  level: SkillLevel;
  lastUsedYear: string;
  notes: string;
  sortOrder: number;
}

export interface CareerInventory {
  schemaVersion: number;
  exportedAt?: string;
  resumeProfile: ResumeProfile;
  resumeEntries: ResumeEntry[];
  workSummary: WorkSummary;
  workProjects: WorkProject[];
  certifications: Certification[];
  skills: Skill[];
}

export interface SqliteTableStat {
  name: string;
  label: string;
  rowCount: number;
}

export type SqliteBackupReason =
  | 'manual'
  | 'auto_before_restore'
  | 'auto_before_import'
  | 'auto_before_reset';

export interface SqliteBackupCounts {
  resumeEntries: number;
  workProjects: number;
  certifications: number;
  skills: number;
}

export interface SqliteBackupEntry {
  id: string;
  fileName: string;
  relativePath: string;
  createdAt: string;
  reason: SqliteBackupReason;
  note: string;
  fileSizeBytes: number;
  counts: SqliteBackupCounts;
}

export interface SqliteMeta {
  filePath: string;
  fileSizeBytes: number;
  lastModifiedAt: string;
  sqliteVersion: string;
  backupDir: string;
  backupCount: number;
  tables: SqliteTableStat[];
}

export interface InventoryResponse {
  data: CareerInventory;
  meta: SqliteMeta;
}

export interface BackupListResponse {
  backupDir: string;
  backups: SqliteBackupEntry[];
}

