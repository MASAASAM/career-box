import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  GripVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  SKILL_CATEGORY_LABELS,
  SKILL_LEVEL_LABELS,
  type Skill,
  type SkillCategory,
  type SkillLevel,
} from '../types/career';
import { buildSkillsCsv, triggerBlobDownload } from '../utils/formatters';
import { reorderIdsByDrop, reorderIdsByStep } from '../utils/reorder';

interface SkillsScreenProps {
  skills: Skill[];
  saving: boolean;
  onSaveSkill: (skill: Partial<Skill>) => Promise<void>;
  onDeleteSkill: (id: string) => Promise<void>;
  onReorderSkills: (orderedIds: string[]) => Promise<void>;
  onExportPdf: (scope: 'certs_skills') => Promise<void>;
  onExportWord: (scope: 'certs_skills') => Promise<void>;
  onExportExcel: (scope: 'certs_skills') => Promise<void>;
  onRegisterPrimaryAction: (action: { label: string; onClick: () => void; disabled?: boolean } | null) => void;
}

const SKILL_CATEGORIES: Array<{ value: 'all' | SkillCategory; label: string }> = [
  { value: 'all', label: 'すべて' },
  { value: 'language', label: '言語' },
  { value: 'framework', label: 'フレームワーク' },
  { value: 'cloud_infra', label: 'インフラ・クラウド' },
  { value: 'database', label: 'DB・ミドルウェア' },
  { value: 'tooling', label: 'ツール・CI/CD' },
  { value: 'methodology', label: '設計・開発手法' },
];

function createEmptySkill(): Partial<Skill> {
  return {
    name: '',
    category: 'language',
    years: 1.0,
    level: 3,
    lastUsedYear: '現在',
    notes: '',
  };
}

export function SkillsScreen({
  skills,
  saving,
  onSaveSkill,
  onDeleteSkill,
  onReorderSkills,
  onExportPdf,
  onExportWord,
  onExportExcel,
  onRegisterPrimaryAction,
}: SkillsScreenProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | SkillCategory>('all');
  const [minLevel, setMinLevel] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<Skill>>(createEmptySkill());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const openCreateModal = () => {
    setDraft(createEmptySkill());
    setModalOpen(true);
  };

  const openEditModal = (skill: Skill) => {
    setDraft({ ...skill });
    setModalOpen(true);
  };

  useEffect(() => {
    onRegisterPrimaryAction({
      label: 'スキルを追加',
      onClick: openCreateModal,
    });
    return () => onRegisterPrimaryAction(null);
  }, []);

  const filteredSkills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return skills.filter((s) => {
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (s.level < minLevel) return false;
      if (!q) return true;
      return [s.name, s.notes, SKILL_CATEGORY_LABELS[s.category]]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [skills, categoryFilter, minLevel, searchQuery]);

  const metrics = useMemo(() => {
    const total = skills.length;
    const seniorCount = skills.filter((s) => s.level >= 4).length;
    const maxYears = skills.reduce((acc, s) => Math.max(acc, s.years), 0);
    const activeCount = skills.filter(
      (s) => s.lastUsedYear === '現在' || s.lastUsedYear === String(new Date().getFullYear()),
    ).length;
    return { total, seniorCount, maxYears, activeCount };
  }, [skills]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSkill(draft);
    setModalOpen(false);
  };

  const allSkillIds = useMemo(() => skills.map((s) => s.id), [skills]);
  const visibleSkillIds = useMemo(() => filteredSkills.map((s) => s.id), [filteredSkills]);
  const orderIndexMap = useMemo(
    () => new Map(skills.map((s, i) => [s.id, i + 1])),
    [skills],
  );

  const handleMoveSkill = (visibleIndex: number, delta: -1 | 1) => {
    if (saving) return;
    const nextIds = reorderIdsByStep(allSkillIds, visibleSkillIds, visibleIndex, delta);
    if (nextIds) {
      void onReorderSkills(nextIds);
    }
  };

  const handleDropSkill = (targetId: string) => {
    if (!saving && draggedId && draggedId !== targetId) {
      const nextIds = reorderIdsByDrop(allSkillIds, draggedId, targetId);
      if (nextIds) {
        void onReorderSkills(nextIds);
      }
    }
    setDraggedId(null);
    setDragOverId(null);
  };

  const handleSortByCategoryAndYears = () => {
    if (saving || skills.length <= 1) return;
    const catRank = new Map(SKILL_CATEGORIES.map((c, idx) => [c.value, idx]));
    const sorted = [...skills].sort((a, b) => {
      const rankDiff = (catRank.get(a.category) ?? 99) - (catRank.get(b.category) ?? 99);
      if (rankDiff !== 0) return rankDiff;
      if (b.years !== a.years) return b.years - a.years;
      if (b.level !== a.level) return b.level - a.level;
      return a.sortOrder - b.sortOrder;
    });
    void onReorderSkills(sorted.map((s) => s.id));
  };

  const handleExportCsv = () => {
    const csv = buildSkillsCsv(filteredSkills);
    const today = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `skills_${today}.csv`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Compact metric strip */}
      <div className="grid grid-cols-2 divide-x divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4">
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">登録スキル総数</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.total}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">リード・設計レベル（Lv.4+）</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-blue-700">
            {metrics.seniorCount}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">現行利用中</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.activeCount}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">最長実務年数</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.maxYears.toFixed(1)}
            <span className="ml-1 font-sans text-xs font-normal text-slate-500">年</span>
          </div>
        </div>
      </div>

      {/* Category tabs & filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {SKILL_CATEGORIES.map((cat) => (
            <button
              key={cat.value}
              type="button"
              onClick={() => setCategoryFilter(cat.value)}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                categoryFilter === cat.value
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="スキル名・メモで検索"
              className="w-52 rounded-md border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <select
            value={minLevel}
            onChange={(e) => setMinLevel(Number(e.target.value))}
            aria-label="最低熟練度フィルタ"
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value={1}>熟練度：すべて</option>
            <option value={3}>Lv.3 以上（自走可能）</option>
            <option value={4}>Lv.4 以上（リード可）</option>
            <option value={5}>Lv.5 のみ（推進・策定）</option>
          </select>
          {skills.length > 1 && (
            <button
              type="button"
              onClick={handleSortByCategoryAndYears}
              disabled={saving}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-slate-500" />
              カテゴリ・年数順
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredSkills.length === 0}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            CSV出力
          </button>
          <button
            type="button"
            onClick={() => void onExportPdf('certs_skills')}
            disabled={saving}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            PDF出力
          </button>
          <button
            type="button"
            onClick={() => void onExportWord('certs_skills')}
            disabled={saving}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Word
          </button>
          <button
            type="button"
            onClick={() => void onExportExcel('certs_skills')}
            disabled={saving}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Excel
          </button>
        </div>
      </div>

      {/* Skills Data Grid */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        {skills.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <h3 className="text-base font-semibold text-slate-900">保有スキルがまだ登録されていません</h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
              プログラミング言語・フレームワーク・インフラ・DBなどの実務年数と熟練度を5段階で棚卸しできます。
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-5 inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
            >
              <Plus className="h-4 w-4" />
              最初のスキルを登録
            </button>
          </div>
        ) : filteredSkills.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            条件に一致するスキルがありません。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="w-16 px-3 py-3">順序</th>
                  <th className="w-52 px-4 py-3">スキル名</th>
                  <th className="w-40 px-4 py-3">カテゴリ</th>
                  <th className="w-24 px-4 py-3 text-right">経験年数</th>
                  <th className="w-52 px-4 py-3">熟練度（5段階）</th>
                  <th className="w-24 px-4 py-3">最終利用</th>
                  <th className="px-4 py-3">実務での利用範囲</th>
                  <th className="w-36 px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredSkills.map((skill, idx) => {
                  const fullOrder = orderIndexMap.get(skill.id) ?? idx + 1;
                  const isDragging = draggedId === skill.id;
                  const isDropTarget = dragOverId === skill.id && draggedId !== skill.id;

                  return (
                    <tr
                      key={skill.id}
                      draggable={!saving}
                      onDragStart={(e) => {
                        setDraggedId(skill.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', skill.id);
                      }}
                      onDragOver={(e) => {
                        if (!draggedId || draggedId === skill.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverId !== skill.id) setDragOverId(skill.id);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropSkill(skill.id);
                      }}
                      onDragEnd={() => {
                        setDraggedId(null);
                        setDragOverId(null);
                      }}
                      className={`align-top transition-colors ${
                        isDragging
                          ? 'opacity-45 bg-slate-50'
                          : isDropTarget
                            ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-300'
                            : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td
                        className="px-3 py-3.5 whitespace-nowrap select-none cursor-grab active:cursor-grabbing"
                        title="ドラッグして並び替え"
                      >
                        <div className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-600">
                          <GripVertical className="h-3.5 w-3.5 shrink-0" />
                          <span className="font-mono text-xs tabular-nums">
                            {String(fullOrder).padStart(2, '0')}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-900">{skill.name}</td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        {SKILL_CATEGORY_LABELS[skill.category]}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                        {skill.years.toFixed(1)} 年
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1" aria-hidden="true">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <span
                                key={n}
                                className={`h-1.5 w-4 rounded-xs ${
                                  n <= skill.level ? 'bg-blue-700' : 'bg-slate-200'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="font-mono text-xs font-semibold tabular-nums text-slate-800">
                            Lv.{skill.level}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          {SKILL_LEVEL_LABELS[skill.level]}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {skill.lastUsedYear || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-xs leading-relaxed text-slate-600">
                        {skill.notes || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={saving || idx === 0}
                            onClick={() => handleMoveSkill(idx, -1)}
                            aria-label={`${skill.name}を上へ移動`}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={saving || idx === filteredSkills.length - 1}
                            onClick={() => handleMoveSkill(idx, 1)}
                            aria-label={`${skill.name}を下へ移動`}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(skill)}
                            aria-label={`${skill.name}を編集`}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {confirmDeleteId === skill.id ? (
                            <div className="inline-flex items-center gap-1 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  void (async () => {
                                    await onDeleteSkill(skill.id);
                                    setConfirmDeleteId(null);
                                  })();
                                }}
                                className="font-semibold text-red-700 hover:underline"
                              >
                                削除
                              </button>
                              <span className="text-slate-300">/</span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-slate-500 hover:underline"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(skill.id)}
                              aria-label={`${skill.name}を削除`}
                              className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add/Edit Skill Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="スキルの編集"
        >
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                {draft.id ? '保有スキルを編集' : '保有スキルを追加'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="閉じる"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    スキル名 <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={draft.name ?? ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="例：TypeScript / Go / PostgreSQL / AWS ECS"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">カテゴリ</label>
                  <select
                    value={draft.category ?? 'language'}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, category: e.target.value as SkillCategory }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {Object.entries(SKILL_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    経験年数（年）
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="50"
                    value={draft.years ?? 0}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, years: Number(e.target.value) }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    熟練度（1〜5）
                  </label>
                  <select
                    value={draft.level ?? 3}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        level: Number(e.target.value) as SkillLevel,
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {([1, 2, 3, 4, 5] as SkillLevel[]).map((lv) => (
                      <option key={lv} value={lv}>
                        Lv.{lv} — {SKILL_LEVEL_LABELS[lv]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    最終利用年
                  </label>
                  <input
                    type="text"
                    value={draft.lastUsedYear ?? ''}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, lastUsedYear: e.target.value }))
                    }
                    placeholder="例：現在 / 2025"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  実務での利用範囲・実績メモ
                </label>
                <textarea
                  rows={3}
                  value={draft.notes ?? ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="どのような規模・役割で利用したか、得意とする領域などを記載します。"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="whitespace-nowrap rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {saving ? '保存中...' : 'SQLiteに保存'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
