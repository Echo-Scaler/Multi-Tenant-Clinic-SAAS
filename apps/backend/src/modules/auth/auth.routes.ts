import argon2 from 'argon2';
import { Router } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { getRedisClient } from '../../config/redis.js';
import {
  getAccessSecret,
  getRefreshSecret,
  requireAuth,
  signAccessToken,
  signRefreshToken,
  type AccessTokenPayload,
} from '../../middlewares/auth.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { AppError } from '../../utils/errors.js';
import {
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBase32Secret,
  verifyTotpCode,
} from '../../utils/totp.js';

const router = Router();

const authRateLimit = createRateLimiter({
  keyPrefix: 'auth',
  windowSeconds: 60,
  maxRequests: 25,
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
});

const demoPersonaSchema = z.object({
  persona: z.enum([
    'sunrise_owner',
    'sunrise_staff',
    'sunrise_viewer',
    'metro_owner',
    'sakura_owner',
  ]),
});

const DEMO_PERSONA_MAP: Record<
  z.infer<typeof demoPersonaSchema>['persona'],
  { email: string; clinicSlug: string }
> = {
  sunrise_owner: { email: 'owner@sunrisedental.demo', clinicSlug: 'sunrise-dental' },
  sunrise_staff: { email: 'staff@sunrisedental.demo', clinicSlug: 'sunrise-dental' },
  sunrise_viewer: { email: 'viewer@sunrisedental.demo', clinicSlug: 'sunrise-dental' },
  metro_owner: { email: 'owner@metroheart.demo', clinicSlug: 'metro-heart' },
  sakura_owner: { email: 'owner@sakuratokyo.demo', clinicSlug: 'sakura-tokyo' },
};

function mapMembershipDto(m: {
  tenantId: string;
  role: import('@prisma/client').Role;
  tenant: {
    slug: string;
    name: string;
    plan: import('@prisma/client').PlanTier;
    appointmentQuota: number;
    currency: string;
    qualifiedInvoiceNumber: string | null;
    timezone: string;
  };
}) {
  return {
    tenantId: m.tenantId,
    tenantSlug: m.tenant.slug,
    tenantName: m.tenant.name,
    plan: m.tenant.plan,
    appointmentQuota: m.tenant.appointmentQuota,
    currency: m.tenant.currency,
    qualifiedInvoiceNumber: m.tenant.qualifiedInvoiceNumber,
    timezone: m.tenant.timezone,
    role: m.role,
  };
}

function cookieOptions(maxAgeMs: number) {
  const isSecure = process.env.COOKIE_SECURE === 'true';
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isSecure,
    path: '/',
    maxAge: maxAgeMs,
  };
}

async function verifyPassword(
  storedHash: string,
  plainPassword: string,
  userId: string,
): Promise<boolean> {
  if (storedHash.startsWith('$argon2')) {
    return argon2.verify(storedHash, plainPassword);
  }
  if (storedHash.startsWith('sha256:')) {
    const expected = `sha256:${crypto.createHash('sha256').update(plainPassword).digest('hex')}`;
    const valid = crypto.timingSafeEqual(Buffer.from(storedHash), Buffer.from(expected));
    if (valid) {
      // Transparently upgrade legacy seed hash to Argon2id on login
      const upgraded = await argon2.hash(plainPassword, { type: argon2.argon2id });
      await prisma.user.update({ where: { id: userId }, data: { passwordHash: upgraded } });
    }
    return valid;
  }
  return false;
}

async function issueSessionCookies(
  user: { id: string; email: string; fullName: string },
  res: import('express').Response,
) {
  const jti = crypto.randomUUID();
  const payload: AccessTokenPayload = {
    sub: user.id,
    email: user.email,
    fullName: user.fullName,
  };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken({ ...payload, jti });

  const redis = getRedisClient();
  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    await redis.set(`refresh:${user.id}:${jti}`, '1', 'EX', 7 * 24 * 3600);
  } catch {
    // Allow stateless fallback if Redis is temporarily unavailable
  }

  res.cookie('access_token', accessToken, cookieOptions(15 * 60 * 1000));
  res.cookie('refresh_token', refreshToken, cookieOptions(7 * 24 * 3600 * 1000));
}

router.post('/login', authRateLimit, async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { email: parsed.email.toLowerCase().trim() },
      include: {
        memberships: {
          include: { tenant: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user || !(await verifyPassword(user.passwordHash, parsed.password, user.id))) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.totpEnabled && user.totpSecretEncrypted) {
      const challengeToken = jwt.sign(
        { sub: user.id, purpose: '2fa_challenge' },
        getAccessSecret(),
        { expiresIn: '5m' },
      );
      res.status(200).json({
        requiresTwoFactor: true,
        challengeToken,
      });
      return;
    }

    await issueSessionCookies(user, res);

    res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        totpEnabled: user.totpEnabled,
      },
      memberships: user.memberships.map(mapMembershipDto),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/demo-login', authRateLimit, async (req, res, next) => {
  try {
    if (process.env.DEMO_MODE_ENABLED !== 'true') {
      throw new AppError(403, 'DEMO_MODE_DISABLED', 'Recruiter demo mode is disabled');
    }

    const { persona } = demoPersonaSchema.parse(req.body);
    const target = DEMO_PERSONA_MAP[persona];

    const user = await prisma.user.findUnique({
      where: { email: target.email },
      include: {
        memberships: {
          include: { tenant: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user) {
      throw new AppError(404, 'DEMO_USER_NOT_FOUND', 'Seeded demo user not found');
    }

    await issueSessionCookies(user, res);

    const activeMembership =
      user.memberships.find((m) => m.tenant.slug === target.clinicSlug) ?? user.memberships[0];

    res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        totpEnabled: user.totpEnabled,
      },
      activeTenantId: activeMembership?.tenantId ?? null,
      memberships: user.memberships.map(mapMembershipDto),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const token = req.cookies?.refresh_token as string | undefined;
    if (!token) {
      throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token missing');
    }

    const decoded = jwt.verify(token, getRefreshSecret()) as AccessTokenPayload & { jti: string };
    const redis = getRedisClient();
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const active = await redis.get(`refresh:${decoded.sub}:${decoded.jti}`);
    if (!active) {
      throw new AppError(401, 'REFRESH_REVOKED', 'Refresh session has been revoked');
    }

    await redis.del(`refresh:${decoded.sub}:${decoded.jti}`);
    await issueSessionCookies(
      { id: decoded.sub, email: decoded.email, fullName: decoded.fullName },
      res,
    );

    res.status(200).json({ refreshed: true });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res) => {
  const token = req.cookies?.refresh_token as string | undefined;
  if (token) {
    try {
      const decoded = jwt.verify(token, getRefreshSecret()) as AccessTokenPayload & { jti: string };
      const redis = getRedisClient();
      if (redis.status === 'wait') {
        await redis.connect();
      }
      await redis.del(`refresh:${decoded.sub}:${decoded.jti}`);
    } catch {
      // Ignore expired/invalid refresh token on logout
    }
  }

  res.clearCookie('access_token', { path: '/' });
  res.clearCookie('refresh_token', { path: '/' });
  res.status(200).json({ loggedOut: true });
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.authUser!.userId },
      include: {
        memberships: {
          include: { tenant: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
    }

    res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        totpEnabled: user.totpEnabled,
      },
      memberships: user.memberships.map(mapMembershipDto),
    });
  } catch (err) {
    next(err);
  }
});

const totpCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'TOTP code must be 6 digits'),
});

const verifyTwoFactorLoginSchema = z.object({
  challengeToken: z.string().min(10),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'TOTP code must be 6 digits'),
});

router.post('/2fa/setup', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.authUser!.userId } });
    const secret = generateBase32Secret(20);
    const encrypted = encryptTotpSecret(secret);
    await prisma.user.update({
      where: { id: user.id },
      data: { totpSecretEncrypted: encrypted },
    });

    res.status(200).json({
      data: {
        secret,
        otpauthUri: buildOtpAuthUri(user.email, secret),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/2fa/enable', requireAuth, async (req, res, next) => {
  try {
    const { code } = totpCodeSchema.parse(req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.authUser!.userId } });
    if (!user.totpSecretEncrypted) {
      throw new AppError(400, 'TOTP_NOT_INITIALIZED', 'Run 2FA setup first');
    }

    const secret = decryptTotpSecret(user.totpSecretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      throw new AppError(401, 'INVALID_TOTP_CODE', 'Invalid 6-digit authenticator code');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { totpEnabled: true },
    });

    res.status(200).json({ data: { totpEnabled: true } });
  } catch (err) {
    next(err);
  }
});

router.post('/2fa/disable', requireAuth, async (req, res, next) => {
  try {
    const { code } = totpCodeSchema.parse(req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.authUser!.userId } });
    if (!user.totpEnabled || !user.totpSecretEncrypted) {
      throw new AppError(400, 'TOTP_NOT_ENABLED', '2FA is not currently enabled');
    }

    const secret = decryptTotpSecret(user.totpSecretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      throw new AppError(401, 'INVALID_TOTP_CODE', 'Invalid 6-digit authenticator code');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { totpEnabled: false, totpSecretEncrypted: null },
    });

    res.status(200).json({ data: { totpEnabled: false } });
  } catch (err) {
    next(err);
  }
});

router.post('/2fa/verify-login', authRateLimit, async (req, res, next) => {
  try {
    const { challengeToken, code } = verifyTwoFactorLoginSchema.parse(req.body);
    let decoded: { sub: string; purpose: string };
    try {
      decoded = jwt.verify(challengeToken, getAccessSecret()) as { sub: string; purpose: string };
    } catch {
      throw new AppError(401, 'INVALID_CHALLENGE', '2FA challenge expired or invalid');
    }

    if (decoded.purpose !== '2fa_challenge') {
      throw new AppError(401, 'INVALID_CHALLENGE', 'Invalid challenge token purpose');
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      include: {
        memberships: {
          include: { tenant: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user || !user.totpEnabled || !user.totpSecretEncrypted) {
      throw new AppError(401, 'TOTP_NOT_ENABLED', '2FA is not enabled for this account');
    }

    const secret = decryptTotpSecret(user.totpSecretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      throw new AppError(401, 'INVALID_TOTP_CODE', 'Invalid 6-digit authenticator code');
    }

    await issueSessionCookies(user, res);

    res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        totpEnabled: user.totpEnabled,
      },
      memberships: user.memberships.map(mapMembershipDto),
    });
  } catch (err) {
    next(err);
  }
});

export { router as authRouter };
