import type {
  BackupListResponse,
  Certification,
  InventoryResponse,
  ResumeEntry,
  ResumeProfile,
  Skill,
  SqliteBackupEntry,
  SqliteMeta,
  WorkProject,
  WorkSummary,
} from '../types/career';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  if (!res.ok) {
    let message = `通信エラーが発生しました（HTTP ${res.status}）`;
    try {
      const body = await res.json();
      if (body && typeof body.error === 'string') {
        message = body.error;
      }
    } catch {
      // fallback to generic status message
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const careerApi = {
  fetchInventory(): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>('/api/inventory');
  },

  saveResumeProfile(profile: Partial<ResumeProfile>): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>('/api/resume/profile', {
      method: 'PUT',
      body: JSON.stringify(profile),
    });
  },

  saveResumeEntries(entries: ResumeEntry[]): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>('/api/resume/entries', {
      method: 'PUT',
      body: JSON.stringify({ entries }),
    });
  },

  saveWorkSummary(summary: Partial<WorkSummary>): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>('/api/work/summary', {
      method: 'PUT',
      body: JSON.stringify(summary),
    });
  },

  saveWorkProject(project: Partial<WorkProject>): Promise<InventoryResponse> {
    if (project.id) {
      return requestJson<InventoryResponse>(`/api/work/projects/${encodeURIComponent(project.id)}`, {
        method: 'PUT',
        body: JSON.stringify(project),
      });
    }
    return requestJson<InventoryResponse>('/api/work/projects', {
      method: 'POST',
      body: JSON.stringify(project),
    });
  },

  deleteWorkProject(id: string): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>(`/api/work/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  reorderWorkProjects(orderedIds: string[]): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>('/api/reorder/work-projects', {
      method: 'PUT',
      body: JSON.stringify({ orderedIds }),
    });
  },

  saveCertification(cert: Partial<Certification>): Promise<InventoryResponse> {
    if (cert.id) {
      return requestJson<InventoryResponse>(`/api/certifications/${encodeURIComponent(cert.id)}`, {
        method: 'PUT',
        body: JSON.stringify(cert),
      });
    }
    return requestJson<InventoryResponse>('/api/certifications', {
      method: 'POST',
      body: JSON.stringify(cert),
    });
  },

  deleteCertification(id: string): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>(`/api/certifications/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  reorderCertifications(orderedIds: string[]): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>('/api/reorder/certifications', {
      method: 'PUT',
      body: JSON.stringify({ orderedIds }),
    });
  },

  saveSkill(skill: Partial<Skill>): Promise<InventoryResponse> {
    if (skill.id) {
      return requestJson<InventoryResponse>(`/api/skills/${encodeURIComponent(skill.id)}`, {
        method: 'PUT',
        body: JSON.stringify(skill),
      });
    }
    return requestJson<InventoryResponse>('/api/skills', {
      method: 'POST',
      body: JSON.stringify(skill),
    });
  },

  deleteSkill(id: string): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>(`/api/skills/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  reorderSkills(orderedIds: string[]): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>('/api/reorder/skills', {
      method: 'PUT',
      body: JSON.stringify({ orderedIds }),
    });
  },

  importJson(data: unknown, mode: 'replace' | 'merge'): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>('/api/import/json', {
      method: 'POST',
      body: JSON.stringify({ data, mode }),
    });
  },

  async importSqlite(file: File): Promise<InventoryResponse> {
    const buffer = await file.arrayBuffer();
    const res = await fetch('/api/import/sqlite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: buffer,
    });
    if (!res.ok) {
      let message = `SQLiteインポートに失敗しました（HTTP ${res.status}）`;
      try {
        const body = await res.json();
        if (body && typeof body.error === 'string') {
          message = body.error;
        }
      } catch {
        // ignore parse failure
      }
      throw new Error(message);
    }
    return (await res.json()) as InventoryResponse;
  },

  reset(mode: 'empty' | 'sample'): Promise<InventoryResponse> {
    return requestJson<InventoryResponse>('/api/reset', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
  },

  fetchBackups(): Promise<BackupListResponse> {
    return requestJson<BackupListResponse>('/api/backups');
  },

  createBackup(note: string): Promise<{
    backup: SqliteBackupEntry;
    backupDir: string;
    backups: SqliteBackupEntry[];
    meta: SqliteMeta;
  }> {
    return requestJson('/api/backups', {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },

  restoreBackup(id: string): Promise<
    InventoryResponse & {
      restored: SqliteBackupEntry;
      safetyBackup: SqliteBackupEntry;
      backupDir: string;
      backups: SqliteBackupEntry[];
    }
  > {
    return requestJson(`/api/backups/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    });
  },

  deleteBackup(id: string): Promise<{
    backupDir: string;
    backups: SqliteBackupEntry[];
    meta: SqliteMeta;
  }> {
    return requestJson(`/api/backups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async downloadPdf(scope: 'all' | 'resume' | 'work' | 'certs_skills' = 'all'): Promise<string> {
    return downloadExportFile(
      `/api/export/pdf?scope=${encodeURIComponent(scope)}`,
      'career_inventory',
      'pdf',
      'PDF出力',
    );
  },

  async downloadWord(scope: 'all' | 'resume' | 'work' | 'certs_skills' = 'all'): Promise<string> {
    return downloadExportFile(
      `/api/export/docx?scope=${encodeURIComponent(scope)}`,
      'career_inventory',
      'docx',
      'Word出力',
    );
  },

  async downloadExcel(scope: 'all' | 'resume' | 'work' | 'certs_skills' = 'all'): Promise<string> {
    return downloadExportFile(
      `/api/export/xlsx?scope=${encodeURIComponent(scope)}`,
      'career_inventory',
      'xlsx',
      'Excel出力',
    );
  },
};

async function downloadExportFile(
  endpoint: string,
  fallbackPrefix: string,
  ext: string,
  errorLabel: string,
): Promise<string> {
  const res = await fetch(endpoint);
  if (!res.ok) {
    let message = `${errorLabel}に失敗しました（HTTP ${res.status}）`;
    try {
      const body = await res.json();
      if (body && typeof body.error === 'string') {
        message = body.error;
      }
    } catch {
      // fallback status message
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition');
  const match = cd?.match(/filename="([^"]+)"/);
  const today = new Date().toISOString().slice(0, 10);
  const filename = match ? match[1] : `${fallbackPrefix}_${today}.${ext}`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return filename;
}
