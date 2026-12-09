import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  ExternalLink,
  GripVertical,
  Plus,
  Printer,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ResumeEntry, ResumeEntryType, ResumeProfile } from '../types/career';
import { formatYm, isSafeHttpUrl } from '../utils/formatters';
import { reorderIdsByDrop } from '../utils/reorder';

interface ResumeScreenProps {
  profile: ResumeProfile;
  entries: ResumeEntry[];
  saving: boolean;
  onSaveResume: (profile: ResumeProfile, entries: ResumeEntry[]) => Promise<void>;
  onExportPdf: (scope: 'resume') => Promise<void>;
  onExportWord: (scope: 'resume') => Promise<void>;
  onExportExcel: (scope: 'resume') => Promise<void>;
  onRegisterPrimaryAction: (action: { label: string; onClick: () => void; disabled?: boolean } | null) => void;
}

const MAX_PHOTO_BYTES = 1_500_000;

export function ResumeScreen({
  profile,
  entries,
  saving,
  onSaveResume,
  onExportPdf,
  onExportWord,
  onExportExcel,
  onRegisterPrimaryAction,
}: ResumeScreenProps) {
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [draftProfile, setDraftProfile] = useState<ResumeProfile>(profile);
  const [draftEntries, setDraftEntries] = useState<ResumeEntry[]>(entries);
  const [isDirty, setIsDirty] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Quick-add row state
  const [newEntryType, setNewEntryType] = useState<ResumeEntryType>('career');
  const [newYearMonth, setNewYearMonth] = useState('');
  const [newDescription, setNewDescription] = useState('');

  // Drag-and-drop state (armed via grip handle so text inputs stay selectable)
  const [dragArmedId, setDragArmedId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  useEffect(() => {
    setDraftProfile(profile);
    setDraftEntries(entries);
    setIsDirty(false);
  }, [profile, entries]);

  const handleSave = async () => {
    await onSaveResume(draftProfile, draftEntries);
    setIsDirty(false);
  };

  const handleDownloadResumeExport = async (exporter: (scope: 'resume') => Promise<void>) => {
    if (isDirty) {
      await handleSave();
    }
    await exporter('resume');
  };

  const handleDownloadResumePdf = async () => {
    await handleDownloadResumeExport(onExportPdf);
  };

  useEffect(() => {
    if (mode === 'preview') {
      onRegisterPrimaryAction({
        label: '履歴書PDFを出力',
        onClick: () => {
          void handleDownloadResumePdf();
        },
        disabled: saving,
      });
    } else {
      onRegisterPrimaryAction({
        label: saving ? '保存中...' : '変更を保存',
        onClick: () => {
          void handleSave();
        },
        disabled: saving || !isDirty,
      });
    }
    return () => onRegisterPrimaryAction(null);
  }, [mode, saving, isDirty, draftProfile, draftEntries]);

  const updateField = <K extends keyof ResumeProfile>(key: K, value: ResumeProfile[K]) => {
    setDraftProfile((prev) => ({ ...prev, [key]: value }));
    setIsDirty(true);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setPhotoError('PNG / JPEG / WebP 形式の画像を選択してください。');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError('画像サイズは 1.5MB 以下にしてください。');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateField('photoDataUrl', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDescription.trim()) return;
    const next: ResumeEntry = {
      id: `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      entryType: newEntryType,
      yearMonth: newYearMonth.trim(),
      description: newDescription.trim(),
      sortOrder: draftEntries.length,
    };
    setDraftEntries((prev) => [...prev, next]);
    setNewYearMonth('');
    setNewDescription('');
    setIsDirty(true);
  };

  const handleUpdateEntry = (
    id: string,
    patch: Partial<Pick<ResumeEntry, 'entryType' | 'yearMonth' | 'description'>>,
  ) => {
    setDraftEntries((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    setIsDirty(true);
  };

  const handleDeleteEntry = (id: string) => {
    setDraftEntries((prev) => prev.filter((row) => row.id !== id));
    setIsDirty(true);
  };

  const handleMoveEntry = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draftEntries.length) return;
    const copy = [...draftEntries];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    setDraftEntries(copy.map((item, idx) => ({ ...item, sortOrder: idx })));
    setIsDirty(true);
  };

  const handleDropEntry = (targetId: string) => {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      setDragArmedId(null);
      return;
    }
    const allIds = draftEntries.map((row) => row.id);
    const nextIds = reorderIdsByDrop(allIds, draggedId, targetId);
    if (nextIds) {
      const entryMap = new Map(draftEntries.map((row) => [row.id, row]));
      const reordered = nextIds
        .map((id) => entryMap.get(id))
        .filter((row): row is ResumeEntry => Boolean(row))
        .map((row, idx) => ({ ...row, sortOrder: idx }));
      setDraftEntries(reordered);
      setIsDirty(true);
    }
    setDraggedId(null);
    setDragOverId(null);
    setDragArmedId(null);
  };

  const handleSortEntriesChronologically = () => {
    const sorted = [...draftEntries].sort((a, b) => {
      if (a.entryType !== b.entryType) {
        return a.entryType === 'education' ? -1 : 1;
      }
      const ymA = a.yearMonth || '9999-99';
      const ymB = b.yearMonth || '9999-99';
      if (ymA !== ymB) return ymA.localeCompare(ymB);
      return a.sortOrder - b.sortOrder;
    });
    setDraftEntries(sorted.map((item, idx) => ({ ...item, sortOrder: idx })));
    setIsDirty(true);
  };

  const educationEntries = draftEntries.filter((e) => e.entryType === 'education');
  const careerEntries = draftEntries.filter((e) => e.entryType === 'career');

  return (
    <div className="space-y-6">
      {/* Sub-toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
              mode === 'edit'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            編集モード
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
              mode === 'preview'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            印刷プレビュー
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="mr-1">
            {isDirty ? '未保存の変更があります' : 'SQLiteに同期済み'}
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleDownloadResumePdf()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            PDF出力
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleDownloadResumeExport(onExportWord)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Word
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleDownloadResumeExport(onExportExcel)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Excel
          </button>
          {mode === 'edit' && isDirty && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              今すぐ保存
            </button>
          )}
        </div>
      </div>

      {mode === 'edit' ? (
        <div className="rounded-lg border border-slate-200 bg-white">
          {/* Section 1: Basic Profile */}
          <section className="p-6 lg:p-8">
            <div className="mb-6 flex flex-col gap-1">
              <h2 className="text-lg font-semibold text-slate-900">基本情報</h2>
              <p className="text-sm text-slate-500">
                履歴書ヘッダーおよび連絡先・技術プロフィールとして利用されます。
              </p>
            </div>

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              {/* Photo upload column */}
              <div className="lg:col-span-3">
                <span className="block text-xs font-medium text-slate-600 mb-2">
                  証明写真（任意）
                </span>
                <div className="flex flex-col items-start gap-3">
                  {draftProfile.photoDataUrl ? (
                    <div className="relative h-40 w-32 overflow-hidden rounded-md border border-slate-200 bg-slate-50">
                      <img
                        src={draftProfile.photoDataUrl}
                        alt="証明写真プレビュー"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => updateField('photoDataUrl', '')}
                        aria-label="証明写真を削除"
                        className="absolute right-1.5 top-1.5 rounded bg-slate-900/75 p-1 text-white hover:bg-slate-900"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex h-40 w-32 flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 text-center text-xs text-slate-500">
                      <span>30 × 40 mm</span>
                      <span className="mt-1 text-[11px] text-slate-400">未設定</span>
                    </div>
                  )}

                  <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Upload className="h-3.5 w-3.5" />
                    画像を選択
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePhotoUpload}
                      className="sr-only"
                    />
                  </label>
                  {photoError && <p className="text-xs text-red-700">{photoError}</p>}
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    ローカルSQLite内に保存されます（PNG/JPG/WebP・1.5MB以下）。
                  </p>
                </div>
              </div>

              {/* Fields column */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-9">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">氏名</label>
                  <input
                    type="text"
                    value={draftProfile.fullName}
                    onChange={(e) => updateField('fullName', e.target.value)}
                    placeholder="例：佐藤 健太"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">ふりがな</label>
                  <input
                    type="text"
                    value={draftProfile.furigana}
                    onChange={(e) => updateField('furigana', e.target.value)}
                    placeholder="例：さとう けんた"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">生年月日</label>
                  <input
                    type="date"
                    value={draftProfile.birthDate}
                    onChange={(e) => updateField('birthDate', e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">性別（任意）</label>
                  <select
                    value={draftProfile.gender}
                    onChange={(e) => updateField('gender', e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  >
                    <option value="">記載しない</option>
                    <option value="男性">男性</option>
                    <option value="女性">女性</option>
                    <option value="回答しない">回答しない</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">メールアドレス</label>
                  <input
                    type="email"
                    value={draftProfile.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    placeholder="name@example.jp"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">電話番号</label>
                  <input
                    type="tel"
                    value={draftProfile.phone}
                    onChange={(e) => updateField('phone', e.target.value)}
                    placeholder="090-0000-0000"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">郵便番号</label>
                  <input
                    type="text"
                    value={draftProfile.postalCode}
                    onChange={(e) => updateField('postalCode', e.target.value)}
                    placeholder="150-0002"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">最寄り駅</label>
                  <input
                    type="text"
                    value={draftProfile.nearestStation}
                    onChange={(e) => updateField('nearestStation', e.target.value)}
                    placeholder="例：JR山手線 渋谷駅"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">現住所</label>
                  <input
                    type="text"
                    value={draftProfile.address}
                    onChange={(e) => updateField('address', e.target.value)}
                    placeholder="東京都渋谷区..."
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">GitHub URL</label>
                  <input
                    type="url"
                    value={draftProfile.githubUrl}
                    onChange={(e) => updateField('githubUrl', e.target.value)}
                    placeholder="https://github.com/username"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    ポートフォリオ / 技術ブログ URL
                  </label>
                  <input
                    type="url"
                    value={draftProfile.portfolioUrl}
                    onChange={(e) => updateField('portfolioUrl', e.target.value)}
                    placeholder="https://zenn.dev/username"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: Education & Career Timeline */}
          <section className="border-t border-slate-200 p-6 lg:p-8">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">学歴・職歴</h2>
                <p className="text-sm text-slate-500">
                  履歴書の年表欄に記載する学歴・入退社履歴を管理します。ドラッグまたは ↑↓ で自由に並び替えられます。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  全 {draftEntries.length} 件（学歴 {educationEntries.length} · 職歴 {careerEntries.length}）
                </span>
                {draftEntries.length > 1 && (
                  <button
                    type="button"
                    onClick={handleSortEntriesChronologically}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5 text-slate-500" />
                    年月順（古い順）に整列
                  </button>
                )}
              </div>
            </div>

            {draftEntries.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-300 bg-slate-50/60 px-6 py-8 text-center">
                <p className="text-sm text-slate-600">学歴・職歴がまだ登録されていません。</p>
                <p className="mt-1 text-xs text-slate-500">
                  下のフォームから最初の学歴または職歴を追加してください。
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="w-16 px-2.5 py-2.5">順序</th>
                      <th className="w-28 px-3 py-2.5">区分</th>
                      <th className="w-36 px-3 py-2.5">年月</th>
                      <th className="px-3 py-2.5">内容（学校名・企業名・異動など）</th>
                      <th className="w-28 px-3 py-2.5 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {draftEntries.map((entry, idx) => {
                      const isDragging = draggedId === entry.id;
                      const isDropTarget = dragOverId === entry.id && draggedId !== entry.id;
                      return (
                        <tr
                          key={entry.id}
                          draggable={dragArmedId === entry.id}
                          onDragStart={(e) => {
                            setDraggedId(entry.id);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', entry.id);
                          }}
                          onDragOver={(e) => {
                            if (!draggedId || draggedId === entry.id) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverId !== entry.id) setDragOverId(entry.id);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            handleDropEntry(entry.id);
                          }}
                          onDragEnd={() => {
                            setDraggedId(null);
                            setDragOverId(null);
                            setDragArmedId(null);
                          }}
                          className={`transition-colors ${
                            isDragging
                              ? 'opacity-45 bg-slate-50'
                              : isDropTarget
                                ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-300'
                                : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td
                            onMouseDown={() => setDragArmedId(entry.id)}
                            onMouseUp={() => setDragArmedId(null)}
                            className="px-2.5 py-2 whitespace-nowrap select-none cursor-grab active:cursor-grabbing"
                            title="ドラッグして並び替え"
                          >
                            <div className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-600">
                              <GripVertical className="h-3.5 w-3.5 shrink-0" />
                              <span className="font-mono text-xs tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={entry.entryType}
                              onChange={(e) =>
                                handleUpdateEntry(entry.id, {
                                  entryType: e.target.value as ResumeEntryType,
                                })
                              }
                              aria-label="区分"
                              className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                            >
                              <option value="education">学歴</option>
                              <option value="career">職歴</option>
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="month"
                              value={entry.yearMonth}
                              onChange={(e) =>
                                handleUpdateEntry(entry.id, { yearMonth: e.target.value })
                              }
                              aria-label="年月"
                              className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-800 focus:border-blue-600 focus:outline-none"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              value={entry.description}
                              onChange={(e) =>
                                handleUpdateEntry(entry.id, { description: e.target.value })
                              }
                              aria-label="内容"
                              className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-sm text-slate-900 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleMoveEntry(idx, -1)}
                                disabled={idx === 0}
                                aria-label="上へ移動"
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveEntry(idx, 1)}
                                disabled={idx === draftEntries.length - 1}
                                aria-label="下へ移動"
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteEntry(entry.id)}
                                aria-label="行を削除"
                                className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Quick Add Row */}
            <form
              onSubmit={handleAddEntry}
              className="mt-4 grid grid-cols-1 gap-3 rounded-md bg-slate-50 p-3 sm:grid-cols-12"
            >
              <div className="sm:col-span-2">
                <select
                  value={newEntryType}
                  onChange={(e) => setNewEntryType(e.target.value as ResumeEntryType)}
                  aria-label="追加する区分"
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                >
                  <option value="education">学歴</option>
                  <option value="career">職歴</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <input
                  type="month"
                  value={newYearMonth}
                  onChange={(e) => setNewYearMonth(e.target.value)}
                  aria-label="追加する年月"
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs tabular-nums text-slate-800 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-5">
                <input
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="例：株式会社〇〇 入社（開発本部）"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={!newDescription.trim()}
                  className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  行を追加
                </button>
              </div>
            </form>
          </section>

          {/* Section 3: Self PR & Career Vision */}
          <section className="border-t border-slate-200 p-6 lg:p-8">
            <h2 className="text-lg font-semibold text-slate-900 mb-5">自己PR・志望動機</h2>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">自己PR</label>
                  <span className="font-mono text-xs tabular-nums text-slate-400">
                    {draftProfile.selfPr.length} 文字
                  </span>
                </div>
                <textarea
                  rows={6}
                  value={draftProfile.selfPr}
                  onChange={(e) => updateField('selfPr', e.target.value)}
                  placeholder="自身の技術的な強みや開発スタンス、プロジェクトへの貢献姿勢を記載します。"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">
                    志望動機・今後のキャリア志向
                  </label>
                  <span className="font-mono text-xs tabular-nums text-slate-400">
                    {draftProfile.careerVision.length} 文字
                  </span>
                </div>
                <textarea
                  rows={6}
                  value={draftProfile.careerVision}
                  onChange={(e) => updateField('careerVision', e.target.value)}
                  placeholder="今後挑戦したい領域、目指すエンジニア像、大切にしたい開発環境などを記載します。"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            </div>
          </section>
        </div>
      ) : (
        /* Print Preview Mode */
        <article className="print-only-container mx-auto max-w-4xl rounded-lg border border-slate-200 bg-white p-8 lg:p-12">
          <div className="mb-6 flex items-end justify-between border-b-2 border-slate-900 pb-3">
            <h2 className="text-2xl font-bold tracking-wider text-slate-900">履 歴 書</h2>
            <div className="flex items-center gap-4">
              <span className="font-mono text-xs tabular-nums text-slate-500">
                作成日: {new Date().toLocaleDateString('ja-JP')}
              </span>
              <button
                type="button"
                onClick={() => window.print()}
                className="no-print inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                印刷する
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-12">
            <div className="sm:col-span-9 border border-slate-300">
              <div className="border-b border-slate-200 px-4 py-2">
                <div className="text-[11px] text-slate-500">ふりがな</div>
                <div className="text-xs text-slate-700">{draftProfile.furigana || '—'}</div>
              </div>
              <div className="border-b border-slate-200 px-4 py-3">
                <div className="text-[11px] text-slate-500">氏名</div>
                <div className="text-xl font-bold text-slate-900">
                  {draftProfile.fullName || '（氏名未入力）'}
                </div>
              </div>
              <div className="grid grid-cols-2 divide-x divide-slate-200 border-b border-slate-200 text-sm">
                <div className="px-4 py-2">
                  <span className="block text-[11px] text-slate-500">生年月日</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {draftProfile.birthDate || '—'}
                  </span>
                </div>
                <div className="px-4 py-2">
                  <span className="block text-[11px] text-slate-500">性別</span>
                  <span className="text-slate-800">{draftProfile.gender || '—'}</span>
                </div>
              </div>
              <div className="border-b border-slate-200 px-4 py-2 text-sm">
                <span className="block text-[11px] text-slate-500">現住所</span>
                <span className="text-slate-800">
                  {draftProfile.postalCode ? `〒${draftProfile.postalCode} ` : ''}
                  {draftProfile.address || '—'}
                </span>
                {draftProfile.nearestStation && (
                  <span className="mt-0.5 block text-xs text-slate-500">
                    最寄り駅: {draftProfile.nearestStation}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 text-sm">
                <div className="px-4 py-2">
                  <span className="block text-[11px] text-slate-500">メールアドレス</span>
                  <span className="break-all text-slate-800">{draftProfile.email || '—'}</span>
                </div>
                <div className="px-4 py-2">
                  <span className="block text-[11px] text-slate-500">電話番号</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {draftProfile.phone || '—'}
                  </span>
                </div>
              </div>
            </div>

            <div className="sm:col-span-3 flex flex-col items-center justify-start">
              {draftProfile.photoDataUrl ? (
                <img
                  src={draftProfile.photoDataUrl}
                  alt="証明写真"
                  referrerPolicy="no-referrer"
                  className="h-44 w-36 border border-slate-300 object-cover"
                />
              ) : (
                <div className="flex h-44 w-36 items-center justify-center border border-dashed border-slate-300 text-xs text-slate-400">
                  写真貼付欄
                </div>
              )}
            </div>
          </div>

          {(isSafeHttpUrl(draftProfile.githubUrl) || isSafeHttpUrl(draftProfile.portfolioUrl)) && (
            <div className="mt-4 flex flex-wrap items-center gap-6 border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-700">
              {isSafeHttpUrl(draftProfile.githubUrl) && (
                <a
                  href={draftProfile.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-blue-700 hover:underline"
                >
                  GitHub: {draftProfile.githubUrl}
                  <ExternalLink className="h-3 w-3 no-print" />
                </a>
              )}
              {isSafeHttpUrl(draftProfile.portfolioUrl) && (
                <a
                  href={draftProfile.portfolioUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-blue-700 hover:underline"
                >
                  Portfolio: {draftProfile.portfolioUrl}
                  <ExternalLink className="h-3 w-3 no-print" />
                </a>
              )}
            </div>
          )}

          {/* Education & Career Table */}
          <div className="mt-6">
            <table className="w-full border-collapse border border-slate-300 text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs text-slate-600">
                  <th className="w-32 border border-slate-300 px-3 py-2 text-left">年月</th>
                  <th className="border border-slate-300 px-3 py-2 text-left">学歴・職歴</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-300 px-3 py-1.5" />
                  <td className="border border-slate-300 px-3 py-1.5 text-center font-semibold text-slate-700">
                    学 歴
                  </td>
                </tr>
                {educationEntries.length === 0 ? (
                  <tr>
                    <td className="border border-slate-300 px-3 py-2 text-slate-400">—</td>
                    <td className="border border-slate-300 px-3 py-2 text-slate-400">記載なし</td>
                  </tr>
                ) : (
                  educationEntries.map((row) => (
                    <tr key={row.id}>
                      <td className="border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums text-slate-700">
                        {formatYm(row.yearMonth)}
                      </td>
                      <td className="border border-slate-300 px-3 py-2 text-slate-900">
                        {row.description}
                      </td>
                    </tr>
                  ))
                )}
                <tr>
                  <td className="border border-slate-300 px-3 py-1.5" />
                  <td className="border border-slate-300 px-3 py-1.5 text-center font-semibold text-slate-700">
                    職 歴
                  </td>
                </tr>
                {careerEntries.length === 0 ? (
                  <tr>
                    <td className="border border-slate-300 px-3 py-2 text-slate-400">—</td>
                    <td className="border border-slate-300 px-3 py-2 text-slate-400">記載なし</td>
                  </tr>
                ) : (
                  careerEntries.map((row) => (
                    <tr key={row.id}>
                      <td className="border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums text-slate-700">
                        {formatYm(row.yearMonth)}
                      </td>
                      <td className="border border-slate-300 px-3 py-2 text-slate-900">
                        {row.description}
                      </td>
                    </tr>
                  ))
                )}
                <tr>
                  <td className="border border-slate-300 px-3 py-1.5" />
                  <td className="border border-slate-300 px-3 py-1.5 text-right text-xs text-slate-600">
                    以上
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6">
            <div className="border border-slate-300 p-4">
              <div className="mb-2 text-xs font-semibold text-slate-600">自己PR</div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900">
                {draftProfile.selfPr || '—'}
              </p>
            </div>
            <div className="border border-slate-300 p-4">
              <div className="mb-2 text-xs font-semibold text-slate-600">
                志望動機・キャリア志向
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900">
                {draftProfile.careerVision || '—'}
              </p>
            </div>
          </div>
        </article>
      )}
    </div>
  );
}
