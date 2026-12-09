import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Briefcase,
  Code2,
  Database,
  FileUser,
  Menu,
  X,
} from 'lucide-react';
import { CertificationsScreen } from './components/CertificationsScreen';
import { DataManagementScreen } from './components/DataManagementScreen';
import { FloatingAiChat } from './components/FloatingAiChat';
import { ResumeScreen } from './components/ResumeScreen';
import { SkillsScreen } from './components/SkillsScreen';
import { WorkHistoryScreen } from './components/WorkHistoryScreen';
import { careerApi } from './services/careerApi';
import type {
  CareerInventory,
  Certification,
  NavSection,
  ResumeEntry,
  ResumeProfile,
  Skill,
  SqliteBackupEntry,
  SqliteMeta,
  WorkProject,
  WorkSummary,
} from './types/career';
import { formatBytes, formatDateTimeJa } from './utils/formatters';

interface NavItem {
  id: NavSection;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'resume',
    label: '履歴書',
    description: '基本情報・学歴・職歴・自己PR',
    icon: FileUser,
  },
  {
    id: 'work',
    label: '職務経歴書',
    description: '職務要約・参画プロジェクト',
    icon: Briefcase,
  },
  {
    id: 'certifications',
    label: '保有資格',
    description: 'IPA・クラウド・有効期限管理',
    icon: Award,
  },
  {
    id: 'skills',
    label: '保有スキル',
    description: '言語・技術スタック・熟練度',
    icon: Code2,
  },
  {
    id: 'data',
    label: 'データ管理・SQLite',
    description: 'インポート・エクスポート・DB',
    icon: Database,
  },
];

interface PrimaryAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('resume');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [inventory, setInventory] = useState<CareerInventory | null>(null);
  const [meta, setMeta] = useState<SqliteMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [primaryAction, setPrimaryAction] = useState<PrimaryAction | null>(null);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await careerApi.fetchInventory();
      setInventory(res.data);
      setMeta(res.meta);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'データの読み込みに失敗しました。',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const runMutation = async (
    task: () => Promise<{ data: CareerInventory; meta: SqliteMeta }>,
    successMessage: string,
  ) => {
    setSaving(true);
    try {
      const res = await task();
      setInventory(res.data);
      setMeta(res.meta);
      notify('success', successMessage);
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : '保存処理中にエラーが発生しました。',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveResume = async (profile: ResumeProfile, entries: ResumeEntry[]) => {
    await runMutation(async () => {
      await careerApi.saveResumeProfile(profile);
      return careerApi.saveResumeEntries(entries);
    }, '履歴書データをSQLiteに保存しました。');
  };

  const handleSaveWorkSummary = async (summary: WorkSummary) => {
    await runMutation(
      () => careerApi.saveWorkSummary(summary),
      '職務要約をSQLiteに保存しました。',
    );
  };

  const handleSaveProject = async (project: Partial<WorkProject>) => {
    await runMutation(
      () => careerApi.saveWorkProject(project),
      project.id
        ? 'プロジェクト経歴を更新しました。'
        : '新規プロジェクトをSQLiteに保存しました。',
    );
  };

  const handleDeleteProject = async (id: string) => {
    await runMutation(
      () => careerApi.deleteWorkProject(id),
      'プロジェクト経歴を削除しました。',
    );
  };

  const handleReorderProjects = async (orderedIds: string[]) => {
    await runMutation(
      () => careerApi.reorderWorkProjects(orderedIds),
      'プロジェクトの並び順をSQLiteに保存しました。',
    );
  };

  const handleSaveCertification = async (cert: Partial<Certification>) => {
    await runMutation(
      () => careerApi.saveCertification(cert),
      cert.id ? '保有資格を更新しました。' : '保有資格をSQLiteに保存しました。',
    );
  };

  const handleDeleteCertification = async (id: string) => {
    await runMutation(
      () => careerApi.deleteCertification(id),
      '保有資格を削除しました。',
    );
  };

  const handleReorderCertifications = async (orderedIds: string[]) => {
    await runMutation(
      () => careerApi.reorderCertifications(orderedIds),
      '保有資格の並び順をSQLiteに保存しました。',
    );
  };

  const handleSaveSkill = async (skill: Partial<Skill>) => {
    await runMutation(
      () => careerApi.saveSkill(skill),
      skill.id ? '保有スキルを更新しました。' : '保有スキルをSQLiteに保存しました。',
    );
  };

  const handleDeleteSkill = async (id: string) => {
    await runMutation(
      () => careerApi.deleteSkill(id),
      '保有スキルを削除しました。',
    );
  };

  const handleReorderSkills = async (orderedIds: string[]) => {
    await runMutation(
      () => careerApi.reorderSkills(orderedIds),
      '保有スキルの並び順をSQLiteに保存しました。',
    );
  };

  const handleImportJson = async (data: unknown, mode: 'replace' | 'merge') => {
    await runMutation(
      () => careerApi.importJson(data, mode),
      mode === 'merge'
        ? 'JSONデータを現在のSQLiteデータベースへマージしました。'
        : 'JSONデータからSQLiteデータベースを復元しました。',
    );
  };

  const handleImportSqlite = async (file: File) => {
    await runMutation(
      () => careerApi.importSqlite(file),
      `SQLiteファイル（${file.name}）を検証し、復元しました。`,
    );
  };

  const handleReset = async (mode: 'empty' | 'sample') => {
    await runMutation(
      () => careerApi.reset(mode),
      mode === 'sample'
        ? 'サンプルデータをSQLiteに復元しました（変更前の状態はバックアップ履歴に自動保存済み）。'
        : 'すべてのデータをクリアしました（変更前の状態はバックアップ履歴に自動保存済み）。',
    );
  };

  const handleRestoreBackup = async (id: string): Promise<SqliteBackupEntry[] | null> => {
    setSaving(true);
    try {
      const res = await careerApi.restoreBackup(id);
      setInventory(res.data);
      setMeta(res.meta);
      notify(
        'success',
        `バックアップ（${res.restored.note || res.restored.fileName}）から復元しました。復元前の状態も自動保存しています。`,
      );
      return res.backups;
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'バックアップからの復元に失敗しました。',
      );
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleExportPdf = async (scope: 'all' | 'resume' | 'work' | 'certs_skills') => {
    setSaving(true);
    try {
      const filename = await careerApi.downloadPdf(scope);
      notify('success', `${filename} をPDF出力しました。`);
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'PDF出力中にエラーが発生しました。',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExportWord = async (scope: 'all' | 'resume' | 'work' | 'certs_skills') => {
    setSaving(true);
    try {
      const filename = await careerApi.downloadWord(scope);
      notify('success', `${filename} をWord出力しました。`);
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Word出力中にエラーが発生しました。',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = async (scope: 'all' | 'resume' | 'work' | 'certs_skills') => {
    setSaving(true);
    try {
      const filename = await careerApi.downloadExcel(scope);
      notify('success', `${filename} をExcel出力しました。`);
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Excel出力中にエラーが発生しました。',
      );
    } finally {
      setSaving(false);
    }
  };

  const currentNavItem = NAV_ITEMS.find((n) => n.id === activeNav) ?? NAV_ITEMS[0];

  const getCountForNav = (id: NavSection): number | null => {
    if (!inventory) return null;
    if (id === 'work') return inventory.workProjects.length;
    if (id === 'certifications') return inventory.certifications.length;
    if (id === 'skills') return inventory.skills.length;
    return null;
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
        <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          CareerStack
        </span>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="メニューを閉じる"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation items */}
      <nav className="flex-1 overflow-y-auto px-3 py-5" aria-label="メインメニュー">
        <div className="mb-2 px-2.5 text-[11px] font-medium text-slate-400">
          キャリア棚卸しメニュー
        </div>
        <ul className="space-y-1">
          {NAV_ITEMS.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            const count = getCountForNav(item.id);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveNav(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-blue-50 text-blue-800 font-semibold'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-blue-700' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate text-sm whitespace-nowrap">{item.label}</span>
                  </span>
                  {count !== null && (
                    <span
                      className={`ml-2 font-mono text-xs tabular-nums ${
                        active ? 'text-blue-700' : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-6 mb-2 border-t border-slate-100 pt-5 px-2.5 text-[11px] font-medium text-slate-400">
          ローカル保存・移行
        </div>
        <ul className="space-y-1">
          {NAV_ITEMS.slice(4).map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveNav(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-blue-50 text-blue-800 font-semibold'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-blue-700' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate text-sm whitespace-nowrap">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Quiet SQLite storage footer */}
      {meta && (
        <div className="border-t border-slate-200 px-5 py-4 text-[11px] text-slate-500">
          <div className="font-mono text-slate-700 truncate">{meta.filePath}</div>
          <div className="mt-1 flex items-center justify-between font-mono tabular-nums text-slate-400">
            <span>{formatBytes(meta.fileSizeBytes)}</span>
            <span>{formatDateTimeJa(meta.lastModifiedAt)}</span>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:fixed lg:inset-y-0 lg:left-0 lg:block lg:w-64">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw]">{renderSidebarContent()}</aside>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-64">
        {/* Top Header Bar: Breadcrumb on left + 1 Primary Contextual Action on right */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="メニューを開く"
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden text-slate-400 sm:inline whitespace-nowrap">
                キャリア棚卸し
              </span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="truncate font-semibold text-slate-900 whitespace-nowrap">
                {currentNavItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {primaryAction && (
              <button
                type="button"
                disabled={primaryAction.disabled}
                onClick={primaryAction.onClick}
                className="whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-45"
              >
                {primaryAction.label}
              </button>
            )}
          </div>
        </header>

        {/* Inline Feedback Toast */}
        {toast && (
          <div className="no-print px-4 pt-4 sm:px-6 lg:px-8">
            <div
              role="status"
              className={`mx-auto flex max-w-6xl items-center justify-between rounded-md border px-4 py-2.5 text-sm ${
                toast.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="通知を閉じる"
                className="ml-4 rounded p-1 hover:bg-black/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active Screen Container */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="no-print mb-6">
            <p className="text-sm text-slate-500">{currentNavItem.description}</p>
          </div>

          {loading ? (
            <div className="space-y-4">
              <div className="h-12 w-72 animate-pulse rounded-md bg-slate-200/70" />
              <div className="h-64 w-full animate-pulse rounded-lg border border-slate-200 bg-white" />
            </div>
          ) : loadError || !inventory || !meta ? (
            <div className="rounded-lg border border-red-200 bg-white p-8 text-center">
              <h2 className="text-base font-semibold text-slate-900">
                データベースの読み込みに失敗しました
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadInventory()}
                className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                再読み込み
              </button>
            </div>
          ) : (
            <>
              {activeNav === 'resume' && (
                <ResumeScreen
                  profile={inventory.resumeProfile}
                  entries={inventory.resumeEntries}
                  saving={saving}
                  onSaveResume={handleSaveResume}
                  onExportPdf={handleExportPdf}
                  onExportWord={handleExportWord}
                  onExportExcel={handleExportExcel}
                  onRegisterPrimaryAction={setPrimaryAction}
                />
              )}
              {activeNav === 'work' && (
                <WorkHistoryScreen
                  summary={inventory.workSummary}
                  projects={inventory.workProjects}
                  saving={saving}
                  onSaveSummary={handleSaveWorkSummary}
                  onSaveProject={handleSaveProject}
                  onDeleteProject={handleDeleteProject}
                  onReorderProjects={handleReorderProjects}
                  onExportPdf={handleExportPdf}
                  onExportWord={handleExportWord}
                  onExportExcel={handleExportExcel}
                  onRegisterPrimaryAction={setPrimaryAction}
                />
              )}
              {activeNav === 'certifications' && (
                <CertificationsScreen
                  certifications={inventory.certifications}
                  saving={saving}
                  onSaveCertification={handleSaveCertification}
                  onDeleteCertification={handleDeleteCertification}
                  onReorderCertifications={handleReorderCertifications}
                  onExportPdf={handleExportPdf}
                  onExportWord={handleExportWord}
                  onExportExcel={handleExportExcel}
                  onRegisterPrimaryAction={setPrimaryAction}
                />
              )}
              {activeNav === 'skills' && (
                <SkillsScreen
                  skills={inventory.skills}
                  saving={saving}
                  onSaveSkill={handleSaveSkill}
                  onDeleteSkill={handleDeleteSkill}
                  onReorderSkills={handleReorderSkills}
                  onExportPdf={handleExportPdf}
                  onExportWord={handleExportWord}
                  onExportExcel={handleExportExcel}
                  onRegisterPrimaryAction={setPrimaryAction}
                />
              )}
              {activeNav === 'data' && (
                <DataManagementScreen
                  inventory={inventory}
                  meta={meta}
                  saving={saving}
                  onImportJson={handleImportJson}
                  onImportSqlite={handleImportSqlite}
                  onReset={handleReset}
                  onRestoreBackup={handleRestoreBackup}
                  onMetaChange={setMeta}
                  onNotify={notify}
                  onRegisterPrimaryAction={setPrimaryAction}
                />
              )}
            </>
          )}
        </main>
      </div>

      <FloatingAiChat activeSection={activeNav} />
    </div>
  );
}
