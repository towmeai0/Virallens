
export interface RawPage {
  pageNumber: number;
  text: string;
}

export interface ChunkInput {
  content: string;
  pageNumber: number | null;
  orderIndex: number;
}

const CHUNK_SIZE = 1000;
const CHUNK_OVERLAP = 150;

/**
 * Split a single page's text into overlapping chunks.
 * Tries to break on paragraph/sentence boundaries; falls back to hard cuts.
 */
function splitPage(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!normalized) return [];

  const chunks: string[] = [];
  let start = 0;

  while (start < normalized.length) {
    let end = Math.min(start + CHUNK_SIZE, normalized.length);

    if (end < normalized.length) {
      // Prefer paragraph break, then sentence, then whitespace.
      const paraBreak = normalized.lastIndexOf('\n\n', end);
      const sentenceBreak = normalized.lastIndexOf('. ', end);
      const spaceBreak = normalized.lastIndexOf(' ', end);

      if (paraBreak > start + CHUNK_SIZE * 0.5) end = paraBreak;
      else if (sentenceBreak > start + CHUNK_SIZE * 0.5) end = sentenceBreak + 1;
      else if (spaceBreak > start + CHUNK_SIZE * 0.5) end = spaceBreak;
    }

    const piece = normalized.slice(start, end).trim();
    if (piece) chunks.push(piece);

    if (end >= normalized.length) break;
    start = Math.max(end - CHUNK_OVERLAP, start + 1);
  }

  return chunks;
}

/**
 * Turn parsed pages into ordered chunks with page metadata.
 */
export function chunkPages(pages: RawPage[]): ChunkInput[] {
  const result: ChunkInput[] = [];
  let orderIndex = 0;

  for (const page of pages) {
    const pieces = splitPage(page.text);
    for (const piece of pieces) {
      result.push({
        content: piece,
        pageNumber: page.pageNumber,
        orderIndex: orderIndex++,
      });
    }
  }

  return result;
}