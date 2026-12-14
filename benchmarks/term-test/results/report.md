# Term Test report

Term Test v1. Generated 2026-12-14T12:31:00.725Z.

Intervals are 95% percentile bootstraps over sentences, stratified by language (10,000 replicates, seed 42).

## Training gate

**Open.** On 164 clips both were measured on, Whisper large-v3-turbo got 64.7% of terms right and Fluid Speech Pro 53.2%.

Difference: +11.6 points, 95% interval [+6.1, +17.2].

The whole interval is above zero, so Fluid Speech Pro is clearly behind on terms and training may start.

## Models

Each row pools every pool the model was measured on. Rows with different pools are not measured on the same Samples.

| Model | Pools | Samples | Failed | Terms | Seen Terms | Unseen Terms | WER | Punctuation F1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `cohere-transcribe-2-nano-q8_0` | en-v1 | 107 | 0 | 72.4% (92/127) [64.2, 80.0] | 67.0% (67/100) [57.4, 76.0] | 92.6% (25/27) [81.0, 100.0] | 3.6% | 93.1% [89.3, 96.5] |
| `cohere-transcribe-2-q4_k` | en-v1 | 107 | 0 | 74.0% (94/127) [66.1, 81.3] | 69.0% (69/100) [60.0, 77.6] | 92.6% (25/27) [81.0, 100.0] | 3.2% | 92.3% [88.4, 95.7] |
| `edda-v0.2-q5_0` | da-v1 | 57 | 0 | 28.6% (18/63) [17.5, 39.7] | 27.5% (14/51) [14.9, 40.8] | 33.3% (4/12) [8.3, 62.5] | 9.9% | 86.6% [79.5, 92.3] |
| `fluid-speech-pro-q4_k` | da-v1, en-v1 | 164 | 0 | 53.2% (101/190) [45.8, 60.3] | 48.3% (73/151) [40.6, 56.1] | 71.8% (28/39) [56.1, 85.7] | 8.1% | 94.1% [91.2, 96.7] |
| `large-v3-turbo-q5_0` | da-v1, en-v1 | 164 | 0 | 64.7% (123/190) [57.4, 71.7] | 59.6% (90/151) [51.4, 67.7] | 84.6% (33/39) [72.2, 95.0] | 5.3% | 94.4% [91.7, 96.7] |
| `parakeet-tdt-0.6b-v3` | da-v1, en-v1 | 164 | 0 | 54.2% (103/190) [47.3, 61.1] | 49.7% (75/151) [42.1, 57.2] | 71.8% (28/39) [56.3, 85.4] | 8.5% | 92.5% [89.3, 95.4] |

## Pool `da-v1`

| Model | Samples | Failed | Terms | Seen Terms | Unseen Terms | WER | Punctuation F1 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `edda-v0.2-q5_0` | 57 | 0 | 28.6% (18/63) [17.5, 39.7] | 27.5% (14/51) [14.9, 40.8] | 33.3% (4/12) [8.3, 62.5] | 9.9% | 86.6% [79.5, 92.3] |
| `fluid-speech-pro-q4_k` | 57 | 0 | 30.2% (19/63) [19.4, 41.7] | 23.5% (12/51) [12.7, 35.4] | 58.3% (7/12) [28.6, 87.5] | 13.7% | 95.1% [90.3, 98.8] |
| `large-v3-turbo-q5_0` | 57 | 0 | 57.1% (36/63) [43.8, 70.0] | 51.0% (26/51) [36.5, 66.0] | 83.3% (10/12) [60.0, 100.0] | 7.9% | 93.9% [89.1, 97.8] |
| `parakeet-tdt-0.6b-v3` | 57 | 0 | 28.6% (18/63) [17.7, 40.3] | 23.5% (12/51) [12.5, 35.6] | 50.0% (6/12) [20.0, 80.0] | 15.2% | 91.0% [85.1, 95.9] |

## Pool `en-v1`

| Model | Samples | Failed | Terms | Seen Terms | Unseen Terms | WER | Punctuation F1 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `cohere-transcribe-2-nano-q8_0` | 107 | 0 | 72.4% (92/127) [64.2, 80.0] | 67.0% (67/100) [57.4, 76.0] | 92.6% (25/27) [81.0, 100.0] | 3.6% | 93.1% [89.3, 96.5] |
| `cohere-transcribe-2-q4_k` | 107 | 0 | 74.0% (94/127) [66.1, 81.3] | 69.0% (69/100) [60.0, 77.6] | 92.6% (25/27) [81.0, 100.0] | 3.2% | 92.3% [88.4, 95.7] |
| `fluid-speech-pro-q4_k` | 107 | 0 | 64.6% (82/127) [55.6, 73.0] | 61.0% (61/100) [51.1, 70.5] | 77.8% (21/27) [60.7, 92.3] | 5.3% | 93.6% [89.8, 96.9] |
| `large-v3-turbo-q5_0` | 107 | 0 | 68.5% (87/127) [59.8, 76.5] | 64.0% (64/100) [54.3, 73.2] | 85.2% (23/27) [70.0, 96.7] | 4.1% | 94.7% [91.4, 97.6] |
| `parakeet-tdt-0.6b-v3` | 107 | 0 | 66.9% (85/127) [58.3, 75.0] | 63.0% (63/100) [53.5, 72.1] | 81.5% (22/27) [65.2, 95.5] | 5.2% | 93.2% [89.4, 96.7] |

## How to read this

- Terms: the share of term occurrences the transcript spells and cases exactly. Cells show the share, hits over occurrences, and the interval.
- Seen Terms may appear in training data for a model trained to spell terms. Unseen Terms never do, so they show whether a model learned to spell terms in general.
- WER is measured on normalised text (lowercase, no punctuation), as in every other benchmark.
- Punctuation F1 counts commas, periods, question marks and exclamation marks on words both texts share.
- Warmups are never scored. Failed and timed-out Samples are counted under Failed and left out of every score.
