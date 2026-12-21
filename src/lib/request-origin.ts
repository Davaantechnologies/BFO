/**
 * Same-origin boundary for state-changing browser requests.
 *
 * Reverse-proxy headers are deliberately not used to infer the trusted
 * origin: request Host / X-Forwarded-* values can be supplied or rewritten
 * before they reach the application. Pin BFO_APP_ORIGIN when the proxy's
 * public origin differs from the request URL.
 */
export function isSameOriginRequest(
  req: Request,
  options: { requireOrigin?: boolean; appOrigin?: string } = {},
): boolean {
  const method = req.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;

  if (req.headers.get('sec-fetch-site')?.toLowerCase() === 'cross-site') {
    return false;
  }

  const origin = req.headers.get('origin');
  const requireOrigin = options.requireOrigin ?? process.env.NODE_ENV === 'production';
  if (!origin) return !requireOrigin;

  try {
    const parsedOrigin = new URL(origin);
    if (!['https:', 'http:'].includes(parsedOrigin.protocol)) return false;
    if (parsedOrigin.origin !== origin.replace(/\/$/, '')) return false;

    const configuredOrigin = options.appOrigin ?? process.env.BFO_APP_ORIGIN?.trim();
    const expectedOrigin = configuredOrigin
      ? new URL(configuredOrigin).origin
      : new URL(req.url).origin;

    return parsedOrigin.origin === expectedOrigin;
  } catch {
    return false;
  }
}
