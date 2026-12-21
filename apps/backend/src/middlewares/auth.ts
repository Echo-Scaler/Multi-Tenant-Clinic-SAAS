import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AppError } from '../utils/errors.js';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  fullName: string;
}

export function getAccessSecret(): string {
  return process.env.JWT_ACCESS_SECRET ?? 'dev_access_secret_min_32_characters_long';
}

export function getRefreshSecret(): string {
  return process.env.JWT_REFRESH_SECRET ?? 'dev_refresh_secret_min_32_characters_long';
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, getAccessSecret(), { expiresIn: '15m' });
}

export function signRefreshToken(payload: AccessTokenPayload & { jti: string }): string {
  return jwt.sign(payload, getRefreshSecret(), { expiresIn: '7d' });
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = req.cookies?.access_token as string | undefined;
  if (!token) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication cookie is missing'));
    return;
  }

  try {
    const decoded = jwt.verify(token, getAccessSecret()) as AccessTokenPayload;
    req.authUser = {
      userId: decoded.sub,
      email: decoded.email,
      fullName: decoded.fullName,
    };
    next();
  } catch {
    next(new AppError(401, 'INVALID_TOKEN', 'Session expired or invalid'));
  }
}
