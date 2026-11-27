/**
 * Sends a standardized WorkSphere API v1 success envelope.
 */
export function sendSuccess(res, { statusCode = 200, data = null, meta } = {}) {
  const payload = {
    success: true,
    data,
    ...(meta !== undefined ? { meta } : {}),
    requestId: res.req?.id || null,
  };

  return res.status(statusCode).json(payload);
}
