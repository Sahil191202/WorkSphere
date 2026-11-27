import { BadRequestError } from '../errors/AppError.js';

/**
 * Validates request body, query, and params against Zod schemas.
 * Stores parsed/coerced outputs on req.validated to preserve Express 5 compatibility.
 */
export function validate(schemas) {
  return (req, _res, next) => {
    const validated = {};
    const allIssues = [];

    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;

      const result = schema.safeParse(req[part]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          allIssues.push({
            location: part,
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      } else {
        validated[part] = result.data;
        if (part === 'body') {
          req.body = result.data;
        }
      }
    }

    if (allIssues.length > 0) {
      return next(new BadRequestError('Request validation failed', 'VALIDATION_ERROR', allIssues));
    }

    req.validated = { ...(req.validated || {}), ...validated };
    return next();
  };
}
