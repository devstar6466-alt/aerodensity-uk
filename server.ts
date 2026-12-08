import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resetEmpiricalAdsb, uploadEmpiricalAdsb } from './src/server/adsbService.ts';
import { generateNextDayForecast, trainOrGetModel } from './src/server/forecastModel.ts';
import { buildProjectZipBuffer } from './src/server/zipExport.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/download-source', (_req, res) => {
    try {
      const zipBuf = buildProjectZipBuffer(__dirname);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="aerodensity-uk.zip"');
      res.setHeader('Content-Length', String(zipBuf.length));
      res.send(zipBuf);
    } catch (error) {
      console.error('Failed to bundle source archive:', error);
      res.status(500).json({ error: 'Unable to bundle source archive.' });
    }
  });

  app.get('/api/forecast', async (_req, res) => {
    try {
      const payload = await generateNextDayForecast();
      res.json(payload);
    } catch (error) {
      console.error('Failed to generate forecast:', error);
      res.status(500).json({
        error: 'Failed to generate next-day UK congestion forecast.',
      });
    }
  });

  app.post('/api/model/train', async (req, res) => {
    try {
      const { trainingYears, ridgeAlpha, includeWeekendInteraction } = req.body ?? {};
      const payload = await generateNextDayForecast(
        {
          trainingYears: typeof trainingYears === 'number' ? trainingYears : undefined,
          ridgeAlpha: typeof ridgeAlpha === 'number' ? ridgeAlpha : undefined,
          includeWeekendInteraction:
            typeof includeWeekendInteraction === 'boolean' ? includeWeekendInteraction : undefined,
        },
        true
      );
      res.json(payload);
    } catch (error) {
      console.error('Failed to retrain model:', error);
      res.status(500).json({
        error: 'Model training failed. Please check server logs.',
      });
    }
  });

  app.post('/api/adsb/upload', async (req, res) => {
    try {
      const { format, content, fileName } = req.body ?? {};
      if ((format !== 'csv' && format !== 'json') || typeof content !== 'string' || !content.trim()) {
        res.status(400).json({ error: 'Provide format ("csv" or "json") and non-empty content.' });
        return;
      }
      uploadEmpiricalAdsb({ format, content, fileName: typeof fileName === 'string' ? fileName : undefined });
      const payload = await generateNextDayForecast(undefined, true);
      res.json(payload);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Failed to parse empirical ADS-B dataset.',
      });
    }
  });

  app.post('/api/adsb/reset', async (_req, res) => {
    try {
      resetEmpiricalAdsb();
      const payload = await generateNextDayForecast(undefined, true);
      res.json(payload);
    } catch (error) {
      console.error('Failed to reset ADS-B dataset:', error);
      res.status(500).json({ error: 'Failed to reset to calibrated ADS-B baseline.' });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AeroDensity UK server listening on http://0.0.0.0:${PORT}`);
    // Pre-warm 5-year historical weather cache and baseline model in background
    void trainOrGetModel().catch((err) => {
      console.warn('Background model warmup warning:', err);
    });
  });
}

startServer();
