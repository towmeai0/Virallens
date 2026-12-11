import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { documentsRouter } from './routes/documents.js';
import { authRouter } from './routes/auth.js';
import { requireAuth } from './middleware/auth.js';
import { chatRouter } from './routes/chat.js';

const app = express();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.use('/api/auth', authRouter);
app.use('/api/documents', requireAuth, documentsRouter);
app.use('/api/chat', requireAuth, chatRouter);

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`[api] listening on http://localhost:${port}`);
});