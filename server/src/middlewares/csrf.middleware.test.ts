import express, { type Express, type RequestHandler } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

const EXTENSION_ID = 'dkbeagedmaoafbmjlfebanbjnopghmdc';
const OTHER_EXTENSION_ID = 'a'.repeat(32);

const ok: RequestHandler = (_req, res) => {
  res.status(200).json({ success: true });
};

async function appWith(extensionId: string | undefined): Promise<Express> {
  vi.resetModules();
  vi.stubEnv('EXTENSION_ID', extensionId);
  const { csrfGuard } = await import('./csrf.middleware.js');
  const app = express();
  app.use(express.json());
  app.use('/api', csrfGuard);
  app.post('/api/extractions/batch', ok);
  app.post('/api/extractions', ok);
  app.post('/api/extractions/batch/x', ok);
  app.delete('/api/extractions/batch', ok);
  app.post('/api/jobs', ok);
  app.use((error: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const { statusCode = 500, code = 'INTERNAL_SERVER_ERROR' } = (error ?? {}) as { statusCode?: number; code?: string };
    res.status(statusCode).json({ success: false, error: { code, message: 'refused' } });
  });
  return app;
}

function send(app: Express, method: 'post' | 'delete', path: string, origin: string) {
  return request(app)[method](path).set('Origin', origin).send({});
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('csrfGuard and the browser extension', () => {
  it('lets the configured extension call exactly POST /api/extractions/batch', async () => {
    const app = await appWith(EXTENSION_ID);

    const res = await send(app, 'post', '/api/extractions/batch', `chrome-extension://${EXTENSION_ID}`);

    expect(res.status).toBe(200);
  });

  it.each([
    ['POST /api/extractions', 'post', '/api/extractions'],
    ['POST /api/extractions/batch/x', 'post', '/api/extractions/batch/x'],
    ['DELETE /api/extractions/batch', 'delete', '/api/extractions/batch'],
    ['POST /api/jobs', 'post', '/api/jobs'],
  ] as const)('refuses the extension origin on %s with 403 ORIGIN_NOT_ALLOWED', async (_label, method, path) => {
    const app = await appWith(EXTENSION_ID);

    const res = await send(app, method, path, `chrome-extension://${EXTENSION_ID}`);

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, error: { code: 'ORIGIN_NOT_ALLOWED' } });
  });

  it('refuses another extension ID on the batch address', async () => {
    const app = await appWith(EXTENSION_ID);

    const res = await send(app, 'post', '/api/extractions/batch', `chrome-extension://${OTHER_EXTENSION_ID}`);

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, error: { code: 'ORIGIN_NOT_ALLOWED' } });
  });

  it('refuses every extension when EXTENSION_ID is empty', async () => {
    const app = await appWith('');

    const res = await send(app, 'post', '/api/extractions/batch', `chrome-extension://${EXTENSION_ID}`);

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, error: { code: 'ORIGIN_NOT_ALLOWED' } });
  });

  it('still accepts the configured website origin and browserless requests', async () => {
    const app = await appWith(EXTENSION_ID);

    const fromApp = await request(app).post('/api/jobs').set('Origin', 'http://localhost:5173').send({});
    const withoutOrigin = await request(app).post('/api/jobs').send({});

    expect(fromApp.status).toBe(200);
    expect(withoutOrigin.status).toBe(200);
  });
});
