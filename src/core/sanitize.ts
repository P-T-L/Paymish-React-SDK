const SENSITIVE_KEYS = [
  "secretkey",
  "publickey",
  "token",
  "authorization",
  "password",
  "apikey",
  "cardnumber",
  "cvv",
  "cvc",
  "pin",
  "expiry",
  "expirymonth",
  "expiryyear",
  "securitycode",
] as const;

/**
 * Deeply sanitizes an object, array or string, redacting sensitive fields.
 */
export function sanitize<T>(data: T): T {
  if (!data) {
    return data;
  }

  if (typeof data === "string") {
    const redacted = data.replace(
      /(sk_[a-zA-Z0-9_]+|eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)/g,
      "[REDACTED]",
    );
    return redacted as unknown as T;
  }

  if (typeof data !== "object") {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map((item) => sanitize(item)) as unknown as T;
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    const isSensitive = SENSITIVE_KEYS.some((sensitiveKey) =>
      normalizedKey.includes(sensitiveKey),
    );

    if (isSensitive && typeof value === "string") {
      sanitized[key] =
        value.length > 8 ? `${value.slice(0, 4)}***[REDACTED]` : "[REDACTED]";
    } else if (isSensitive && typeof value === "number") {
      sanitized[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null) {
      sanitized[key] = sanitize(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized as T;
}
