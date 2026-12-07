/**
 * BM25 keyword ranking. Exact terms matter in this repo (tool names,
 * data-test ids, error messages), which embeddings tend to blur.
 */

const STOPWORDS = new Set(
  'a an and are as at be by for from how i in is it of on or that the this to what when where which with o os as um uma de do da dos das e em no na nos nas para por com que como qual quais se'.split(
    ' ',
  ),
);

/**
 * Lowercase word tokens. Identifiers are kept whole and also split on
 * camelCase / snake_case / kebab-case, so "screenshot_vm" matches
 * "screenshot" and "getByTestId" matches "test id".
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const word of text.match(/[\p{L}\p{N}_-]+/gu) ?? []) {
    const lower = word.toLowerCase();
    if (!STOPWORDS.has(lower) && lower.length > 1) tokens.push(lower);
    const parts = word
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .split(/[\s_-]+/)
      .map((p) => p.toLowerCase())
      .filter((p) => p.length > 1 && !STOPWORDS.has(p));
    if (parts.length > 1) tokens.push(...parts);
  }
  return tokens;
}

export class Bm25Index {
  private readonly docs: Array<Map<string, number>> = [];
  private readonly lengths: number[] = [];
  private readonly docFreq = new Map<string, number>();

  constructor(
    texts: readonly string[],
    private readonly k1 = 1.2,
    private readonly b = 0.75,
  ) {
    for (const text of texts) {
      const freq = new Map<string, number>();
      const tokens = tokenize(text);
      for (const t of tokens) freq.set(t, (freq.get(t) ?? 0) + 1);
      for (const t of freq.keys()) this.docFreq.set(t, (this.docFreq.get(t) ?? 0) + 1);
      this.docs.push(freq);
      this.lengths.push(tokens.length);
    }
  }

  /** Scores for every document (0 when no query term matches). */
  scores(query: string): number[] {
    const n = this.docs.length;
    const avgLength = this.lengths.reduce((a, b) => a + b, 0) / Math.max(n, 1);
    const terms = [...new Set(tokenize(query))];
    return this.docs.map((freq, i) => {
      let score = 0;
      for (const term of terms) {
        const tf = freq.get(term);
        if (!tf) continue;
        const df = this.docFreq.get(term) ?? 0;
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        const norm = tf + this.k1 * (1 - this.b + (this.b * this.lengths[i]!) / (avgLength || 1));
        score += idf * ((tf * (this.k1 + 1)) / norm);
      }
      return score;
    });
  }
}
