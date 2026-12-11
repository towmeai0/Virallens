import { Router } from 'express';
import multer from 'multer';
import { extractText, getDocumentProxy } from 'unpdf';
import { prisma } from '../lib/prisma.js';

import { embedTexts, EMBEDDING_DIM } from '../lib/openai.js';
import { chunkPages } from '../lib/chunk.js';

export const documentsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
});

/**
 * POST /api/documents
 * multipart: file=<pdf>, title=<string>
 * Auth: req.userId is set by requireAuth middleware.
 */
documentsRouter.post('/', upload.single('file'), async (req, res) => {
  try {
    const userId = (req as any).userId;
    if (!userId) {
      return res.status(401).json({ error: 'missing user' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'file is required' });
    }

    const title = (req.body?.title as string) || req.file.originalname || 'Untitled';

    // 1. Parse PDF into per-page text.
    const pdf = await getDocumentProxy(new Uint8Array(req.file.buffer));
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(text) ? text : [text];

    const rawPages = pages.map((t, i) => ({ pageNumber: i + 1, text: t ?? '' }));

    // 2. Chunk.
    const chunks = chunkPages(rawPages);
    if (chunks.length === 0) {
      return res.status(400).json({ error: 'no extractable text in PDF' });
    }

    // 3. Embed in batches (provider has per-request input limits).
    const BATCH = 20;
    const embeddings: number[][] = [];
    for (let i = 0; i < chunks.length; i += BATCH) {
      const batch = chunks.slice(i, i + BATCH).map((c) => c.content);
      const vecs = await embedTexts(batch);
      embeddings.push(...vecs);
    }

    if (embeddings.length !== chunks.length) {
      return res.status(500).json({ error: 'embedding count mismatch' });
    }

    // 4. Store: document -> version -> chunks (vector via raw SQL) in one transaction.
    const documentId = await prisma.$transaction(async (tx) => {
      const doc = await tx.document.create({
        data: { userId, title },
      });

      const version = await tx.documentVersion.create({
        data: {
          documentId: doc.id,
          versionNumber: 1,
          filename: req.file!.originalname || 'upload.pdf',
          rawText: pages.join('\n\n'),
        },
      });

      await tx.document.update({
        where: { id: doc.id },
        data: { currentVersionId: version.id },
      });

      // Insert chunks with metadata via Prisma, then set embeddings via raw SQL.
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i]!;
        const vec = embeddings[i]!;
        const literal = `[${vec.map((n) => n.toFixed(6)).join(',')}]`;

        const inserted = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO "Chunk" ("id", "versionId", "documentId", "userId", "content", "embedding", "pageNumber", "orderIndex")
          VALUES (gen_random_uuid()::text, ${version.id}, ${doc.id}, ${userId}, ${c.content}, ${literal}::vector, ${c.pageNumber}, ${c.orderIndex})
          RETURNING "id";
        `;

        if (!inserted[0]?.id) throw new Error('chunk insert failed');
      }

      return doc.id;
    });

    return res.status(201).json({
      documentId,
      title,
      chunks: chunks.length,
      pages: pages.length,
    });
  } catch (err: any) {
    console.error('upload error', err);
    return res.status(500).json({ error: err?.message ?? 'upload failed' });
  }
});

/**
 * DELETE /api/documents/:id
 * Hard-delete a document owned by the caller. The Prisma schema's
 * onDelete: Cascade removes the document's versions and chunks — and because
 * the embedding vector is a column on Chunk, the vectors are removed too.
 */
documentsRouter.delete('/:id', async (req, res) => {
  try {
    const userId = (req as any).userId;
    if (!userId) {
      return res.status(401).json({ error: 'missing user' });
    }

    const doc = await prisma.document.findFirst({
      where: { id: req.params.id, userId },
      select: { id: true },
    });
    if (!doc) {
      return res.status(404).json({ error: 'not found' });
    }

    await prisma.document.delete({ where: { id: doc.id } });

    return res.json({ ok: true, deleted: doc.id });
  } catch (err: any) {
    console.error('delete error', err);
    return res.status(500).json({ error: err?.message ?? 'delete failed' });
  }
});