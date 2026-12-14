/**
 * The Seen / Unseen split of the Term Test's terms.
 *
 * An Unseen Term never appears in any training data, so it measures whether a model
 * learned to spell terms in general rather than a fixed list. The draw is seeded and
 * stratified, and its result is committed in `terms.json`; the test redraws it to prove
 * the committed list is the draw and not a hand-picked one.
 */

import { seededShuffle } from "../../scripts/build-manifests";
import { TERM_STRATA, type TermTestTerm } from "./dataset";

/**
 * Codicstack's own product names. Always Seen: a model trained for Codictate is meant to
 * know them, so they can never measure generalisation. Spelled as the glossary spells
 * them (`hviske` and `ekko` lowercase, `Codicstack` not `CodicStack`).
 */
export const OWN_PRODUCT_NAMES: readonly string[] = [
  "Repodo",
  "Codictate",
  "Codiclens",
  "Codicstack",
  "CodicOS",
  "Koffeelab",
  "Postflare",
  "Edda",
  "hviske",
  "ekko",
];

/**
 * Draw the Unseen Terms.
 *
 * Per stratum, in `TERM_STRATA` order: take the eligible terms (not `forcedSeen`, not an
 * own product name, not in the `own` stratum), sort them, shuffle with
 * `seededShuffle(seed + strataIndex)`, and keep the first `round(n * fraction)`, at least
 * one when the stratum has two or more eligible terms. Returned in stratum order, each
 * stratum's terms sorted, so the committed list reads stably.
 */
export function drawUnseenTerms(
  terms: readonly TermTestTerm[],
  seed: number,
  fraction: number,
): string[] {
  if (!(fraction >= 0 && fraction <= 1)) {
    throw new Error(`Unseen fraction must be within [0, 1], got ${fraction}`);
  }
  const own = new Set(OWN_PRODUCT_NAMES);
  const unseen: string[] = [];
  TERM_STRATA.forEach((stratum, strataIndex) => {
    if (stratum === "own") return;
    const eligible = terms
      .filter((t) => t.stratum === stratum && !t.forcedSeen && !own.has(t.term))
      .map((t) => t.term)
      .sort(compareCodeUnits);
    const n = eligible.length;
    let k = Math.round(n * fraction);
    if (n >= 2 && k < 1) k = 1;
    const drawn = seededShuffle(eligible, seed + strataIndex).slice(0, k);
    unseen.push(...drawn.sort(compareCodeUnits));
  });
  return unseen;
}

/** Locale-independent ordering, so the draw is the same on every machine. */
function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
