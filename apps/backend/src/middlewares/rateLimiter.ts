import type { NextFunction, Request, Response } from 'express';
import { getRedisClient } from '../config/redis.js';

interface RateLimitOptions {
  keyPrefix: string;
  windowSeconds: number;
  maxRequests: number;
}

export function createRateLimiter(options: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const redis = getRedisClient();
    const tenantPart = req.header('x-tenant-id') ?? 'global';
    const ipPart = req.ip ?? 'unknown';
    const key = `ratelimit:${options.keyPrefix}:${tenantPart}:${ipPart}`;

    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, options.windowSeconds);
      }
      const ttl = await redis.ttl(key);
      const remaining = Math.max(0, options.maxRequests - count);

      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(remaining));

      if (count > options.maxRequests) {
        res.setHeader('Retry-After', String(Math.max(1, ttl)));
        res.status(429).json({
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Too many requests, please retry later',
          },
        });
        return;
      }
    } catch {
      // Fail-open if Redis is temporarily unreachable to avoid full outage
    }

    next();
  };
}
