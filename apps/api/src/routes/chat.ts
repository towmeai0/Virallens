import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { embedTexts, generateAnswer } from '../lib/openai.js';

export const chatRouter = Router();

const chatBody = z.object({
  question: z.string().min(1).max(2000),
  documentId: z.string().optional(),
});

const TOP_K = 6;

chatRouter.post('/', async (req, res) => {
  try {
    const userId = (req as any).userId as string | undefined;
    if (!userId) return res.status(401).json({ error: 'missing user' });

    const parsed = chatBody.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'question is required' });
    }
    const { question, documentId } = parsed.data;

    // 1. Embed the question.
    const [qvec] = await embedTexts([question]);
    if (!qvec) return res.status(500).json({ error: 'embedding failed' });
    const literal = `[${qvec.map((n) => n.toFixed(6)).join(',')}]`;

    // 2. Vector search: isolate by userId, only current versions, optional doc scope.
    const rows = await prisma.$queryRaw<
      {
        id: string;
        documentId: string;
        versionId: string;
        pageNumber: number | null;
        content: string;
        similarity: number;
      }[]
    >`
      SELECT c."id", c."documentId", c."versionId", c."pageNumber", c."content",
             1 - (c."embedding" <=> ${literal}::vector) AS similarity
      FROM "Chunk" c
      JOIN "Document" d ON d."id" = c."documentId"
      WHERE c."userId" = ${userId}
        AND d."currentVersionId" = c."versionId"
        AND (${documentId ?? null}::text IS NULL OR c."documentId" = ${documentId ?? null})
      ORDER BY c."embedding" <=> ${literal}::vector
      LIMIT ${TOP_K};
    `;

    const context = rows
      .filter((r) => r.similarity > 0.2) // drop weak matches
      .map((r) => ({
        chunkId: r.id,
        documentId: r.documentId,
        versionId: r.versionId,
        pageNumber: r.pageNumber,
        content: r.content,
      }));

    // 3. If nothing relevant was found, refuse *helpfully*: name the user's
    //    documents so they know what they can ask about.
    if (context.length === 0) {
      const docs = await prisma.document.findMany({
        where: { userId },
        select: { title: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });

      const answer =
        docs.length === 0
          ? "You haven't uploaded any documents yet. Upload a PDF and I'll answer questions about it."
          : `I couldn't find anything about that in your documents, so I don't want to guess. ` +
            `I can answer questions about: ${docs.map((d) => `“${d.title}”`).join(', ')}. ` +
            `Try rephrasing your question around one of those topics, or upload a document that covers it.`;

      return res.json({ answer, citations: [], matches: [] });
    }

    // 4. Generate a grounded answer.
    const { answer, citations } = await generateAnswer(question, context);

    return res.json({
      answer,
      citations,
      matches: rows.map((r) => ({
        chunkId: r.id,
        documentId: r.documentId,
        pageNumber: r.pageNumber,
        similarity: Number(r.similarity.toFixed(4)),
      })),
    });
  } catch (err: any) {
    console.error('chat error', err);
    return res.status(500).json({ error: err?.message ?? 'chat failed' });
  }
});

/** GET /api/chat/documents — list the user's documents (for the frontend). */
chatRouter.get('/documents', async (req, res) => {
  const userId = (req as any).userId as string | undefined;
  if (!userId) return res.status(401).json({ error: 'missing user' });

  const docs = await prisma.document.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, title: true, createdAt: true, currentVersionId: true },
  });
  return res.json({ documents: docs });
});