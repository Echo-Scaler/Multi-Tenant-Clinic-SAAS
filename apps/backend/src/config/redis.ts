import Redis from 'ioredis';
import { logger } from '../utils/logger.js';

let redisClient: Redis | null = null;

export function getRedisClient(): Redis {
  if (!redisClient) {
    const url = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
    redisClient = new Redis(url, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });
    redisClient.on('error', (err) => {
      logger.error({ err: err.message }, 'Redis client error');
    });
  }
  return redisClient;
}

export async function closeRedisClient(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
  }
}

export function tenantCacheKey(tenantId: string, resource: string): string {
  return `tenant:${tenantId}:${resource}`;
}

export async function getTenantCacheVersion(tenantId: string, namespace: string): Promise<string> {
  const redis = getRedisClient();
  const key = tenantCacheKey(tenantId, `${namespace}:ver`);
  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    return (await redis.get(key)) ?? '1';
  } catch {
    return '1';
  }
}

export async function bumpTenantCacheVersion(tenantId: string, namespace: string): Promise<void> {
  const redis = getRedisClient();
  const key = tenantCacheKey(tenantId, `${namespace}:ver`);
  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    await redis.incr(key);
  } catch (err) {
    logger.warn({ tenantId, namespace, err }, 'Redis cache version bump failed');
  }
}

export async function getOrSetTenantCache<T>(
  tenantId: string,
  resource: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
): Promise<{ data: T; cacheHit: boolean }> {
  const redis = getRedisClient();
  const key = tenantCacheKey(tenantId, resource);

  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const cached = await redis.get(key);
    if (cached) {
      return { data: JSON.parse(cached) as T, cacheHit: true };
    }
  } catch (err) {
    logger.warn({ key, err }, 'Redis cache read failed, falling back to DB');
  }

  const fresh = await loader();

  try {
    await redis.set(key, JSON.stringify(fresh), 'EX', ttlSeconds);
  } catch (err) {
    logger.warn({ key, err }, 'Redis cache write failed');
  }

  return { data: fresh, cacheHit: false };
}

export async function invalidateTenantCache(
  tenantId: string,
  ...resources: string[]
): Promise<void> {
  const redis = getRedisClient();
  if (resources.length === 0) return;
  const keys = resources.map((r) => tenantCacheKey(tenantId, r));
  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    await redis.del(...keys);
  } catch (err) {
    logger.warn({ tenantId, keys, err }, 'Redis cache invalidation failed');
  }
}
