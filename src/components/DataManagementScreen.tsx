import React, { useEffect, useState } from 'react';
import { Database, Download, FileCode2, FileJson, FileText, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { CareerInventory, SqliteMeta } from '../types/career';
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
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRegisterPrimaryAction: (action: { label: string; onClick: () => void; disabled?: boolean } | null) => void;
}

export function DataManagementScreen({
  inventory,
  meta,
  saving,
  onImportJson,
  onImportSqlite,
  onReset,
  onNotify,
  onRegisterPrimaryAction,
}: DataManagementScreenProps) {
  const [jsonMode, setJsonMode] = useState<'replace' | 'merge'>('replace');
  const [confirmResetMode, setConfirmResetMode] = useState<'empty' | 'sample' | null>(null);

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
    const today = new Date().toISOString().slice(0, 10);
    onRegisterPrimaryAction({
      label: 'SQLiteを書き出す',
      onClick: () => {
        void downloadFromEndpoint('/api/export/sqlite', `career_inventory_${today}.sqlite`);
      },
    });
    return () => onRegisterPrimaryAction(null);
  }, []);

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

      {/* Section 2: Export */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-5">
          <h2 className="text-lg font-semibold text-slate-900">エクスポート（ローカル書き出し）</h2>
          <p className="mt-1 text-sm text-slate-500">
            用途に合わせてA4 PDF・SQLiteバイナリ・SQLダンプ・JSONバックアップ・Markdownドキュメント・CSV形式でダウンロードできます。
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
            <div>
              <div className="text-sm font-medium text-slate-900">
                SQLite データベースファイル（.sqlite）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                完全なSQLite 3形式バイナリ。ローカルバックアップや他環境への移行、外部SQLiteクライアントでの閲覧に最適です。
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
