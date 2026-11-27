import crypto from 'node:crypto';

const SAFE_REQUEST_ID = /^[a-zA-Z0-9_-]{8,64}$/;

/**
 * Attaches a validated correlation ID to every request and response.
 * Prevents log-forging by rejecting arbitrary/newline-containing incoming headers.
 */
export function requestIdMiddleware(req, res, next) {
  const incoming = req.get('x-request-id');
  const requestId =
    incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : `req_${crypto.randomUUID()}`;

  req.id = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
