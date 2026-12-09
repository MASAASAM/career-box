import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Database,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  History,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { careerApi } from '../services/careerApi';
import type {
  CareerInventory,
  SqliteBackupEntry,
  SqliteBackupReason,
  SqliteMeta,
} from '../types/career';
import {
  buildCareerMarkdown,
  buildCertificationsCsv,
  buildSkillsCsv,
  formatBytes,
  formatDateTimeJa,
  triggerBlobDownload,
} from '../utils/formatters';

interface DataManagementScreenProps {
  inventory: CareerInventory;
  meta: SqliteMeta;
  saving: boolean;
  onImportJson: (data: unknown, mode: 'replace' | 'merge') => Promise<void>;
  onImportSqlite: (file: File) => Promise<void>;
  onReset: (mode: 'empty' | 'sample') => Promise<void>;
  onRestoreBackup: (id: string) => Promise<SqliteBackupEntry[] | null>;
  onMetaChange: (meta: SqliteMeta) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRegisterPrimaryAction: (action: { label: string; onClick: () => void; disabled?: boolean } | null) => void;
}

const BACKUP_REASON_LABELS: Record<SqliteBackupReason, string> = {
  manual: '手動保存',
  auto_before_restore: '復元前自動',
  auto_before_import: 'インポート前自動',
  auto_before_reset: '初期化前自動',
};

export function DataManagementScreen({
  inventory,
  meta,
  saving,
  onImportJson,
  onImportSqlite,
  onReset,
  onRestoreBackup,
  onMetaChange,
  onNotify,
  onRegisterPrimaryAction,
}: DataManagementScreenProps) {
  const [jsonMode, setJsonMode] = useState<'replace' | 'merge'>('replace');
  const [confirmResetMode, setConfirmResetMode] = useState<'empty' | 'sample' | null>(null);

  // Sandboxed backup history state
  const [backups, setBackups] = useState<SqliteBackupEntry[]>([]);
  const [backupDir, setBackupDir] = useState<string>(meta.backupDir || './data/backups/');
  const [backupsLoading, setBackupsLoading] = useState(true);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupNote, setBackupNote] = useState('');
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [confirmDeleteBackupId, setConfirmDeleteBackupId] = useState<string | null>(null);

  const loadBackups = useCallback(async () => {
    setBackupsLoading(true);
    try {
      const res = await careerApi.fetchBackups();
      setBackups(res.backups);
      setBackupDir(res.backupDir);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'バックアップ履歴の取得に失敗しました。',
      );
    } finally {
      setBackupsLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups, meta.backupCount, meta.lastModifiedAt]);

  const handleCreateBackup = useCallback(
    async (noteText?: string) => {
      setBackupBusy(true);
      try {
        const res = await careerApi.createBackup(noteText ?? backupNote);
        setBackups(res.backups);
        setBackupDir(res.backupDir);
        onMetaChange(res.meta);
        if (noteText === undefined) {
          setBackupNote('');
        }
        onNotify(
          'success',
          `サンドボックス（${res.backup.relativePath}）にバックアップを保存しました。`,
        );
      } catch (err) {
        onNotify(
          'error',
          err instanceof Error ? err.message : 'バックアップの作成に失敗しました。',
        );
      } finally {
        setBackupBusy(false);
      }
    },
    [backupNote, onMetaChange, onNotify],
  );

  const handleDeleteBackup = async (id: string) => {
    setBackupBusy(true);
    try {
      const res = await careerApi.deleteBackup(id);
      setBackups(res.backups);
      setBackupDir(res.backupDir);
      onMetaChange(res.meta);
      setConfirmDeleteBackupId(null);
      onNotify('success', '選択したバックアップ履歴を削除しました。');
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'バックアップの削除に失敗しました。',
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const downloadFromEndpoint = async (endpoint: string, fallbackName: string) => {
    try {
      const res = await fetch(endpoint);
      if (!res.ok) {
        throw new Error(`ダウンロードに失敗しました（HTTP ${res.status}）`);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition');
      const match = cd?.match(/filename="([^"]+)"/);
      triggerBlobDownload(blob, match ? match[1] : fallbackName);
      onNotify('success', `${match ? match[1] : fallbackName} をエクスポートしました。`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'エクスポート中にエラーが発生しました。',
      );
    }
  };

  useEffect(() => {
    onRegisterPrimaryAction({
      label: backupBusy ? '保存中...' : 'バックアップを作成',
      disabled: saving || backupBusy,
      onClick: () => {
        void handleCreateBackup();
      },
    });
    return () => onRegisterPrimaryAction(null);
  }, [backupBusy, saving, handleCreateBackup, onRegisterPrimaryAction]);

  const handleExportMarkdown = () => {
    const md = buildCareerMarkdown(inventory);
    const today = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      new Blob([md], { type: 'text/markdown;charset=utf-8' }),
      `career_inventory_${today}.md`,
    );
    onNotify('success', `career_inventory_${today}.md をエクスポートしました。`);
  };

  const handleExportSkillsCsv = () => {
    const csv = buildSkillsCsv(inventory.skills);
    const today = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `skills_${today}.csv`,
    );
    onNotify('success', `skills_${today}.csv をエクスポートしました。`);
  };

  const handleExportCertsCsv = () => {
    const csv = buildCertificationsCsv(inventory.certifications);
    const today = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `certifications_${today}.csv`,
    );
    onNotify('success', `certifications_${today}.csv をエクスポートしました。`);
  };

  const handleJsonFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await onImportJson(parsed, jsonMode);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error
          ? `JSON読み込みエラー: ${err.message}`
          : '有効なJSONファイルではありません。',
      );
    }
  };

  const handleSqliteFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onImportSqlite(file);
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-8">
      {/* Section 1: Local SQLite Database Status & Tables */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-5">
          <h2 className="text-lg font-semibold text-slate-900">ローカルSQLiteデータベース</h2>
          <p className="mt-1 text-sm text-slate-500">
            すべての入力内容はサーバー上の標準SQLite 3ファイルに正規化テーブルとしてリアルタイム保存されます。書き出したファイルは DB Browser for SQLite や sqlite3 コマンドで直接参照できます。
          </p>
        </div>

        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-6 py-4">
            <div className="text-xs text-slate-500">保存先ファイル</div>
            <div className="mt-1 truncate font-mono text-xs font-medium text-slate-900">
              {meta.filePath}
            </div>
          </div>
          <div className="px-6 py-4">
            <div className="text-xs text-slate-500">ファイルサイズ</div>
            <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
              {formatBytes(meta.fileSizeBytes)}
            </div>
          </div>
          <div className="px-6 py-4">
            <div className="text-xs text-slate-500">SQLiteバージョン</div>
            <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
              {meta.sqliteVersion || '3.x'}
            </div>
          </div>
          <div className="px-6 py-4">
            <div className="text-xs text-slate-500">最終ファイル更新</div>
            <div className="mt-1 font-mono text-xs tabular-nums text-slate-800">
              {formatDateTimeJa(meta.lastModifiedAt)}
            </div>
          </div>
        </div>

        <div className="border-t border-slate-200 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="px-6 py-2.5">テーブル名</th>
                <th className="px-6 py-2.5">格納データ</th>
                <th className="w-32 px-6 py-2.5 text-right">レコード件数</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {meta.tables.map((t) => (
                <tr key={t.name}>
                  <td className="px-6 py-2.5 font-mono text-xs text-slate-800">{t.name}</td>
                  <td className="px-6 py-2.5 text-xs text-slate-600">{t.label}</td>
                  <td className="px-6 py-2.5 text-right font-mono text-xs font-medium tabular-nums text-slate-900">
                    {t.rowCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Sandboxed SQLite Backup History */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-blue-700 shrink-0" />
                <h2 className="text-lg font-semibold text-slate-900">
                  SQLite バックアップ履歴（アプリ内サンドボックス保存）
                </h2>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                Downloads などの汎用フォルダではなく、アプリ専用の保存領域（
                <span className="font-mono text-xs text-slate-700">{backupDir}</span>
                ）にスナップショットを世代管理します。インポート・復元・初期化の前にも自動で保護バックアップを作成します。
              </p>
            </div>
            <div className="font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap shrink-0">
              保存済み {backups.length} 世代 · 合計{' '}
              {formatBytes(backups.reduce((sum, item) => sum + item.fileSizeBytes, 0))}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateBackup();
            }}
            className="mt-4 flex flex-wrap items-center gap-2.5"
          >
            <input
              type="text"
              value={backupNote}
              onChange={(e) => setBackupNote(e.target.value)}
              maxLength={120}
              placeholder="メモ（任意）例：資格34件登録後・職務経歴書提出前"
              className="min-w-64 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
            <button
              type="submit"
              disabled={saving || backupBusy}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-45"
            >
              <Archive className="h-3.5 w-3.5" />
              {backupBusy ? 'バックアップ作成中...' : 'サンドボックスに保存'}
            </button>
          </form>
        </div>

        {backupsLoading ? (
          <div className="px-6 py-8 text-sm text-slate-500">バックアップ履歴を読み込み中...</div>
        ) : backups.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              まだサンドボックス内にバックアップ履歴がありません
            </p>
            <p className="mt-1 text-xs text-slate-500">
              上の「サンドボックスに保存」ボタンから、現在のSQLiteデータベースのスナップショットを安全に保管できます。
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="w-40 px-5 py-2.5">作成日時</th>
                  <th className="px-4 py-2.5">種別・メモ / ファイル名</th>
                  <th className="w-60 px-4 py-2.5">収録件数</th>
                  <th className="w-24 px-4 py-2.5 text-right">サイズ</th>
                  <th className="w-48 px-5 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {backups.map((item) => (
                  <tr key={item.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateTimeJa(item.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={
                            item.reason === 'manual'
                              ? 'font-semibold text-blue-700'
                              : 'font-medium text-slate-500'
                          }
                        >
                          {BACKUP_REASON_LABELS[item.reason]}
                        </span>
                        {item.note && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-slate-900 font-medium">{item.note}</span>
                          </>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {item.relativePath}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      経歴 {item.counts.resumeEntries} · 案件 {item.counts.workProjects} · 資格{' '}
                      {item.counts.certifications} · スキル {item.counts.skills}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {formatBytes(item.fileSizeBytes)}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {confirmRestoreId === item.id ? (
                          <div className="inline-flex items-center gap-1.5 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-xs">
                            <button
                              type="button"
                              disabled={saving || backupBusy}
                              onClick={() => {
                                void (async () => {
                                  const updated = await onRestoreBackup(item.id);
                                  if (updated) {
                                    setBackups(updated);
                                  }
                                  setConfirmRestoreId(null);
                                })();
                              }}
                              className="font-semibold text-blue-800 hover:underline"
                            >
                              復元確定
                            </button>
                            <span className="text-blue-300">/</span>
                            <button
                              type="button"
                              onClick={() => setConfirmRestoreId(null)}
                              className="text-slate-600 hover:underline"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={saving || backupBusy}
                            onClick={() => {
                              setConfirmDeleteBackupId(null);
                              setConfirmRestoreId(item.id);
                            }}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                          >
                            <RotateCcw className="h-3 w-3" />
                            復元
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            void downloadFromEndpoint(
                              `/api/backups/${encodeURIComponent(item.id)}/download`,
                              item.fileName,
                            )
                          }
                          aria-label={`${item.fileName}をダウンロード`}
                          title="コピーをダウンロード"
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>

                        {confirmDeleteBackupId === item.id ? (
                          <div className="inline-flex items-center gap-1 text-xs">
                            <button
                              type="button"
                              disabled={backupBusy}
                              onClick={() => void handleDeleteBackup(item.id)}
                              className="font-semibold text-red-700 hover:underline"
                            >
                              削除
                            </button>
                            <span className="text-slate-300">/</span>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteBackupId(null)}
                              className="text-slate-500 hover:underline"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={backupBusy}
                            onClick={() => {
                              setConfirmRestoreId(null);
                              setConfirmDeleteBackupId(item.id);
                            }}
                            aria-label={`${item.fileName}を削除`}
                            className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section 3: Export */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-5">
          <h2 className="text-lg font-semibold text-slate-900">エクスポート（ローカル書き出し）</h2>
          <p className="mt-1 text-sm text-slate-500">
            用途に合わせてA4 PDF・Microsoft Word（.docx）・Microsoft Excel（.xlsx）・SQLiteバイナリ・SQLダンプ・JSONバックアップ・Markdown・CSV形式でダウンロードできます。
          </p>
        </div>

        <div className="divide-y divide-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div className="max-w-xl">
              <div className="text-sm font-medium text-slate-900">
                A4 PDF ドキュメント（.pdf）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                日本語フォント埋め込み・自動折り返し・ページ跨ぎ見出し再表示に対応。すべての項目が見切れず綺麗に収まるA4 PDFを生成します。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/pdf?scope=all',
                    `career_inventory_${today}.pdf`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
              >
                <Download className="h-3.5 w-3.5" />
                総合 PDF（すべて）
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/pdf?scope=resume',
                    `resume_${today}.pdf`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                履歴書 PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/pdf?scope=work',
                    `work_history_${today}.pdf`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                職務経歴書 PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/pdf?scope=certs_skills',
                    `certifications_skills_${today}.pdf`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                資格・スキル PDF
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div className="max-w-xl">
              <div className="text-sm font-medium text-slate-900">
                Microsoft Word ドキュメント（.docx）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                提出先に合わせて文言や体裁を直接編集できるA4 Word形式で書き出します。表ヘッダーのページ跨ぎ繰り返しや証明写真の埋め込みにも対応しています。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/docx?scope=all',
                    `career_inventory_${today}.docx`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100"
              >
                <FileText className="h-3.5 w-3.5" />
                総合 Word（すべて）
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/docx?scope=resume',
                    `resume_${today}.docx`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                履歴書 Word
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/docx?scope=work',
                    `work_history_${today}.docx`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                職務経歴書 Word
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/docx?scope=certs_skills',
                    `certifications_skills_${today}.docx`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                資格・スキル Word
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div className="max-w-xl">
              <div className="text-sm font-medium text-slate-900">
                Microsoft Excel ブック（.xlsx）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                履歴書・職務経歴書・保有資格・保有スキルをシート分けしたExcelブックを出力します。経験年数・熟練度の数値書式やA4印刷設定・見出し行固定にも対応しています。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/xlsx?scope=all',
                    `career_inventory_${today}.xlsx`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                総合 Excel（すべて）
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/xlsx?scope=resume',
                    `resume_${today}.xlsx`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                履歴書 Excel
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/xlsx?scope=work',
                    `work_history_${today}.xlsx`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                職務経歴書 Excel
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFromEndpoint(
                    '/api/export/xlsx?scope=certs_skills',
                    `certifications_skills_${today}.xlsx`,
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                資格・スキル Excel
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div>
              <div className="text-sm font-medium text-slate-900">
                SQLite データベースファイル（.sqlite・外部移行用ダウンロード）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                他PCへの移行や外部SQLiteクライアントでの閲覧用にバイナリを書き出します。日常のバックアップは誤削除防止のため上の「アプリ内サンドボックス保存」をご利用ください。
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void downloadFromEndpoint(
                  '/api/export/sqlite',
                  `career_inventory_${today}.sqlite`,
                )
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Database className="h-3.5 w-3.5" />
              .sqlite をダウンロード
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div>
              <div className="text-sm font-medium text-slate-900">
                SQL ダンプファイル（.sql）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                テーブル定義（CREATE TABLE）と全レコードの INSERT 文をテキスト形式で出力します。Gitでの差分管理にも便利です。
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void downloadFromEndpoint('/api/export/sql', `career_inventory_${today}.sql`)
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              .sql をダウンロード
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div>
              <div className="text-sm font-medium text-slate-900">
                構造化 JSON バックアップ（.json）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                履歴書・職務経歴書・資格・スキルを1つのJSONファイルにまとめます。再インポート時のマージにも対応しています。
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void downloadFromEndpoint('/api/export/json', `career_inventory_${today}.json`)
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileJson className="h-3.5 w-3.5" />
              .json をダウンロード
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div>
              <div className="text-sm font-medium text-slate-900">
                Markdown キャリアシート（.md）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                GitHub・Notion・社内ドキュメントや転職媒体への貼り付けにそのまま使える整形済みMarkdownを出力します。
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileText className="h-3.5 w-3.5" />
              .md をダウンロード
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div>
              <div className="text-sm font-medium text-slate-900">
                スプレッドシート用 CSV（UTF-8 BOM付）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                ExcelやGoogleスプレッドシートで文字化けせず開ける形式で、保有スキル一覧・保有資格一覧を個別出力します。
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportSkillsCsv}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                スキル CSV
              </button>
              <button
                type="button"
                onClick={handleExportCertsCsv}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                資格 CSV
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Import */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-5">
          <h2 className="text-lg font-semibold text-slate-900">インポート（ローカル読み込み・復元）</h2>
          <p className="mt-1 text-sm text-slate-500">
            過去にエクスポートした `.sqlite` または `.json` ファイルを読み込み、スキーマ検証のうえで現在のデータベースへ反映します。
          </p>
        </div>

        <div className="divide-y divide-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
            <div className="max-w-xl">
              <div className="text-sm font-medium text-slate-900">
                SQLite ファイル（.sqlite / .db）から復元
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                SQLite 3ヘッダーおよび全6テーブル構造を安全に検証したうえで、現在のデータベースを置き換えます。
              </p>
            </div>
            <label
              className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 ${
                saving ? 'pointer-events-none opacity-50' : ''
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              .sqlite ファイルを選択
              <input
                type="file"
                accept=".sqlite,.sqlite3,.db,application/x-sqlite3,application/octet-stream"
                onChange={(e) => void handleSqliteFileChange(e)}
                className="sr-only"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
            <div className="max-w-xl space-y-2">
              <div className="text-sm font-medium text-slate-900">
                JSON ファイル（.json）から復元
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    name="json-import-mode"
                    checked={jsonMode === 'replace'}
                    onChange={() => setJsonMode('replace')}
                    className="text-blue-700 focus:ring-blue-600"
                  />
                  全データを上書き置換
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="radio"
                    name="json-import-mode"
                    checked={jsonMode === 'merge'}
                    onChange={() => setJsonMode('merge')}
                    className="text-blue-700 focus:ring-blue-600"
                  />
                  既存データにマージ（ID単位で更新・追加）
                </label>
              </div>
            </div>

            <label
              className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 ${
                saving ? 'pointer-events-none opacity-50' : ''
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              .json ファイルを選択
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleJsonFileChange(e)}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Section 4: Database Reset */}
      <section className="rounded-lg border border-slate-200 bg-white px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">データベースの初期化</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              自分の経験を一から入力したい場合は「白紙にクリア」、構成例を確認したい場合は「サンプルデータを復元」を実行してください。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {confirmResetMode === 'sample' ? (
              <div className="inline-flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs">
                <span className="text-amber-900">サンプルで上書きしますか？</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    void (async () => {
                      await onReset('sample');
                      setConfirmResetMode(null);
                    })();
                  }}
                  className="font-semibold text-amber-900 underline"
                >
                  実行
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetMode(null)}
                  className="text-slate-600 hover:underline"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmResetMode('sample')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                サンプルデータを復元
              </button>
            )}

            {confirmResetMode === 'empty' ? (
              <div className="inline-flex items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs">
                <span className="text-red-900">全データを削除しますか？</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    void (async () => {
                      await onReset('empty');
                      setConfirmResetMode(null);
                    })();
                  }}
                  className="font-semibold text-red-700 underline"
                >
                  削除実行
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetMode(null)}
                  className="text-slate-600 hover:underline"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmResetMode('empty')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                白紙にクリア
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
