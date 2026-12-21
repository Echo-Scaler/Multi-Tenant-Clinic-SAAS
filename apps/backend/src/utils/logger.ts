import pino from 'pino';

export const logger = pino({
  name: 'clinic-api',
  level: process.env.NODE_ENV === 'test' ? 'silent' : (process.env.LOG_LEVEL ?? 'info'),
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'passwordHash',
      'stripeSignature',
    ],
    censor: '[REDACTED]',
  },
});
