# STT Benchmark Report

**Description:** Parakeet V3 re-measured on parakeet.cpp (q4_k GGUF on Metal) after its move off FluidAudio, and Fluid Speech Pro measured for the first time, on every clip of all five datasets

- **Date:** 2026-12-08T15:00:47.365Z
- **Hardware:** Apple M4 Max / 36 GB / macOS 27.2.1
- **Pooled unique scored clips per dataset:** 2936
- **Sample selection:** `--to 5000` (topped every dataset up to depth 5000)
- **Warmup utterances:** 3
- **ASR Harness:** crispasr
- **Combinations tested:** 2

> Response times are not measured the same way for both products: Codictate is timed at the direct adapter call boundary, Wispr Flow is timed from the UI-observed paste.

Accuracy and speed are **pooled**: `sum(errors) / sum(references)` and `sum(response time) / sum(audio)`. An unweighted mean of per-dataset rates is a different number and is never published. Leaves with no denominator are skipped, never counted as zero.

Speed comes from `speedV2` - the provenance-filtered v2 measurement - and a leaf that has none is shown as `(legacy)`, from `meanRTF`. The two are different measurements (`meanRTF` is session wall clock over audio, over every scored Sample) and neither ever stands in for the other.

## Summary

| Model | Disk | Min Peak RSS | Avg Peak RSS | Max Peak RSS | Transcribe Time / sec Audio | Pooled Overall | Pooled English | Pooled Multilingual | English (clean) | English (noisy) | Spanish | Danish | Hungarian | Pooled Char Accuracy | Failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Fluid Speech Pro full | **644 MB** | **98 MB** | **108 MB** | **144 MB** | **9 ms** | **93.2%** | **95.6%** | **88.8%** | **96.7%** | **94.6%** | **96.8%** | **82.9%** | **84.9%** | **95.6%** | 0 |
| Parakeet V3 full | **644 MB** | **98 MB** | **108 MB** | **144 MB** | 9 ms | 92.5% | 95.5% | 87.1% | 96.5% | 94.5% | 96.3% | 80.4% | 82.4% | 94.7% | 0 |

## Ratings (1-10)

| Model | Speed | Accuracy | Languages |
| --- | --- | --- | --- |
| Fluid Speech Pro full | 10 | 10 | 8 |
| Parakeet V3 full | 10 | 9 | 8 |

## Charts (All Models)

![Accuracy Comparison](accuracy-comparison.png)

![Speed Comparison](speed-comparison.png)

![Average Accuracy](accuracy-averages.png)

![Character Accuracy](cer-comparison.png)

## Accuracy by Condition

### English (clean)

| Model | Accuracy (%) |
| --- | --- |
| Fluid Speech Pro full | 96.7% |
| Parakeet V3 full | 96.5% |

### English (noisy)

| Model | Accuracy (%) |
| --- | --- |
| Fluid Speech Pro full | 94.6% |
| Parakeet V3 full | 94.5% |

### Spanish

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Fluid Speech Pro full | 96.8% | 98.0% |
| Parakeet V3 full | 96.3% | 97.7% |

### Danish

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Fluid Speech Pro full | 82.9% | 93.1% |
| Parakeet V3 full | 80.4% | 91.8% |

### Hungarian

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Fluid Speech Pro full | 84.9% | 95.4% |
| Parakeet V3 full | 82.4% | 94.2% |

## Speed by Condition

### English (clean)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro full | 10 ms |
| Parakeet V3 full | 10 ms |

### English (noisy)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro full | 10 ms |
| Parakeet V3 full | 10 ms |

### Spanish

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro full | 8 ms |
| Parakeet V3 full | 9 ms |

### Danish

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro full | 8 ms |
| Parakeet V3 full | 9 ms |

### Hungarian

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro full | 8 ms |
| Parakeet V3 full | 9 ms |
