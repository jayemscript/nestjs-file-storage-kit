const REQUIRED_STRING_KEYS = [
  'MONGO_URI',
  'MONGO_DB_NAME',
  'HARD_DELETE_ADMIN_KEY',
] as const;

const POSITIVE_INTEGER_KEYS = [
  'PORT',
  'MAX_FILE_SIZE_BYTES',
  'MAX_BULK_FILE_COUNT',
  'MAX_BULK_TOTAL_SIZE_BYTES',
  'TRANSFER_TOKEN_TTL_SECONDS',
  'TRANSFER_RATE_LIMIT_MAX',
  'TRANSFER_DOWNLOAD_RATE_LIMIT_MAX',
  'TRANSFER_RATE_LIMIT_WINDOW_SECONDS',
  'DELETED_FILE_RETENTION_DAYS',
  'FILE_PURGE_BATCH_SIZE',
] as const;

export function validateEnvironment(
  environment: Record<string, unknown>,
): Record<string, unknown> {
  const errors: string[] = [];

  for (const key of REQUIRED_STRING_KEYS) {
    const value = environment[key];
    if (typeof value !== 'string' || value.trim().length === 0) {
      errors.push(`${key} is required`);
    }
  }

  const provider = environment.STORAGE_PROVIDER ?? 'local';
  if (provider !== 'local' && provider !== 's3') {
    errors.push('STORAGE_PROVIDER must be either local or s3');
  }

  const localRoot = environment.LOCAL_STORAGE_ROOT ?? './upload';
  if (
    provider === 'local' &&
    (typeof localRoot !== 'string' || localRoot.trim().length === 0)
  ) {
    errors.push('LOCAL_STORAGE_ROOT must be a non-empty path');
  }

  if (provider === 's3') {
    const region = environment.AWS_S3_REGION;
    if (typeof region !== 'string' || region.trim().length === 0) {
      errors.push('AWS_S3_REGION is required when STORAGE_PROVIDER is s3');
    }

    const bucket = environment.AWS_S3_BUCKET;
    if (typeof bucket !== 'string' || bucket.trim().length === 0) {
      errors.push('AWS_S3_BUCKET is required when STORAGE_PROVIDER is s3');
    }

    const accessKeyId = environment.AWS_ACCESS_KEY_ID;
    const secretAccessKey = environment.AWS_SECRET_ACCESS_KEY;
    const hasAccessKeyConfiguration =
      accessKeyId !== undefined || secretAccessKey !== undefined;
    if (
      hasAccessKeyConfiguration &&
      (typeof accessKeyId !== 'string' ||
        accessKeyId.trim().length === 0 ||
        typeof secretAccessKey !== 'string' ||
        secretAccessKey.trim().length === 0)
    ) {
      errors.push(
        'AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be configured together when provided',
      );
    }
  }

  for (const key of POSITIVE_INTEGER_KEYS) {
    const value = environment[key];
    if (value === undefined) {
      continue;
    }

    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      errors.push(`${key} must be a positive integer`);
    }
  }

  const maxFileSize = Number(
    environment.MAX_FILE_SIZE_BYTES ?? 10 * 1024 * 1024,
  );
  const maxBulkSize = Number(
    environment.MAX_BULK_TOTAL_SIZE_BYTES ?? 50 * 1024 * 1024,
  );
  if (maxBulkSize < maxFileSize) {
    errors.push(
      'MAX_BULK_TOTAL_SIZE_BYTES must be greater than or equal to MAX_FILE_SIZE_BYTES',
    );
  }

  const adminKey = environment.HARD_DELETE_ADMIN_KEY;
  if (typeof adminKey === 'string' && adminKey.length < 16) {
    errors.push('HARD_DELETE_ADMIN_KEY must be at least 16 characters');
  }

  const transferEnabledValue =
    environment.TRANSFER_AUTHORIZATION_ENABLED ?? 'false';
  if (
    typeof transferEnabledValue !== 'string' ||
    !['true', 'false'].includes(transferEnabledValue.toLowerCase())
  ) {
    errors.push('TRANSFER_AUTHORIZATION_ENABLED must be true or false');
  }

  if (environment.REDIS_URL !== undefined) {
    if (
      typeof environment.REDIS_URL !== 'string' ||
      !isRedisUrl(environment.REDIS_URL)
    ) {
      errors.push('REDIS_URL must be a valid redis:// or rediss:// URL');
    }
  }

  if (
    environment.REDIS_PASSWORD !== undefined &&
    typeof environment.REDIS_PASSWORD !== 'string'
  ) {
    errors.push('REDIS_PASSWORD must be a string when provided');
  }

  const purgeEnabledValue = environment.FILE_PURGE_ENABLED ?? 'false';
  if (
    typeof purgeEnabledValue !== 'string' ||
    !['true', 'false'].includes(purgeEnabledValue.toLowerCase())
  ) {
    errors.push('FILE_PURGE_ENABLED must be true or false');
  }

  const transferEnabled =
    typeof transferEnabledValue === 'string' &&
    transferEnabledValue.toLowerCase() === 'true';
  if (transferEnabled) {
    const signingKey = environment.TRANSFER_TOKEN_SIGNING_KEY;
    if (typeof signingKey !== 'string' || signingKey.length < 32) {
      errors.push('TRANSFER_TOKEN_SIGNING_KEY must be at least 32 characters');
    }

    const publicUrls =
      typeof environment.FILE_SERVICE_PUBLIC_URL === 'string'
        ? environment.FILE_SERVICE_PUBLIC_URL
            .split(',')
            .map((url) => url.trim())
            .filter(Boolean)
        : [];
    if (publicUrls.length === 0 || publicUrls.some((url) => !isHttpUrl(url))) {
      errors.push(
        'FILE_SERVICE_PUBLIC_URL must contain valid HTTP or HTTPS URL(s)',
      );
    } else if (
      environment.NODE_ENV === 'production' &&
      publicUrls.some((url) => !isHttpsUrl(url))
    ) {
      errors.push('FILE_SERVICE_PUBLIC_URL must use HTTPS in production');
    }

    const apiKeys = environment.API_KEYS;
    if (
      typeof apiKeys !== 'string' ||
      apiKeys
        .split(',')
        .map((key) => key.trim())
        .filter(Boolean).length === 0
    ) {
      errors.push(
        'API_KEYS must contain at least one key when transfer authorization is enabled',
      );
    }

    const tokenTtlSeconds = Number(
      environment.TRANSFER_TOKEN_TTL_SECONDS ?? 300,
    );
    if (tokenTtlSeconds > 3600) {
      errors.push('TRANSFER_TOKEN_TTL_SECONDS must not exceed 3600');
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration: ${errors.join('; ')}`);
  }

  return environment;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function isRedisUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'redis:' || url.protocol === 'rediss:';
  } catch {
    return false;
  }
}
