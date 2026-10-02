import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import {
  FileMediaError,
  FileMediaErrorCode,
} from '../../../common/errors/file-media.error';
import { TransferConfiguration } from '../../../config/transfer.config';
import { RedisService } from '../../redis/redis.service';

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

@Injectable()
export class TransferRateLimitGuard implements CanActivate {
  private readonly entries = new Map<string, RateLimitEntry>();
  private readonly uploadMaxRequests: number;
  private readonly downloadMaxRequests: number;
  private readonly windowMilliseconds: number;

  constructor(
    configService: ConfigService,
    @Optional() private readonly redisService?: RedisService,
  ) {
    const configuration =
      configService.getOrThrow<TransferConfiguration>('transfer');
    this.uploadMaxRequests = configuration.rateLimitMax;
    this.downloadMaxRequests = configuration.downloadRateLimitMax ?? 100;
    this.windowMilliseconds = configuration.rateLimitWindowSeconds * 1000;
  }

  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const operation =
      request.method?.toUpperCase() === 'GET' ? 'download' : 'upload';
    const ip = request.ip || request.socket.remoteAddress || 'unknown';
    const key = this.createKey(operation, ip);
    const maxRequests =
      operation === 'download'
        ? this.downloadMaxRequests
        : this.uploadMaxRequests;
    const now = Date.now();

    if (!this.redisService) {
      return this.allowLocalRequest(key, maxRequests, now);
    }

    return this.redisService
      .incrementWithExpiry(key, this.windowMilliseconds)
      .then((redisCount) => {
        const count =
          redisCount ?? this.incrementLocalCount(key, Date.now());
        return this.assertWithinLimit(count, maxRequests);
      });
  }

  private createKey(operation: 'upload' | 'download', ip: string): string {
    const hashedIp = createHash('sha256').update(ip).digest('hex');
    return `file-media:transfer-rate-limit:v1:${operation}:${hashedIp}`;
  }

  private allowLocalRequest(
    key: string,
    maxRequests: number,
    now: number,
  ): boolean {
    return this.assertWithinLimit(
      this.incrementLocalCount(key, now),
      maxRequests,
    );
  }

  private incrementLocalCount(key: string, now: number): number {
    const current = this.entries.get(key);
    if (!current || current.resetAt <= now) {
      this.entries.set(key, {
        count: 1,
        resetAt: now + this.windowMilliseconds,
      });
      this.cleanupExpiredEntries(now);
      return 1;
    }

    current.count += 1;
    return current.count;
  }

  private assertWithinLimit(count: number, maxRequests: number): boolean {
    if (count > maxRequests) {
      throw new FileMediaError(
        FileMediaErrorCode.TRANSFER_RATE_LIMIT_EXCEEDED,
        'Too many authorized file-transfer requests',
      );
    }
    return true;
  }

  private cleanupExpiredEntries(now: number): void {
    if (this.entries.size < 1_000) {
      return;
    }
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) {
        this.entries.delete(key);
      }
    }
  }
}
