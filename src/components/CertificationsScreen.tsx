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
  CERTIFICATION_CATEGORY_LABELS,
  type Certification,
  type CertificationCategory,
} from '../types/career';
import {
  buildCertificationsCsv,
  formatYm,
  getCertStatusLabel,
  getCertificationStatus,
  triggerBlobDownload,
} from '../utils/formatters';
import { reorderIdsByDrop, reorderIdsByStep } from '../utils/reorder';

interface CertificationsScreenProps {
  certifications: Certification[];
  saving: boolean;
  onSaveCertification: (cert: Partial<Certification>) => Promise<void>;
  onDeleteCertification: (id: string) => Promise<void>;
  onReorderCertifications: (orderedIds: string[]) => Promise<void>;
  onExportPdf: (scope: 'certs_skills') => Promise<void>;
  onExportWord: (scope: 'certs_skills') => Promise<void>;
  onExportExcel: (scope: 'certs_skills') => Promise<void>;
  onRegisterPrimaryAction: (action: { label: string; onClick: () => void; disabled?: boolean } | null) => void;
}

const CATEGORIES: Array<{ value: 'all' | CertificationCategory; label: string }> = [
  { value: 'all', label: 'すべて' },
  { value: 'ipa', label: 'IPA・国家資格' },
  { value: 'cloud', label: 'クラウド' },
  { value: 'vendor', label: 'ベンダー・OSS' },
  { value: 'language', label: '語学' },
  { value: 'other', label: 'その他' },
];

function createEmptyCert(): Partial<Certification> {
  return {
    name: '',
    category: 'ipa',
    issuer: '',
    acquiredYm: '',
    expiresYm: '',
    credentialId: '',
    notes: '',
  };
}

export function CertificationsScreen({
  certifications,
  saving,
  onSaveCertification,
  onDeleteCertification,
  onReorderCertifications,
  onExportPdf,
  onExportWord,
  onExportExcel,
  onRegisterPrimaryAction,
}: CertificationsScreenProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | CertificationCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<Certification>>(createEmptyCert());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const openCreateModal = () => {
    setDraft(createEmptyCert());
    setModalOpen(true);
  };

  const openEditModal = (cert: Certification) => {
    setDraft({ ...cert });
    setModalOpen(true);
  };

  useEffect(() => {
    onRegisterPrimaryAction({
      label: '資格を追加',
      onClick: openCreateModal,
    });
    return () => onRegisterPrimaryAction(null);
  }, []);

  const filteredCerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return certifications.filter((cert) => {
      if (categoryFilter !== 'all' && cert.category !== categoryFilter) return false;
      if (!q) return true;
      return [cert.name, cert.issuer, cert.credentialId, cert.notes]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [certifications, categoryFilter, searchQuery]);

  const statusCounts = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expired = 0;
    for (const c of certifications) {
      const s = getCertificationStatus(c.expiresYm);
      if (s === 'expired') expired++;
      else if (s === 'expiring-soon') expiringSoon++;
      else active++;
    }
    return { active, expiringSoon, expired };
  }, [certifications]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveCertification(draft);
    setModalOpen(false);
  };

  const allCertIds = useMemo(() => certifications.map((c) => c.id), [certifications]);
  const visibleCertIds = useMemo(() => filteredCerts.map((c) => c.id), [filteredCerts]);
  const orderIndexMap = useMemo(
    () => new Map(certifications.map((c, i) => [c.id, i + 1])),
    [certifications],
  );

  const handleMoveCert = (visibleIndex: number, delta: -1 | 1) => {
    if (saving) return;
    const nextIds = reorderIdsByStep(allCertIds, visibleCertIds, visibleIndex, delta);
    if (nextIds) {
      void onReorderCertifications(nextIds);
    }
  };

  const handleDropCert = (targetId: string) => {
    if (!saving && draggedId && draggedId !== targetId) {
      const nextIds = reorderIdsByDrop(allCertIds, draggedId, targetId);
      if (nextIds) {
        void onReorderCertifications(nextIds);
      }
    }
    setDraggedId(null);
    setDragOverId(null);
  };

  const handleSortByAcquiredYm = () => {
    if (saving || certifications.length <= 1) return;
    const sorted = [...certifications].sort((a, b) => {
      const ymA = a.acquiredYm || '0000-00';
      const ymB = b.acquiredYm || '0000-00';
      if (ymA !== ymB) return ymB.localeCompare(ymA);
      return a.sortOrder - b.sortOrder;
    });
    void onReorderCertifications(sorted.map((c) => c.id));
  };

  const handleExportCsv = () => {
    const csv = buildCertificationsCsv(filteredCerts);
    const today = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `certifications_${today}.csv`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Compact metric strip */}
      <div className="grid grid-cols-2 divide-x divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4">
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">登録資格数</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {certifications.length}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">有効・無期限</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
            {statusCounts.active}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">更新時期（6ヶ月以内）</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700">
            {statusCounts.expiringSoon}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">有効期限切れ</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-red-700">
            {statusCounts.expired}
          </div>
        </div>
      </div>

      {/* Filter & search bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {CATEGORIES.map((cat) => (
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
              placeholder="資格名・発行機関で検索"
              className="w-56 rounded-md border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          {certifications.length > 1 && (
            <button
              type="button"
              onClick={handleSortByAcquiredYm}
              disabled={saving}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-slate-500" />
              取得年月順
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredCerts.length === 0}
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

      {/* Table */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        {certifications.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <h3 className="text-base font-semibold text-slate-900">保有資格がまだ登録されていません</h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
              IPA情報処理技術者試験やクラウド認定資格（AWS / GCP / Azure）、語学スコアなどの取得履歴と有効期限を一元管理できます。
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-5 inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
            >
              <Plus className="h-4 w-4" />
              最初の資格を登録
            </button>
          </div>
        ) : filteredCerts.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            条件に一致する資格がありません。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="w-16 px-3 py-3">順序</th>
                  <th className="px-4 py-3">資格名・発行機関</th>
                  <th className="w-32 px-4 py-3">カテゴリ</th>
                  <th className="w-28 px-4 py-3">取得年月</th>
                  <th className="w-36 px-4 py-3">有効期限・状態</th>
                  <th className="w-36 px-4 py-3">認定番号</th>
                  <th className="w-36 px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredCerts.map((cert, idx) => {
                  const status = getCertificationStatus(cert.expiresYm);
                  const statusColor =
                    status === 'expired'
                      ? 'text-red-700 font-medium'
                      : status === 'expiring-soon'
                        ? 'text-amber-700 font-medium'
                        : 'text-emerald-700';
                  const fullOrder = orderIndexMap.get(cert.id) ?? idx + 1;
                  const isDragging = draggedId === cert.id;
                  const isDropTarget = dragOverId === cert.id && draggedId !== cert.id;

                  return (
                    <tr
                      key={cert.id}
                      draggable={!saving}
                      onDragStart={(e) => {
                        setDraggedId(cert.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', cert.id);
                      }}
                      onDragOver={(e) => {
                        if (!draggedId || draggedId === cert.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverId !== cert.id) setDragOverId(cert.id);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropCert(cert.id);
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
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-900">{cert.name}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {cert.issuer || '発行機関未設定'}
                        </div>
                        {cert.notes && (
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                            {cert.notes}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        {CERTIFICATION_CATEGORY_LABELS[cert.category]}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {formatYm(cert.acquiredYm)}
                      </td>
                      <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-800">
                          {cert.expiresYm ? formatYm(cert.expiresYm) : '—'}
                        </div>
                        <div className={`mt-0.5 ${statusColor}`}>
                          {getCertStatusLabel(status)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                        {cert.credentialId || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={saving || idx === 0}
                            onClick={() => handleMoveCert(idx, -1)}
                            aria-label={`${cert.name}を上へ移動`}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={saving || idx === filteredCerts.length - 1}
                            onClick={() => handleMoveCert(idx, 1)}
                            aria-label={`${cert.name}を下へ移動`}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(cert)}
                            aria-label={`${cert.name}を編集`}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {confirmDeleteId === cert.id ? (
                            <div className="inline-flex items-center gap-1 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  void (async () => {
                                    await onDeleteCertification(cert.id);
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
                              onClick={() => setConfirmDeleteId(cert.id)}
                              aria-label={`${cert.name}を削除`}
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

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="資格の編集"
        >
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                {draft.id ? '保有資格を編集' : '保有資格を追加'}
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
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  資格名 <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={draft.name ?? ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="例：AWS Certified Solutions Architect - Professional"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">カテゴリ</label>
                  <select
                    value={draft.category ?? 'ipa'}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        category: e.target.value as CertificationCategory,
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {Object.entries(CERTIFICATION_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">発行機関</label>
                  <input
                    type="text"
                    value={draft.issuer ?? ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, issuer: e.target.value }))}
                    placeholder="例：IPA（情報処理推進機構）"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">取得年月</label>
                  <input
                    type="month"
                    value={draft.acquiredYm ?? ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, acquiredYm: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    有効期限（無期限の場合は空欄）
                  </label>
                  <input
                    type="month"
                    value={draft.expiresYm ?? ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, expiresYm: e.target.value }))}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  認定番号・スコア（任意）
                </label>
                <input
                  type="text"
                  value={draft.credentialId ?? ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, credentialId: e.target.value }))}
                  placeholder="例：AWS-SAP-123456 / Score 850"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  実務活用・メモ
                </label>
                <textarea
                  rows={3}
                  value={draft.notes ?? ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="学習内容や実務でどのように活かしているかを記載します。"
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
