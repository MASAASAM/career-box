import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { SqliteCareerStore } from './server/sqliteStore.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const store = new SqliteCareerStore();
  await store.init();

  const app = express();
  app.disable('x-powered-by');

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

  app.put('/api/work/projects/:id', (req, res) => {
    try {
      store.upsertWorkProject({ ...(req.body ?? {}), id: req.params.id });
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

  app.put('/api/certifications/:id', (req, res) => {
    try {
      store.upsertCertification({ ...(req.body ?? {}), id: req.params.id });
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

  app.put('/api/skills/:id', (req, res) => {
    try {
      store.upsertSkill({ ...(req.body ?? {}), id: req.params.id });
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

  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CareerStack server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CareerStack server:', err);
  process.exit(1);
});
