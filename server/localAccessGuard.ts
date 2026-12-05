import type { NextFunction, Request, Response } from 'express';

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isCloudRuntime(): boolean {
  return Boolean(process.env.K_SERVICE || process.env.APPLET_ID);
}

export function isLocalOnlyMode(): boolean {
  if (process.env.LOCAL_ONLY === 'true') return true;
  if (process.env.LOCAL_ONLY === 'false') return false;
  return !isCloudRuntime();
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  return LOOPBACK_IPS.has(address.trim());
}

export function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  try {
    const parsed = new URL(`http://${hostHeader.trim()}`);
    return LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isLoopbackOriginUrl(originOrReferer: string | undefined): boolean {
  if (!originOrReferer) return true;
  try {
    const parsed = new URL(originOrReferer.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function resolveBindHost(): string {
  const explicitHost = process.env.HOST?.trim();
  if (isLocalOnlyMode()) {
    if (explicitHost && LOOPBACK_HOSTNAMES.has(explicitHost.toLowerCase())) {
      return explicitHost;
    }
    return '127.0.0.1';
  }
  return explicitHost || '0.0.0.0';
}

export function createLocalOnlyMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const remoteAddress = req.socket?.remoteAddress;
    const hostHeader = req.headers.host;
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const refererHeader =
      req.path.startsWith('/api/') && typeof req.headers.referer === 'string'
        ? req.headers.referer
        : undefined;

    const allowed =
      isLoopbackAddress(remoteAddress) &&
      isLoopbackHostHeader(hostHeader) &&
      isLoopbackOriginUrl(originHeader) &&
      isLoopbackOriginUrl(refererHeader);

    if (!allowed) {
      if (req.path.startsWith('/api/')) {
        res.status(403).json({
          error: 'ローカル環境（127.0.0.1 / localhost）からのアクセスのみ許可されています。',
        });
      } else {
        res
          .status(403)
          .type('text/plain; charset=utf-8')
          .send('403 Forbidden: ローカル環境（127.0.0.1 / localhost）からのアクセスのみ許可されています。');
      }
      return;
    }

    next();
  };
}
