import { env } from '../../config/env.js';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../errors/AppError.js';
import { logger } from '../logger/logger.js';

export function notFoundHandler(req, _res, next) {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`, 'ROUTE_NOT_FOUND'));
}

function normalizeError(err) {
  if (err instanceof AppError) {
    return err;
  }

  // Malformed JSON payload from express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return new BadRequestError('Malformed JSON request body', 'INVALID_JSON');
  }

  // Mongoose invalid ObjectId cast
  if (err?.name === 'CastError') {
    return new BadRequestError(`Invalid value for field "${err.path}"`, 'INVALID_ID');
  }

  // Mongoose schema validation error
  if (err?.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((e) => ({
      path: e.path,
      message: e.message,
    }));
    return new BadRequestError('Database validation failed', 'VALIDATION_ERROR', details);
  }

  // MongoDB duplicate key error (E11000)
  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern || {});
    return new ConflictError(
      `Duplicate value for unique field(s): ${fields.join(', ') || 'unknown'}`,
      'DUPLICATE_RESOURCE',
      { fields }
    );
  }

  return null;
}

export function errorHandler(err, req, res, _next) {
  const normalized = normalizeError(err);
  const requestId = req.id || null;

  if (normalized) {
    const logMethod = normalized.statusCode >= 500 ? 'error' : 'warn';
    logger[logMethod](
      {
        requestId,
        code: normalized.code,
        statusCode: normalized.statusCode,
        method: req.method,
        path: req.originalUrl,
      },
      normalized.message
    );

    return res.status(normalized.statusCode).json({
      success: false,
      error: {
        code: normalized.code,
        message: normalized.message,
        ...(normalized.details ? { details: normalized.details } : {}),
      },
      requestId,
    });
  }

  // Unexpected programmer/system error: log full stack internally, hide details from client
  logger.error(
    {
      err,
      requestId,
      method: req.method,
      path: req.originalUrl,
    },
    'Unhandled internal server error'
  );

  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: env.NODE_ENV === 'production' ? 'An unexpected error occurred' : err.message,
    },
    requestId,
  });
}
