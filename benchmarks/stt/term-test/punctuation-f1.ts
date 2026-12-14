import { normalizeForWer } from "../normalize";

/**
 * Punctuation F1: does the transcript put the same sentence marks after the same
 * words as the reference?
 *
 * Both texts split on whitespace into words. A word's core is its WER-normalised
 * form; a token whose core is empty (a lone "," or "?") belongs to the word before
 * it. A word's class is the last of `, . ? !` in the run of non-letter, non-digit
 * characters it ends with; every other mark (quotes, brackets, `:` `;` `…`) is
 * ignored, so `"done."` is `.` and `wait:` has no class.
 *
 * The cores are aligned with the same edit distance as WER, and only pairs whose
 * cores are equal count - a substituted, inserted or deleted word says nothing
 * about punctuation. Over those pairs: same mark is a true positive, a mark only
 * in the reference a false negative, a mark only in the transcript a false
 * positive, and two different marks both.
 */

export interface AlignedPair {
  ref: number | null;
  hyp: number | null;
}

export interface PunctuationCounts {
  tp: number;
  fp: number;
  fn: number;
}

export interface PrecisionRecallF1 {
  precision: number | null;
  recall: number | null;
  f1: number | null;
}

type Op = "match" | "sub" | "del" | "ins";

/**
 * Levenshtein alignment of two word sequences, as index pairs in order. A match or
 * substitution pairs both; a deletion has `hyp: null`, an insertion `ref: null`.
 * Ties break sub, then del, then ins - the order `stt/wer.ts` counts errors in.
 */
export function alignWords(ref: string[], hyp: string[]): AlignedPair[] {
  const n = ref.length;
  const m = hyp.length;
  const cost: number[][] = [];
  const op: Op[][] = [];
  for (let i = 0; i <= n; i++) {
    cost[i] = new Array<number>(m + 1).fill(0);
    op[i] = new Array<Op>(m + 1).fill("match");
  }
  for (let i = 1; i <= n; i++) {
    cost[i][0] = i;
    op[i][0] = "del";
  }
  for (let j = 1; j <= m; j++) {
    cost[0][j] = j;
    op[0][j] = "ins";
  }

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (ref[i - 1] === hyp[j - 1]) {
        cost[i][j] = cost[i - 1][j - 1];
        op[i][j] = "match";
        continue;
      }
      const sub = cost[i - 1][j - 1] + 1;
      const del = cost[i - 1][j] + 1;
      const ins = cost[i][j - 1] + 1;
      if (sub <= del && sub <= ins) {
        cost[i][j] = sub;
        op[i][j] = "sub";
      } else if (del <= ins) {
        cost[i][j] = del;
        op[i][j] = "del";
      } else {
        cost[i][j] = ins;
        op[i][j] = "ins";
      }
    }
  }

  const pairs: AlignedPair[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const o = op[i][j];
    if (o === "match" || o === "sub") {
      pairs.push({ ref: i - 1, hyp: j - 1 });
      i--;
      j--;
    } else if (o === "del") {
      pairs.push({ ref: i - 1, hyp: null });
      i--;
    } else {
      pairs.push({ ref: null, hyp: j - 1 });
      j--;
    }
  }
  return pairs.reverse();
}

const MARKS = new Set([",", ".", "?", "!"]);

interface Word {
  core: string;
  mark: string | null;
}

function trailingMark(raw: string): string | null {
  for (let k = raw.length - 1; k >= 0; k--) {
    const ch = raw[k];
    if (/[\p{L}\p{N}]/u.test(ch)) return null;
    if (MARKS.has(ch)) return ch;
  }
  return null;
}

function punctuatedWords(text: string): Word[] {
  const raws: { core: string; raw: string }[] = [];
  for (const token of text.split(/\s+/)) {
    if (token === "") continue;
    const core = normalizeForWer(token);
    if (core === "") {
      // A token with nothing to align joins the word before it; one before any word has nowhere to go.
      if (raws.length > 0) raws[raws.length - 1].raw += token;
      continue;
    }
    raws.push({ core, raw: token });
  }
  return raws.map(({ core, raw }) => ({ core, mark: trailingMark(raw) }));
}

export function punctuationCounts(ref: string, hyp: string): PunctuationCounts {
  const refWords = punctuatedWords(ref);
  const hypWords = punctuatedWords(hyp);
  const counts: PunctuationCounts = { tp: 0, fp: 0, fn: 0 };
  const pairs = alignWords(
    refWords.map((w) => w.core),
    hypWords.map((w) => w.core),
  );
  for (const pair of pairs) {
    if (pair.ref === null || pair.hyp === null) continue;
    const r = refWords[pair.ref];
    const h = hypWords[pair.hyp];
    if (r.core !== h.core) continue;
    if (r.mark !== null && r.mark === h.mark) {
      counts.tp++;
      continue;
    }
    if (r.mark !== null) counts.fn++;
    if (h.mark !== null) counts.fp++;
  }
  return counts;
}

/**
 * Micro precision, recall and F1 over summed counts. Each is null when its
 * denominator is zero. F1 is 2tp / (2tp + fp + fn), so it is defined (as 0) when
 * the transcript adds marks to a reference without any.
 */
export function prf(c: PunctuationCounts): PrecisionRecallF1 {
  const precision = c.tp + c.fp === 0 ? null : c.tp / (c.tp + c.fp);
  const recall = c.tp + c.fn === 0 ? null : c.tp / (c.tp + c.fn);
  const f1Denominator = 2 * c.tp + c.fp + c.fn;
  const f1 = f1Denominator === 0 ? null : (2 * c.tp) / f1Denominator;
  return { precision, recall, f1 };
}
