import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type RedisClientType } from 'redis';

const INCREMENT_WITH_EXPIRY_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return count
`;

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: RedisClientType;
  private unavailableWarningWritten = false;

  constructor(configService: ConfigService) {
    const redisUrl = new URL(
      configService.get<string>('REDIS_URL') || 'redis://localhost:6379',
    );
    const redisPassword = configService.get<string>('REDIS_PASSWORD');
    if (redisPassword && !redisUrl.password) {
      redisUrl.password = redisPassword;
    }

    this.client = createClient({ url: redisUrl.toString() });
    this.client.on('error', () => this.logUnavailable());
    this.client.on('ready', () => {
      if (this.unavailableWarningWritten) {
        this.logger.log('Redis connection restored');
        this.unavailableWarningWritten = false;
      }
    });
  }

  onModuleInit(): void {
    if (!this.client.isOpen) {
      void this.client.connect().catch(() => this.logUnavailable());
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.isOpen) {
      if (this.client.isReady) {
        await this.client.close();
      } else {
        this.client.destroy();
      }
    }
  }

  getClient(): RedisClientType {
    return this.client;
  }

  async incrementWithExpiry(
    key: string,
    windowMilliseconds: number,
  ): Promise<number | null> {
    if (!this.client.isReady) {
      return null;
    }

    try {
      const result = await this.client.eval(INCREMENT_WITH_EXPIRY_SCRIPT, {
        keys: [key],
        arguments: [String(windowMilliseconds)],
      });
      const count = Number(result);
      return Number.isSafeInteger(count) && count > 0 ? count : null;
    } catch {
      this.logUnavailable();
      return null;
    }
  }

  private logUnavailable(): void {
    if (this.unavailableWarningWritten) {
      return;
    }

    this.unavailableWarningWritten = true;
    this.logger.warn(
      'Redis is unavailable; authorized-transfer limits are using the local fallback',
    );
  }
}
