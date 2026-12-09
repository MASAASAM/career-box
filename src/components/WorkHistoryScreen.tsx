import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  GripVertical,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALL_PROJECT_PHASES,
  type ProjectPhase,
  type WorkProject,
  type WorkSummary,
} from '../types/career';
import { formatPeriod } from '../utils/formatters';
import { reorderIdsByDrop, reorderIdsByStep } from '../utils/reorder';

interface WorkHistoryScreenProps {
  summary: WorkSummary;
  projects: WorkProject[];
  saving: boolean;
  onSaveSummary: (summary: WorkSummary) => Promise<void>;
  onSaveProject: (project: Partial<WorkProject>) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onReorderProjects: (orderedIds: string[]) => Promise<void>;
  onExportPdf: (scope: 'work') => Promise<void>;
  onExportWord: (scope: 'work') => Promise<void>;
  onExportExcel: (scope: 'work') => Promise<void>;
  onRegisterPrimaryAction: (action: { label: string; onClick: () => void; disabled?: boolean } | null) => void;
}

function createEmptyProjectDraft(): Partial<WorkProject> {
  return {
    companyName: '',
    projectName: '',
    startYm: '',
    endYm: '',
    isOngoing: false,
    role: '',
    teamSize: '',
    phases: ['詳細設計', '実装・開発'],
    techStack: [],
    overview: '',
    achievements: '',
  };
}

export function WorkHistoryScreen({
  summary,
  projects,
  saving,
  onSaveSummary,
  onSaveProject,
  onDeleteProject,
  onReorderProjects,
  onExportPdf,
  onExportWord,
  onExportExcel,
  onRegisterPrimaryAction,
}: WorkHistoryScreenProps) {
  const [subTab, setSubTab] = useState<'projects' | 'summary'>('projects');
  const [searchQuery, setSearchQuery] = useState('');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');

  // Summary editor state
  const [draftSummary, setDraftSummary] = useState<WorkSummary>(summary);
  const [summaryDirty, setSummaryDirty] = useState(false);

  // Project drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Partial<WorkProject>>(createEmptyProjectDraft());
  const [techInput, setTechInput] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  useEffect(() => {
    setDraftSummary(summary);
    setSummaryDirty(false);
  }, [summary]);

  const openCreateDrawer = () => {
    setEditingProject(createEmptyProjectDraft());
    setTechInput('');
    setDrawerOpen(true);
  };

  const openEditDrawer = (proj: WorkProject) => {
    setEditingProject({ ...proj });
    setTechInput(proj.techStack.join(', '));
    setDrawerOpen(true);
  };

  useEffect(() => {
    if (subTab === 'projects') {
      onRegisterPrimaryAction({
        label: '案件を追加',
        onClick: openCreateDrawer,
      });
    } else {
      onRegisterPrimaryAction({
        label: saving ? '保存中...' : '職務要約を保存',
        onClick: () => {
          void (async () => {
            await onSaveSummary(draftSummary);
            setSummaryDirty(false);
          })();
        },
        disabled: saving || !summaryDirty,
      });
    }
    return () => onRegisterPrimaryAction(null);
  }, [subTab, saving, summaryDirty, draftSummary]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((proj) => {
      if (phaseFilter !== 'all' && !proj.phases.includes(phaseFilter as ProjectPhase)) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        proj.companyName,
        proj.projectName,
        proj.role,
        proj.overview,
        proj.achievements,
        proj.techStack.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [projects, searchQuery, phaseFilter]);

  const togglePhase = (phase: ProjectPhase) => {
    const current = editingProject.phases ?? [];
    const next = current.includes(phase)
      ? current.filter((p) => p !== phase)
      : [...current, phase];
    setEditingProject((prev) => ({ ...prev, phases: next }));
  };

  const handleSubmitProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const techStack = techInput
      .split(/[,、\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    await onSaveProject({
      ...editingProject,
      techStack,
    });
    setDrawerOpen(false);
  };

  const allProjectIds = useMemo(() => projects.map((p) => p.id), [projects]);
  const visibleProjectIds = useMemo(() => filteredProjects.map((p) => p.id), [filteredProjects]);
  const orderIndexMap = useMemo(
    () => new Map(projects.map((p, i) => [p.id, i + 1])),
    [projects],
  );

  const handleMoveProject = (visibleIndex: number, delta: -1 | 1) => {
    if (saving) return;
    const nextIds = reorderIdsByStep(allProjectIds, visibleProjectIds, visibleIndex, delta);
    if (nextIds) {
      void onReorderProjects(nextIds);
    }
  };

  const handleDropProject = (targetId: string) => {
    if (!saving && draggedId && draggedId !== targetId) {
      const nextIds = reorderIdsByDrop(allProjectIds, draggedId, targetId);
      if (nextIds) {
        void onReorderProjects(nextIds);
      }
    }
    setDraggedId(null);
    setDragOverId(null);
  };

  const handleSortProjectsByDate = (direction: 'desc' | 'asc') => {
    if (saving || projects.length <= 1) return;
    const sorted = [...projects].sort((a, b) => {
      const keyA = a.startYm || (direction === 'desc' ? '0000-00' : '9999-99');
      const keyB = b.startYm || (direction === 'desc' ? '0000-00' : '9999-99');
      if (keyA !== keyB) {
        return direction === 'desc' ? keyB.localeCompare(keyA) : keyA.localeCompare(keyB);
      }
      if (a.isOngoing !== b.isOngoing) {
        return direction === 'desc' ? (a.isOngoing ? -1 : 1) : (a.isOngoing ? 1 : -1);
      }
      return a.sortOrder - b.sortOrder;
    });
    void onReorderProjects(sorted.map((p) => p.id));
  };

  const handleConfirmDelete = async (id: string) => {
    await onDeleteProject(id);
    setConfirmDeleteId(null);
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('projects')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
              subTab === 'projects'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            参画プロジェクト（{projects.length}）
          </button>
          <button
            type="button"
            onClick={() => setSubTab('summary')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
              subTab === 'summary'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            職務要約・活かせる強み
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {subTab === 'projects' && (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="案件名・企業・技術で検索"
                  className="w-60 rounded-md border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
              <select
                value={phaseFilter}
                onChange={(e) => setPhaseFilter(e.target.value)}
                aria-label="担当工程で絞り込み"
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">すべての工程</option>
                {ALL_PROJECT_PHASES.map((phase) => (
                  <option key={phase} value={phase}>
                    {phase}
                  </option>
                ))}
              </select>
            </>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void (async () => {
                if (summaryDirty) {
                  await onSaveSummary(draftSummary);
                  setSummaryDirty(false);
                }
                await onExportPdf('work');
              })();
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            PDF出力
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void (async () => {
                if (summaryDirty) {
                  await onSaveSummary(draftSummary);
                  setSummaryDirty(false);
                }
                await onExportWord('work');
              })();
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Word
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void (async () => {
                if (summaryDirty) {
                  await onSaveSummary(draftSummary);
                  setSummaryDirty(false);
                }
                await onExportExcel('work');
              })();
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Excel
          </button>
        </div>
      </div>

      {subTab === 'projects' ? (
        <div className="rounded-lg border border-slate-200 bg-white">
          {projects.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <h3 className="text-base font-semibold text-slate-900">
                参画プロジェクトがまだ登録されていません
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
                担当したシステム開発案件やプロダクト開発の期間・役割・担当工程・使用技術・定量成果を記録しておくと、職務経歴書の作成がスムーズになります。
              </p>
              <button
                type="button"
                onClick={openCreateDrawer}
                className="mt-5 inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                <Plus className="h-4 w-4" />
                最初のプロジェクトを登録
              </button>
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-500">
              検索条件に一致するプロジェクトがありません。条件を変更してください。
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-6 py-2.5 text-xs text-slate-500">
                <span>ドラッグまたは ↑↓ ボタンで並び順を変更できます（PDF・エクスポート順にも反映）</span>
                {projects.length > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSortProjectsByDate('desc')}
                      className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ArrowUpDown className="h-3 w-3 text-slate-500" />
                      新しい順に整列
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSortProjectsByDate('asc')}
                      className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ArrowUpDown className="h-3 w-3 text-slate-500" />
                      古い順に整列
                    </button>
                  </div>
                )}
              </div>
              <div className="divide-y divide-slate-200">
                {filteredProjects.map((proj, index) => {
                  const fullOrder = orderIndexMap.get(proj.id) ?? index + 1;
                  const isDragging = draggedId === proj.id;
                  const isDropTarget = dragOverId === proj.id && draggedId !== proj.id;

                  return (
                    <article
                      key={proj.id}
                      draggable={!saving}
                      onDragStart={(e) => {
                        setDraggedId(proj.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', proj.id);
                      }}
                      onDragOver={(e) => {
                        if (!draggedId || draggedId === proj.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverId !== proj.id) setDragOverId(proj.id);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropProject(proj.id);
                      }}
                      onDragEnd={() => {
                        setDraggedId(null);
                        setDragOverId(null);
                      }}
                      className={`p-6 lg:p-7 transition-colors ${
                        isDragging
                          ? 'opacity-45 bg-slate-50'
                          : isDropTarget
                            ? 'bg-blue-50/50 ring-1 ring-inset ring-blue-300'
                            : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span
                              className="inline-flex items-center gap-1 text-slate-400 cursor-grab active:cursor-grabbing select-none hover:text-slate-600"
                              title="ドラッグして並び替え"
                            >
                              <GripVertical className="h-4 w-4 shrink-0" />
                              <span className="font-mono tabular-nums text-slate-600">
                                {String(fullOrder).padStart(2, '0')}.
                              </span>
                            </span>
                            <span className="font-medium text-slate-700">
                              {proj.companyName || '所属企業未設定'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatPeriod(proj.startYm, proj.endYm, proj.isOngoing)}
                            </span>
                            {proj.teamSize && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{proj.teamSize}</span>
                              </>
                            )}
                          </div>

                          <h3 className="mt-1.5 text-lg font-semibold text-slate-900">
                            {proj.projectName || '（プロジェクト名未設定）'}
                          </h3>

                          {proj.role && (
                            <p className="mt-1 text-sm font-medium text-slate-700">
                              役割: {proj.role}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="inline-flex items-center rounded-md border border-slate-200 bg-white">
                            <button
                              type="button"
                              disabled={saving || index === 0}
                              onClick={() => handleMoveProject(index, -1)}
                              aria-label={`${proj.projectName}を上へ移動`}
                              className="p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-30"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={saving || index === filteredProjects.length - 1}
                              onClick={() => handleMoveProject(index, 1)}
                              aria-label={`${proj.projectName}を下へ移動`}
                              className="border-l border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-30"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => openEditDrawer(proj)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            編集
                          </button>

                          {confirmDeleteId === proj.id ? (
                            <div className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1">
                              <button
                                type="button"
                                onClick={() => void handleConfirmDelete(proj.id)}
                                className="whitespace-nowrap text-xs font-semibold text-red-700 hover:underline"
                              >
                                削除確定
                              </button>
                              <span className="text-red-300">/</span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="whitespace-nowrap text-xs text-slate-600 hover:underline"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(proj.id)}
                              aria-label={`${proj.projectName}を削除`}
                              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Unboxed structured metadata rows */}
                      <dl className="mt-4 grid grid-cols-1 gap-2 border-t border-slate-100 pt-4 text-xs sm:grid-cols-12">
                        <dt className="font-medium text-slate-500 sm:col-span-2">担当工程</dt>
                        <dd className="text-slate-700 sm:col-span-10">
                          {proj.phases.length > 0 ? proj.phases.join(' / ') : '未設定'}
                        </dd>
                        <dt className="font-medium text-slate-500 sm:col-span-2">使用技術・環境</dt>
                        <dd className="font-mono text-slate-700 sm:col-span-10">
                          {proj.techStack.length > 0 ? proj.techStack.join(' · ') : '未設定'}
                        </dd>
                      </dl>

                      {/* Narrative details */}
                      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
                        <div>
                          <h4 className="text-xs font-semibold text-slate-500 mb-1.5">
                            プロジェクト概要・担当業務
                          </h4>
                          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                            {proj.overview || '—'}
                          </p>
                        </div>
                        <div>
                          <h4 className="text-xs font-semibold text-slate-500 mb-1.5">
                            工夫した点・定量的な成果
                          </h4>
                          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                            {proj.achievements || '—'}
                          </p>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : (
        /* Summary Sub-Tab */
        <div className="rounded-lg border border-slate-200 bg-white p-6 lg:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">職務要約・活かせる経験</h2>
              <p className="text-sm text-slate-500">
                職務経歴書の冒頭に記載するキャリア全体のハイライトを整理します。
              </p>
            </div>
            {summaryDirty && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  void (async () => {
                    await onSaveSummary(draftSummary);
                    setSummaryDirty(false);
                  })();
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                変更を保存
              </button>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700">職務要約</label>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {draftSummary.summaryText.length} 文字
              </span>
            </div>
            <textarea
              rows={5}
              value={draftSummary.summaryText}
              onChange={(e) => {
                setDraftSummary((prev) => ({ ...prev, summaryText: e.target.value }));
                setSummaryDirty(true);
              }}
              placeholder="これまでの実務経験年数、専門領域、得意とするシステム種別などを300〜400文字程度で要約します。"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700">
                活かせる経験・知識・技術
              </label>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {draftSummary.coreStrengths.length} 文字
              </span>
            </div>
            <textarea
              rows={6}
              value={draftSummary.coreStrengths}
              onChange={(e) => {
                setDraftSummary((prev) => ({ ...prev, coreStrengths: e.target.value }));
                setSummaryDirty(true);
              }}
              placeholder="箇条書きでアーキテクチャ設計・性能改善・チーム開発・クラウド構築などの強みを記載します。"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              希望ポジション・働き方メモ（棚卸し用）
            </label>
            <input
              type="text"
              value={draftSummary.preferredRoles}
              onChange={(e) => {
                setDraftSummary((prev) => ({ ...prev, preferredRoles: e.target.value }));
                setSummaryDirty(true);
              }}
              placeholder="例：テックリード / バックエンドエンジニア / リモートワーク併用"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            />
          </div>
        </div>
      )}

      {/* Slide-over Project Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/35"
          role="dialog"
          aria-modal="true"
          aria-label="プロジェクト編集"
        >
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                {editingProject.id ? 'プロジェクトを編集' : '新規プロジェクトを追加'}
              </h3>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="閉じる"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitProject} className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    プロジェクト・システム名 <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={editingProject.projectName ?? ''}
                    onChange={(e) =>
                      setEditingProject((prev) => ({ ...prev, projectName: e.target.value }))
                    }
                    placeholder="例：法人向け請求・決済SaaSプラットフォーム刷新"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    所属企業名 / クライアント区分
                  </label>
                  <input
                    type="text"
                    value={editingProject.companyName ?? ''}
                    onChange={(e) =>
                      setEditingProject((prev) => ({ ...prev, companyName: e.target.value }))
                    }
                    placeholder="例：株式会社〇〇"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    チーム規模
                  </label>
                  <input
                    type="text"
                    value={editingProject.teamSize ?? ''}
                    onChange={(e) =>
                      setEditingProject((prev) => ({ ...prev, teamSize: e.target.value }))
                    }
                    placeholder="例：8名（BE 4名 / FE 3名 / PM 1名）"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">開始年月</label>
                  <input
                    type="month"
                    value={editingProject.startYm ?? ''}
                    onChange={(e) =>
                      setEditingProject((prev) => ({ ...prev, startYm: e.target.value }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">終了年月</label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={Boolean(editingProject.isOngoing)}
                        onChange={(e) =>
                          setEditingProject((prev) => ({
                            ...prev,
                            isOngoing: e.target.checked,
                            endYm: e.target.checked ? '' : prev.endYm,
                          }))
                        }
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      現在進行中
                    </label>
                  </div>
                  <input
                    type="month"
                    disabled={Boolean(editingProject.isOngoing)}
                    value={editingProject.endYm ?? ''}
                    onChange={(e) =>
                      setEditingProject((prev) => ({ ...prev, endYm: e.target.value }))
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    役割・ポジション
                  </label>
                  <input
                    type="text"
                    value={editingProject.role ?? ''}
                    onChange={(e) =>
                      setEditingProject((prev) => ({ ...prev, role: e.target.value }))
                    }
                    placeholder="例：テックリード / バックエンドエンジニア"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Phase checkboxes */}
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-2">担当工程</span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {ALL_PROJECT_PHASES.map((phase) => {
                    const checked = (editingProject.phases ?? []).includes(phase);
                    return (
                      <label
                        key={phase}
                        className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors ${
                          checked
                            ? 'border-blue-600 bg-blue-50/70 text-blue-900 font-medium'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePhase(phase)}
                          className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                        <span className="truncate">{phase}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  使用技術・言語・インフラ（カンマ区切り）
                </label>
                <input
                  type="text"
                  value={techInput}
                  onChange={(e) => setTechInput(e.target.value)}
                  placeholder="例：Go, TypeScript, React, PostgreSQL, AWS ECS, Terraform"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  プロジェクト概要・担当業務
                </label>
                <textarea
                  rows={4}
                  value={editingProject.overview ?? ''}
                  onChange={(e) =>
                    setEditingProject((prev) => ({ ...prev, overview: e.target.value }))
                  }
                  placeholder="システムの目的、規模、自身の担当範囲を具体的に記載します。"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  工夫した点・定量的な成果
                </label>
                <textarea
                  rows={4}
                  value={editingProject.achievements ?? ''}
                  onChange={(e) =>
                    setEditingProject((prev) => ({ ...prev, achievements: e.target.value }))
                  }
                  placeholder="課題に対して行った技術的アプローチと、改善率・工数削減などの定量成果を記載します。"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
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
