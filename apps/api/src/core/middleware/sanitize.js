const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively strips MongoDB operator keys (starting with '$') and dotted keys
 * from plain objects/arrays to mitigate NoSQL operator injection.
 */
export function stripDangerousKeys(value) {
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item));
  }

  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const cleaned = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      if (PROTOTYPE_POLLUTION_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
        continue;
      }
      cleaned[key] = stripDangerousKeys(nestedValue);
    }
    return cleaned;
  }

  return value;
}

/**
 * Checks whether an object contains any dangerous NoSQL or prototype keys.
 */
export function hasDangerousKeys(value) {
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousKeys(item));
  }

  if (value !== null && typeof value === 'object') {
    for (const [key, nestedValue] of Object.entries(value)) {
      if (PROTOTYPE_POLLUTION_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
        return true;
      }
      if (hasDangerousKeys(nestedValue)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Express middleware that sanitizes req.body and req.params, and rejects
 * query strings containing MongoDB operator keys (since req.query is read-only in Express 5).
 */
export function sanitizeInput(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = stripDangerousKeys(req.body);
  }

  if (req.params && typeof req.params === 'object') {
    for (const key of Object.keys(req.params)) {
      if (key.startsWith('$') || key.includes('.')) {
        delete req.params[key];
      }
    }
  }

  if (req.query && hasDangerousKeys(req.query)) {
    const sanitizedQuery = stripDangerousKeys(req.query);
    req.sanitizedQuery = sanitizedQuery;
    // Strip dangerous keys in-place if mutable on this Express query object
    for (const key of Object.keys(req.query)) {
      if (PROTOTYPE_POLLUTION_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
        delete req.query[key];
      } else if (req.query[key] && typeof req.query[key] === 'object') {
        req.query[key] = stripDangerousKeys(req.query[key]);
      }
    }
  }

  next();
}
