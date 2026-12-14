/**
 * Term accuracy: how many of a Term Test sentence's term occurrences a transcript
 * spells exactly right.
 *
 * Exact means spelling and casing: "Open AI" is not "OpenAI", "github" is not
 * "GitHub". Only two things are forgiven, because neither is a spelling choice the
 * model made: Unicode normalisation (both texts go through NFC, and the typographic
 * apostrophe folds to `'`), and the width of the whitespace inside a multi-word term
 * ("Wispr  Flow" counts as "Wispr Flow").
 *
 * A term is found only on word boundaries: the character before it is the start of
 * the text or not a letter or digit, and so is the character after it - optionally
 * after a possessive or genitive `s` / `'s`, so "OpenAI's" and Danish "GitHubs" both
 * count as "OpenAI" and "GitHub". Longer terms are matched first and their spans
 * masked, so "Wispr Flow" does not also count as a "Wispr".
 *
 * Extra terms the transcript has but the reference does not are not penalised: per
 * term, hits = min(expected, found).
 */

export interface TermResult {
  term: string;
  /** How many times the reference holds the term (its entries in `terms`). */
  expected: number;
  /** How many times the transcript holds it, after longer terms are masked. */
  found: number;
  hits: number;
}

export interface TermScore {
  occurrences: number;
  hits: number;
  /** One entry per distinct term, in first-appearance order of `terms`. */
  perTerm: TermResult[];
}

export interface TermCounts {
  occurrences: number;
  hits: number;
}

export interface SeenSplit {
  all: TermCounts;
  seen: TermCounts;
  unseen: TermCounts;
}

/** Stands in for a matched span. Not a letter, digit or whitespace, so masking never creates or bridges a match. */
const MASK = "\u0000";

function normalizeText(text: string): string {
  return text.normalize("NFC").replace(/’/g, "'");
}

function normalizeTerm(term: string): string {
  return normalizeText(term).trim().replace(/\s+/g, " ");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termPattern(term: string): RegExp {
  const body = term.split(" ").map(escapeRegExp).join("\\s+");
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${body}(?:'s|s)?(?![\\p{L}\\p{N}])`,
    "gu",
  );
}

/**
 * Scores one transcript against its sentence's terms. `terms` holds one entry per
 * occurrence in the reference, so a term the reference says twice appears twice.
 */
export function scoreTerms(hypothesis: string, terms: string[]): TermScore {
  const expected = new Map<string, number>();
  for (const raw of terms) {
    const term = normalizeTerm(raw);
    if (term === "") continue;
    expected.set(term, (expected.get(term) ?? 0) + 1);
  }

  const longestFirst = [...expected.keys()].sort((a, b) =>
    b.length !== a.length ? b.length - a.length : a < b ? -1 : a > b ? 1 : 0,
  );

  let text = normalizeText(hypothesis);
  const found = new Map<string, number>();
  for (const term of longestFirst) {
    let count = 0;
    text = text.replace(termPattern(term), (match) => {
      count++;
      return MASK.repeat(match.length);
    });
    found.set(term, count);
  }

  const perTerm: TermResult[] = [];
  let occurrences = 0;
  let hits = 0;
  for (const [term, exp] of expected) {
    const f = found.get(term) ?? 0;
    const h = Math.min(exp, f);
    perTerm.push({ term, expected: exp, found: f, hits: h });
    occurrences += exp;
    hits += h;
  }
  return { occurrences, hits, perTerm };
}

/** Splits a score into all / Seen / Unseen term counts. Accuracy is hits / occurrences of each. */
export function splitBySeen(
  score: TermScore,
  isUnseen: (term: string) => boolean,
): SeenSplit {
  const all: TermCounts = { occurrences: 0, hits: 0 };
  const seen: TermCounts = { occurrences: 0, hits: 0 };
  const unseen: TermCounts = { occurrences: 0, hits: 0 };
  for (const t of score.perTerm) {
    const bucket = isUnseen(t.term) ? unseen : seen;
    bucket.occurrences += t.expected;
    bucket.hits += t.hits;
    all.occurrences += t.expected;
    all.hits += t.hits;
  }
  return { all, seen, unseen };
}
