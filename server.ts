import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AdsbValidationError,
  clearAdsbDataset,
  generateSampleEmpiricalAdsbCsv,
  ingestAdsbDataset,
} from './src/server/adsbIngestion.ts';
import { generateAiBriefing } from './src/server/briefingService.ts';
import { findHistoricalAnalogs, generateNextDayForecast, trainOrGetModel } from './src/server/forecastModel.ts';
import {
  addCustomAirspaceEvent,
  deleteCustomAirspaceEvent,
  getCustomAirspaceEvents,
  getEventsForDateAndHour,
  getUpcomingUkEvents,
} from './src/server/ukEventsService.ts';
import { getUsageSummary, recordForecastRun } from './src/server/usageTracker.ts';
import { getHistorical5YrWeather, getTargetTomorrowUtc } from './src/server/weatherService.ts';
import { buildProjectZipBuffer } from './src/server/zipExport.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8080;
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
      recordForecastRun(false);
      res.json(payload);
    } catch (error) {
      console.error('Failed to generate forecast:', error);
      res.status(500).json({
        error: 'Failed to generate next-day UK congestion forecast.',
      });
    }
  });

  app.get('/api/briefing', async (req, res) => {
    try {
      const sectorId = typeof req.query.sectorId === 'string' ? req.query.sectorId : 'bov-cor';
      const hourRaw = typeof req.query.hourUtc === 'string' ? Number(req.query.hourUtc) : 12;
      const hourUtc = Number.isFinite(hourRaw) ? Math.max(0, Math.min(23, Math.round(hourRaw))) : 12;
      const forecast = await generateNextDayForecast();
      const briefing = await generateAiBriefing(forecast, sectorId, hourUtc);
      res.json({ briefing, usage: getUsageSummary() });
    } catch (error) {
      console.error('Failed to generate AI briefing:', error);
      res.status(500).json({ error: 'Failed to generate AI pre-flight briefing.' });
    }
  });

  app.get('/api/usage', (_req, res) => {
    res.json(getUsageSummary());
  });

  app.get('/api/analogs', async (req, res) => {
    try {
      const sectorId = typeof req.query.sectorId === 'string' ? req.query.sectorId : 'egtb';
      const hourRaw = typeof req.query.hourUtc === 'string' ? Number(req.query.hourUtc) : 12;
      const hourUtc = Number.isFinite(hourRaw) ? hourRaw : 12;
      const summary = await findHistoricalAnalogs(sectorId, hourUtc);
      res.json(summary);
    } catch (error) {
      console.error('Failed to compute historical analogs:', error);
      res.status(500).json({
        error: 'Failed to compute 5-year historical analogs.',
      });
    }
  });

  app.get('/api/events', (_req, res) => {
    try {
      const tomorrow = getTargetTomorrowUtc();
      res.json({
        targetDateIso: tomorrow.dateIso,
        activeTargetDateEvents: getEventsForDateAndHour({ dateIso: tomorrow.dateIso }),
        upcomingUkEvents: getUpcomingUkEvents(tomorrow.dateIso, 12),
        customEvents: getCustomAirspaceEvents(),
      });
    } catch (error) {
      console.error('Failed to list UK airspace events:', error);
      res.status(500).json({ error: 'Unable to load UK airspace event calendar.' });
    }
  });

  app.post('/api/events', async (req, res) => {
    try {
      const { title, type, sectorId, startDateIso, endDateIso, startHourUtc, endHourUtc, notamRef, congestionDeltaPts, summary } =
        req.body ?? {};
      if (typeof title !== 'string' || !title.trim()) {
        res.status(400).json({ error: 'Event or NOTAM title is required.' });
        return;
      }
      const validTypes = ['Airshow', 'Fly-In', 'RA(T) NOTAM', 'Military Exercise'] as const;
      const safeType = validTypes.includes(type) ? type : 'RA(T) NOTAM';
      const tomorrow = getTargetTomorrowUtc();

      addCustomAirspaceEvent({
        title,
        type: safeType,
        sectorId: typeof sectorId === 'string' ? sectorId : 'egtb',
        startDateIso: typeof startDateIso === 'string' && startDateIso ? startDateIso : tomorrow.dateIso,
        endDateIso: typeof endDateIso === 'string' && endDateIso ? endDateIso : undefined,
        startHourUtc: typeof startHourUtc === 'number' ? startHourUtc : 8,
        endHourUtc: typeof endHourUtc === 'number' ? endHourUtc : 17,
        notamRef: typeof notamRef === 'string' ? notamRef : undefined,
        congestionDeltaPts: typeof congestionDeltaPts === 'number' ? congestionDeltaPts : 18,
        summary: typeof summary === 'string' ? summary : undefined,
      });

      const payload = await generateNextDayForecast(undefined, true);
      res.json(payload);
    } catch (error) {
      console.error('Failed to add custom airspace event:', error);
      res.status(500).json({ error: 'Failed to save custom event/NOTAM.' });
    }
  });

  app.delete('/api/events/:id', async (req, res) => {
    try {
      deleteCustomAirspaceEvent(req.params.id);
      const payload = await generateNextDayForecast(undefined, true);
      res.json(payload);
    } catch (error) {
      console.error('Failed to delete custom airspace event:', error);
      res.status(500).json({ error: 'Failed to remove custom event/NOTAM.' });
    }
  });

  app.post('/api/model/train', async (req, res) => {
    try {
      const { trainingYears, ridgeAlpha, peakSurgeWeight, includeWeekendInteraction } = req.body ?? {};
      const payload = await generateNextDayForecast(
        {
          trainingYears: typeof trainingYears === 'number' ? trainingYears : undefined,
          ridgeAlpha: typeof ridgeAlpha === 'number' ? ridgeAlpha : undefined,
          peakSurgeWeight: typeof peakSurgeWeight === 'number' ? peakSurgeWeight : undefined,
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

  app.get('/api/adsb/sample.csv', async (_req, res) => {
    try {
      const archive = await getHistorical5YrWeather();
      const csv = generateSampleEmpiricalAdsbCsv(archive.records);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="uk_adsb_empirical_2023_2026.csv"');
      res.send(csv);
    } catch (error) {
      console.error('Failed to generate sample ADS-B CSV:', error);
      res.status(500).json({ error: 'Unable to generate sample ADS-B dataset.' });
    }
  });

  app.post('/api/adsb/upload', async (req, res) => {
    try {
      const { filename, content, config } = req.body ?? {};
      if (typeof content !== 'string' || !content.trim()) {
        res.status(400).json({ error: 'Dataset file content is required.' });
        return;
      }
      const safeName = typeof filename === 'string' && filename.trim() ? filename.trim() : 'uk-adsb.csv';
      ingestAdsbDataset(safeName, content);

      const payload = await generateNextDayForecast(
        {
          trainingYears: typeof config?.trainingYears === 'number' ? config.trainingYears : undefined,
          ridgeAlpha: typeof config?.ridgeAlpha === 'number' ? config.ridgeAlpha : undefined,
          peakSurgeWeight: typeof config?.peakSurgeWeight === 'number' ? config.peakSurgeWeight : undefined,
          includeWeekendInteraction:
            typeof config?.includeWeekendInteraction === 'boolean' ? config.includeWeekendInteraction : undefined,
        },
        true
      );
      res.json(payload);
    } catch (error) {
      if (error instanceof AdsbValidationError) {
        res.status(400).json({ error: error.message });
        return;
      }
      console.error('Failed to ingest ADS-B dataset:', error);
      res.status(500).json({ error: 'Failed to ingest ADS-B dataset.' });
    }
  });

  app.delete('/api/adsb/dataset', async (req, res) => {
    try {
      clearAdsbDataset();
      const { trainingYears, ridgeAlpha, peakSurgeWeight, includeWeekendInteraction } = req.body ?? {};
      const payload = await generateNextDayForecast(
        {
          trainingYears: typeof trainingYears === 'number' ? trainingYears : undefined,
          ridgeAlpha: typeof ridgeAlpha === 'number' ? ridgeAlpha : undefined,
          peakSurgeWeight: typeof peakSurgeWeight === 'number' ? peakSurgeWeight : undefined,
          includeWeekendInteraction:
            typeof includeWeekendInteraction === 'boolean' ? includeWeekendInteraction : undefined,
        },
        true
      );
      res.json(payload);
    } catch (error) {
      console.error('Failed to clear ADS-B dataset:', error);
      res.status(500).json({ error: 'Failed to reset ADS-B baseline.' });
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
