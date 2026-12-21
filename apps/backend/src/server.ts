import express from 'express';
import pino from 'pino';

const logger = pino({ name: 'clinic-api' });
const app = express();
const port = Number(process.env.PORT ?? 4000);

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'clinic-backend',
    timestamp: new Date().toISOString(),
  });
});

if (require.main === module) {
  app.listen(port, () => {
    logger.info({ port }, 'Backend bootstrap server listening');
  });
}

export { app };
