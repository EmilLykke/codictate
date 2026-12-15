# Term Test report

Term Test v1. Generated 2026-12-15T09:00:06.134Z.

Intervals are 95% percentile bootstraps over sentences, stratified by language (10,000 replicates, seed 42).

## Training gate

**Open.** On 194 clips both were measured on, Whisper large-v3-turbo got 61.1% of terms right and Fluid Speech Pro 50.0%.

Difference: +11.1 points, 95% interval [+5.9, +16.7].

The whole interval is above zero, so Fluid Speech Pro is clearly behind on terms and training may start.

## Models

Each row pools every pool the model was measured on. Rows with different pools are not measured on the same Samples.

| Model | Pools | Samples | Failed | Terms | Seen Terms | Unseen Terms | WER | Punctuation F1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `cohere-transcribe-2-nano-q8_0` | en-v1, en-v1-own | 122 | 0 | 70.8% (109/154) [61.8, 79.1] | 64.5% (78/121) [54.4, 74.1] | 93.9% (31/33) [84.6, 100.0] | 4.5% | 93.1% [89.6, 96.3] |
| `cohere-transcribe-2-q4_k` | en-v1, en-v1-own | 122 | 0 | 73.4% (113/154) [65.3, 81.0] | 67.8% (82/121) [58.6, 76.7] | 93.9% (31/33) [84.6, 100.0] | 3.7% | 93.0% [89.4, 96.1] |
| `edda-v0.2-q5_0` | da-v1, da-v1-own | 72 | 0 | 27.5% (22/80) [16.0, 39.7] | 26.9% (18/67) [13.9, 41.0] | 30.8% (4/13) [7.1, 60.0] | 10.2% | 87.9% [81.4, 93.1] |
| `fluid-speech-pro-q4_k` | da-v1, da-v1-own, en-v1, en-v1-own | 194 | 0 | 50.0% (117/234) [42.2, 57.8] | 44.7% (84/188) [36.9, 52.9] | 71.7% (33/46) [56.4, 85.0] | 8.9% | 94.0% [91.2, 96.6] |
| `large-v3-turbo-q5_0` | da-v1, da-v1-own, en-v1, en-v1-own | 194 | 0 | 61.1% (143/234) [53.4, 68.7] | 55.3% (104/188) [47.3, 63.5] | 84.8% (39/46) [71.7, 95.5] | 6.4% | 94.5% [92.1, 96.7] |
| `parakeet-tdt-0.6b-v3` | da-v1, da-v1-own, en-v1, en-v1-own | 194 | 0 | 50.4% (118/234) [42.8, 58.0] | 44.7% (84/188) [37.1, 52.7] | 73.9% (34/46) [58.6, 87.0] | 9.7% | 92.6% [89.6, 95.4] |

## Pool `da-v1`

| Model | Samples | Failed | Terms | Seen Terms | Unseen Terms | WER | Punctuation F1 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `edda-v0.2-q5_0` | 57 | 0 | 28.6% (18/63) [17.5, 39.7] | 27.5% (14/51) [14.9, 40.8] | 33.3% (4/12) [8.3, 62.5] | 9.9% | 86.6% [79.5, 92.3] |
| `fluid-speech-pro-q4_k` | 57 | 0 | 30.2% (19/63) [19.4, 41.7] | 23.5% (12/51) [12.7, 35.4] | 58.3% (7/12) [28.6, 87.5] | 13.7% | 95.1% [90.3, 98.8] |
| `large-v3-turbo-q5_0` | 57 | 0 | 57.1% (36/63) [43.8, 70.0] | 51.0% (26/51) [36.5, 66.0] | 83.3% (10/12) [60.0, 100.0] | 7.9% | 93.9% [89.1, 97.8] |
| `parakeet-tdt-0.6b-v3` | 57 | 0 | 28.6% (18/63) [17.7, 40.3] | 23.5% (12/51) [12.5, 35.6] | 50.0% (6/12) [20.0, 80.0] | 15.2% | 91.0% [85.1, 95.9] |

## Pool `da-v1-own`

| Model | Samples | Failed | Terms | Seen Terms | Unseen Terms | WER | Punctuation F1 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `edda-v0.2-q5_0` | 15 | 0 | 23.5% (4/17) [0.0, 47.4] | 25.0% (4/16) [0.0, 50.0] | 0.0% (0/1) [0.0, 0.0] | 11.7% | 92.7% [80.0, 100.0] |
| `fluid-speech-pro-q4_k` | 15 | 0 | 5.9% (1/17) [0.0, 18.8] | 6.3% (1/16) [0.0, 21.4] | 0.0% (0/1) [0.0, 0.0] | 17.0% | 90.3% [76.9, 100.0] |
| `large-v3-turbo-q5_0` | 15 | 0 | 23.5% (4/17) [5.6, 46.7] | 25.0% (4/16) [5.9, 50.0] | 0.0% (0/1) [0.0, 0.0] | 15.8% | 97.1% [90.9, 100.0] |
| `parakeet-tdt-0.6b-v3` | 15 | 0 | 5.9% (1/17) [0.0, 18.8] | 6.3% (1/16) [0.0, 21.4] | 0.0% (0/1) [0.0, 0.0] | 22.8% | 93.8% [81.3, 100.0] |

## Pool `en-v1`

| Model | Samples | Failed | Terms | Seen Terms | Unseen Terms | WER | Punctuation F1 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `cohere-transcribe-2-nano-q8_0` | 107 | 0 | 72.4% (92/127) [64.2, 80.0] | 67.0% (67/100) [57.4, 76.0] | 92.6% (25/27) [81.0, 100.0] | 3.6% | 93.1% [89.3, 96.5] |
| `cohere-transcribe-2-q4_k` | 107 | 0 | 74.0% (94/127) [66.1, 81.3] | 69.0% (69/100) [60.0, 77.6] | 92.6% (25/27) [81.0, 100.0] | 3.2% | 92.3% [88.4, 95.7] |
| `fluid-speech-pro-q4_k` | 107 | 0 | 64.6% (82/127) [55.6, 73.0] | 61.0% (61/100) [51.1, 70.5] | 77.8% (21/27) [60.7, 92.3] | 5.3% | 93.6% [89.8, 96.9] |
| `large-v3-turbo-q5_0` | 107 | 0 | 68.5% (87/127) [59.8, 76.5] | 64.0% (64/100) [54.3, 73.2] | 85.2% (23/27) [70.0, 96.7] | 4.1% | 94.7% [91.4, 97.6] |
| `parakeet-tdt-0.6b-v3` | 107 | 0 | 66.9% (85/127) [58.3, 75.0] | 63.0% (63/100) [53.5, 72.1] | 81.5% (22/27) [65.2, 95.5] | 5.2% | 93.2% [89.4, 96.7] |

## Pool `en-v1-own`

| Model | Samples | Failed | Terms | Seen Terms | Unseen Terms | WER | Punctuation F1 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `cohere-transcribe-2-nano-q8_0` | 15 | 0 | 63.0% (17/27) [39.1, 81.3] | 52.4% (11/21) [30.4, 72.7] | 100.0% (6/6) [100.0, 100.0] | 11.6% | 92.9% [82.8, 100.0] |
| `cohere-transcribe-2-q4_k` | 15 | 0 | 70.4% (19/27) [47.8, 87.5] | 61.9% (13/21) [38.9, 82.6] | 100.0% (6/6) [100.0, 100.0] | 8.3% | 100.0% [100.0, 100.0] |
| `fluid-speech-pro-q4_k` | 15 | 0 | 55.6% (15/27) [28.6, 76.0] | 47.6% (10/21) [23.8, 70.0] | 83.3% (5/6) [35.3, 100.0] | 9.9% | 96.6% [88.9, 100.0] |
| `large-v3-turbo-q5_0` | 15 | 0 | 59.3% (16/27) [37.0, 76.7] | 47.6% (10/21) [27.8, 66.7] | 100.0% (6/6) [100.0, 100.0] | 10.5% | 93.8% [84.6, 100.0] |
| `parakeet-tdt-0.6b-v3` | 15 | 0 | 51.9% (14/27) [25.0, 73.0] | 38.1% (8/21) [15.0, 60.9] | 100.0% (6/6) [100.0, 100.0] | 10.5% | 93.3% [83.3, 100.0] |

## How to read this

- Terms: the share of term occurrences the transcript spells and cases exactly. Cells show the share, hits over occurrences, and the interval.
- Seen Terms may appear in training data for a model trained to spell terms. Unseen Terms never do, so they show whether a model learned to spell terms in general.
- WER is measured on normalised text (lowercase, no punctuation), as in every other benchmark.
- Punctuation F1 counts commas, periods, question marks and exclamation marks on words both texts share.
- Warmups are never scored. Failed and timed-out Samples are counted under Failed and left out of every score.
