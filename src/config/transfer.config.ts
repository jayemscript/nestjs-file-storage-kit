import { registerAs } from '@nestjs/config';

export interface TransferConfiguration {
  enabled: boolean;
  publicBaseUrl: string;
  publicBaseUrls?: string[];
  signingKey: string;
  tokenTtlSeconds: number;
  /** Maximum authorized uploads per client IP in the configured window. */
  rateLimitMax: number;
  /** Maximum authorized downloads per client IP in the configured window. */
  downloadRateLimitMax?: number;
  rateLimitWindowSeconds: number;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value ?? fallback);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export default registerAs(
  'transfer',
  (): TransferConfiguration => {
    const publicBaseUrls = (process.env.FILE_SERVICE_PUBLIC_URL ?? '')
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean);
    const configuredPublicBaseUrls = publicBaseUrls.length
      ? publicBaseUrls
      : ['http://localhost:7007'];

    return {
      enabled:
        (process.env.TRANSFER_AUTHORIZATION_ENABLED ?? 'false').toLowerCase() ===
        'true',
      publicBaseUrl: configuredPublicBaseUrls[0],
      publicBaseUrls: configuredPublicBaseUrls,
      signingKey: process.env.TRANSFER_TOKEN_SIGNING_KEY ?? '',
      tokenTtlSeconds: positiveInteger(
        process.env.TRANSFER_TOKEN_TTL_SECONDS,
        300,
      ),
      rateLimitMax: positiveInteger(process.env.TRANSFER_RATE_LIMIT_MAX, 30),
      downloadRateLimitMax: positiveInteger(
        process.env.TRANSFER_DOWNLOAD_RATE_LIMIT_MAX,
        100,
      ),
      rateLimitWindowSeconds: positiveInteger(
        process.env.TRANSFER_RATE_LIMIT_WINDOW_SECONDS,
        60,
      ),
    };
  },
);
