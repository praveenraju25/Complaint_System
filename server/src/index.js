import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import api from './routes.js';

export const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan('dev'));
app.use('/api', api);

app.use((error, _req, res, _next) => {
  console.error(error);
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Each attachment must be 5 MB or smaller.' });
  if (error?.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: 'Upload no more than three attachments.' });
  if (error?.message?.includes('attachments are allowed')) return res.status(400).json({ error: error.message });
  if (error?.code === 11000) return res.status(409).json({ error: 'That record already exists.' });
  if (error?.name === 'ValidationError' || error?.name === 'CastError') return res.status(400).json({ error: error.message });
  return res.status(500).json({ error: 'Unexpected server error.' });
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }));

export async function startServer() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required. Copy .env.example to .env and configure it.');
  const port = Number(process.env.PORT || 5000);
  await mongoose.connect(process.env.MONGODB_URI);
  return app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  startServer().catch((error) => { console.error('MongoDB connection failed:', error.message); process.exit(1); });
}
