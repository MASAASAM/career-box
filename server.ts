import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { NavSection } from './src/types/career.ts';
import { sanitizeChatTurns, streamCareerChat } from './server/geminiChat.ts';
import {
  createLocalOnlyMiddleware,
  isLocalOnlyMode,
  resolveBindHost,
} from './server/localAccessGuard.ts';
import { generateCareerExcel } from './server/excelExporter.ts';
import { generateCareerPdf, normalizePdfScope } from './server/pdfExporter.ts';
import { SqliteCareerStore } from './server/sqliteStore.ts';
import { generateCareerWord } from './server/wordExporter.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const localOnly = isLocalOnlyMode();
const BIND_HOST = resolveBindHost();

async function startServer() {
  const store = new SqliteCareerStore();
  await store.init();

  const app = express();
  app.disable('x-powered-by');

  if (localOnly) {
    app.use(createLocalOnlyMiddleware());
  }

  app.use(express.json({ limit: '5mb' }));

  const sendInventory = (res: express.Response) => {
    res.json({
      data: store.getInventory(),
      meta: store.getMeta(),
    });
  };

  app.get('/api/inventory', (_req, res) => {
    sendInventory(res);
  });

  app.put('/api/resume/profile', (req, res) => {
    try {
      store.saveResumeProfile(req.body ?? {});
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '履歴書プロフィールの保存に失敗しました。',
      });
    }
  });

  app.put('/api/resume/entries', (req, res) => {
    try {
      const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
      store.saveResumeEntries(entries);
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '学歴・職歴の保存に失敗しました。',
      });
    }
  });

  app.put('/api/work/summary', (req, res) => {
    try {
      store.saveWorkSummary(req.body ?? {});
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '職務要約の保存に失敗しました。',
      });
    }
  });

  const handleReorderWorkProjects = (req: express.Request, res: express.Response) => {
    try {
      store.reorderWorkProjects(req.body?.orderedIds);
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'プロジェクトの並び替えに失敗しました。',
      });
    }
  };

  const handleReorderCertifications = (req: express.Request, res: express.Response) => {
    try {
      store.reorderCertifications(req.body?.orderedIds);
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '資格情報の並び替えに失敗しました。',
      });
    }
  };

  const handleReorderSkills = (req: express.Request, res: express.Response) => {
    try {
      store.reorderSkills(req.body?.orderedIds);
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'スキル情報の並び替えに失敗しました。',
      });
    }
  };

  // Dedicated non-colliding reorder routes (cannot clash with /:id endpoints)
  app.put('/api/reorder/work-projects', handleReorderWorkProjects);
  app.put('/api/reorder/certifications', handleReorderCertifications);
  app.put('/api/reorder/skills', handleReorderSkills);

  app.post('/api/work/projects', (req, res) => {
    try {
      store.upsertWorkProject(req.body ?? {});
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'プロジェクトの保存に失敗しました。',
      });
    }
  });

  app.put('/api/work/projects/reorder', handleReorderWorkProjects);

  app.put('/api/work/projects/:id', (req, res) => {
    if (req.params.id === 'reorder') {
      handleReorderWorkProjects(req, res);
      return;
    }
    try {
      store.upsertWorkProject(
        { ...(req.body ?? {}), id: req.params.id },
        { requireExisting: true },
      );
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'プロジェクトの更新に失敗しました。',
      });
    }
  });

  app.delete('/api/work/projects/:id', (req, res) => {
    try {
      store.deleteWorkProject(req.params.id);
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'プロジェクトの削除に失敗しました。',
      });
    }
  });

  app.post('/api/certifications', (req, res) => {
    try {
      store.upsertCertification(req.body ?? {});
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '資格情報の保存に失敗しました。',
      });
    }
  });

  app.put('/api/certifications/reorder', handleReorderCertifications);

  app.put('/api/certifications/:id', (req, res) => {
    if (req.params.id === 'reorder') {
      handleReorderCertifications(req, res);
      return;
    }
    try {
      store.upsertCertification(
        { ...(req.body ?? {}), id: req.params.id },
        { requireExisting: true },
      );
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '資格情報の更新に失敗しました。',
      });
    }
  });

  app.delete('/api/certifications/:id', (req, res) => {
    try {
      store.deleteCertification(req.params.id);
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '資格情報の削除に失敗しました。',
      });
    }
  });

  app.post('/api/skills', (req, res) => {
    try {
      store.upsertSkill(req.body ?? {});
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'スキル情報の保存に失敗しました。',
      });
    }
  });

  app.put('/api/skills/reorder', handleReorderSkills);

  app.put('/api/skills/:id', (req, res) => {
    if (req.params.id === 'reorder') {
      handleReorderSkills(req, res);
      return;
    }
    try {
      store.upsertSkill(
        { ...(req.body ?? {}), id: req.params.id },
        { requireExisting: true },
      );
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'スキル情報の更新に失敗しました。',
      });
    }
  });

  app.delete('/api/skills/:id', (req, res) => {
    try {
      store.deleteSkill(req.params.id);
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'スキル情報の削除に失敗しました。',
      });
    }
  });

  app.get('/api/export/json', (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const payload = {
      ...store.getInventory(),
      exportedAt: new Date().toISOString(),
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="career_inventory_${today}.json"`,
    );
    res.send(JSON.stringify(payload, null, 2));
  });

  app.get('/api/export/sqlite', (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const buffer = store.exportSqliteBuffer();
    res.setHeader('Content-Type', 'application/x-sqlite3');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="career_inventory_${today}.sqlite"`,
    );
    res.send(buffer);
  });

  app.get('/api/export/sql', (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const dump = store.exportSqlDump();
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="career_inventory_${today}.sql"`,
    );
    res.send(dump);
  });

  app.get('/api/export/pdf', async (req, res) => {
    try {
      const scope = normalizePdfScope(req.query.scope);
      const { buffer, filename } = await generateCareerPdf(store.getInventory(), scope);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'PDFの生成に失敗しました。',
      });
    }
  });

  app.get('/api/export/docx', async (req, res) => {
    try {
      const scope = normalizePdfScope(req.query.scope);
      const { buffer, filename } = await generateCareerWord(store.getInventory(), scope);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Wordファイルの生成に失敗しました。',
      });
    }
  });

  app.get('/api/export/xlsx', async (req, res) => {
    try {
      const scope = normalizePdfScope(req.query.scope);
      const { buffer, filename } = await generateCareerExcel(store.getInventory(), scope);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Excelファイルの生成に失敗しました。',
      });
    }
  });

  app.post('/api/import/json', (req, res) => {
    try {
      const mode = req.body?.mode === 'merge' ? 'merge' : 'replace';
      const payload = req.body?.data ?? req.body;
      store.importJson(payload, mode);
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'JSONのインポートに失敗しました。',
      });
    }
  });

  app.post(
    '/api/import/sqlite',
    express.raw({ type: 'application/octet-stream', limit: '12mb' }),
    (req, res) => {
      try {
        if (!Buffer.isBuffer(req.body)) {
          res.status(400).json({ error: 'SQLiteバイナリデータを受信できませんでした。' });
          return;
        }
        store.importSqliteBuffer(req.body);
        sendInventory(res);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'SQLiteファイルのインポートに失敗しました。',
        });
      }
    },
  );

  app.post('/api/reset', (req, res) => {
    try {
      const mode = req.body?.mode === 'sample' ? 'sample' : 'empty';
      store.reset(mode);
      sendInventory(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'データの初期化に失敗しました。',
      });
    }
  });

  app.get('/api/backups', (_req, res) => {
    try {
      res.json({
        backupDir: './data/backups/',
        backups: store.listBackups(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'バックアップ履歴の取得に失敗しました。',
      });
    }
  });

  app.post('/api/backups', (req, res) => {
    try {
      const note = typeof req.body?.note === 'string' ? req.body.note : '';
      const backup = store.createBackup({ reason: 'manual', note });
      res.json({
        backup,
        backupDir: './data/backups/',
        backups: store.listBackups(),
        meta: store.getMeta(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'バックアップの作成に失敗しました。',
      });
    }
  });

  app.post('/api/backups/:id/restore', (req, res) => {
    try {
      const { restored, safetyBackup } = store.restoreBackup(req.params.id);
      res.json({
        data: store.getInventory(),
        meta: store.getMeta(),
        restored,
        safetyBackup,
        backupDir: './data/backups/',
        backups: store.listBackups(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'バックアップからの復元に失敗しました。',
      });
    }
  });

  app.get('/api/backups/:id/download', (req, res) => {
    try {
      const { entry, buffer } = store.getBackupFile(req.params.id);
      res.setHeader('Content-Type', 'application/x-sqlite3');
      res.setHeader('Content-Disposition', `attachment; filename="${entry.fileName}"`);
      res.send(buffer);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'バックアップファイルの取得に失敗しました。',
      });
    }
  });

  app.delete('/api/backups/:id', (req, res) => {
    try {
      store.deleteBackup(req.params.id);
      res.json({
        backupDir: './data/backups/',
        backups: store.listBackups(),
        meta: store.getMeta(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'バックアップ履歴の削除に失敗しました。',
      });
    }
  });

  app.post('/api/ai/chat', async (req, res) => {
    const validSections = new Set<NavSection>([
      'resume',
      'work',
      'certifications',
      'skills',
      'data',
    ]);
    let messages;
    try {
      messages = sanitizeChatTurns(req.body?.messages);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '入力内容を確認してください。',
      });
      return;
    }

    const includeContext = req.body?.includeContext !== false;
    const rawSection = req.body?.activeSection;
    const activeSection: NavSection = validSections.has(rawSection as NavSection)
      ? (rawSection as NavSection)
      : 'resume';

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const inventory = store.getInventory();
      for await (const textChunk of streamCareerChat({
        messages,
        includeContext,
        activeSection,
        inventory,
      })) {
        if (res.writableEnded) break;
        writeEvent({ type: 'chunk', text: textChunk });
      }
      writeEvent({ type: 'done' });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : 'AIとの通信中にエラーが発生しました。';
      let userMessage = rawMessage;
      if (/API_KEY_INVALID|PERMISSION_DENIED|403/.test(rawMessage)) {
        userMessage =
          'APIキーが無効または権限が不足しています。Settings > Secrets（またはローカルの .env）の GEMINI_API_KEY をご確認ください。';
      } else if (/RESOURCE_EXHAUSTED|429/.test(rawMessage)) {
        userMessage =
          'リクエスト上限に達しました。しばらく時間をおいてから再度お試しください。';
      } else if (/503|UNAVAILABLE|high demand|overloaded/i.test(rawMessage)) {
        userMessage =
          '現在AIサーバーが大変混雑しています。数秒おいてから再度送信してください。';
      } else if (rawMessage.trim().startsWith('{')) {
        userMessage = 'AIとの通信中に一時的なエラーが発生しました。時間をおいて再度お試しください。';
      }
      writeEvent({ type: 'error', error: userMessage });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, BIND_HOST, () => {
    const modeLabel = localOnly ? ' (local-only mode)' : '';
    console.log(`CareerStack server listening on http://${BIND_HOST}:${PORT}${modeLabel}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CareerStack server:', err);
  process.exit(1);
});
