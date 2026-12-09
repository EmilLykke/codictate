# STT Benchmark Report

**Description:** Parakeet V3 at q5_k, q6_k, q8_0 and f16 and Fluid Speech Pro at q8_0 and f32, on parakeet.cpp, on every clip of all five datasets, to see whether a larger GGUF than q4_k buys accuracy and what it costs in speed and memory

- **Date:** 2026-12-08T20:54:49.595Z
- **Hardware:** Apple M4 Max / 36 GB / macOS 27.2.1
- **Pooled unique scored clips per dataset:** 2936
- **Sample selection:** `--to 5000` (topped every dataset up to depth 5000)
- **Warmup utterances:** 3
- **ASR Harness:** crispasr
- **Combinations tested:** 6

> Response times are not measured the same way for both products: Codictate is timed at the direct adapter call boundary, Wispr Flow is timed from the UI-observed paste.

Accuracy and speed are **pooled**: `sum(errors) / sum(references)` and `sum(response time) / sum(audio)`. An unweighted mean of per-dataset rates is a different number and is never published. Leaves with no denominator are skipped, never counted as zero.

Speed comes from `speedV2` - the provenance-filtered v2 measurement - and a leaf that has none is shown as `(legacy)`, from `meanRTF`. The two are different measurements (`meanRTF` is session wall clock over audio, over every scored Sample) and neither ever stands in for the other.

## Summary

| Model | Disk | Min Peak RSS | Avg Peak RSS | Max Peak RSS | Transcribe Time / sec Audio | Pooled Overall | Pooled English | Pooled Multilingual | English (clean) | English (noisy) | Spanish | Danish | Hungarian | Pooled Char Accuracy | Failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Fluid Speech Pro F32 full | 2.4 GB | **98 MB** | **108 MB** | **144 MB** | 9 ms | **93.4%** | 95.7% | **89.4%** | **96.7%** | 94.7% | **96.8%** | **84.1%** | **85.5%** | **95.8%** | 0 |
| Fluid Speech Pro Q8 q8_0 | 897 MB | **98 MB** | **108 MB** | **144 MB** | **9 ms** | 93.4% | **95.7%** | 89.3% | 96.7% | **94.7%** | 96.7% | 84.0% | 85.5% | 95.8% | 0 |
| Parakeet V3 F16 full | 1.4 GB | **98 MB** | **108 MB** | 145 MB | 9 ms | 92.7% | 95.6% | 87.5% | 96.6% | 94.6% | 96.2% | 81.4% | 82.7% | 94.8% | 0 |
| Parakeet V3 Q5 full | **707 MB** | **98 MB** | **108 MB** | **144 MB** | 10 ms | 92.6% | 95.6% | 87.4% | 96.6% | 94.6% | 96.3% | 81.2% | 82.4% | 94.8% | 0 |
| Parakeet V3 Q6 full | 775 MB | **98 MB** | **108 MB** | **144 MB** | 9 ms | 92.7% | 95.6% | 87.5% | 96.6% | 94.6% | 96.2% | 81.5% | 82.6% | 94.8% | 0 |
| Parakeet V3 Q8 q8_0 | 897 MB | **98 MB** | **108 MB** | **144 MB** | 9 ms | 92.7% | 95.6% | 87.5% | 96.6% | 94.7% | 96.3% | 81.4% | 82.7% | 94.8% | 0 |

## Ratings (1-10)

| Model | Speed | Accuracy | Languages |
| --- | --- | --- | --- |
| Fluid Speech Pro F32 full | 10 | 10 | 8 |
| Fluid Speech Pro Q8 q8_0 | 10 | 10 | 8 |
| Parakeet V3 F16 full | 10 | 10 | 8 |
| Parakeet V3 Q5 full | 10 | 10 | 8 |
| Parakeet V3 Q6 full | 10 | 10 | 8 |
| Parakeet V3 Q8 q8_0 | 10 | 10 | 8 |

## Charts (All Models)

![Accuracy Comparison](accuracy-comparison.png)

![Speed Comparison](speed-comparison.png)

![Average Accuracy](accuracy-averages.png)

![Character Accuracy](cer-comparison.png)

## Accuracy by Condition

### English (clean)

| Model | Accuracy (%) |
| --- | --- |
| Fluid Speech Pro F32 full | 96.7% |
| Fluid Speech Pro Q8 q8_0 | 96.7% |
| Parakeet V3 F16 full | 96.6% |
| Parakeet V3 Q5 full | 96.6% |
| Parakeet V3 Q6 full | 96.6% |
| Parakeet V3 Q8 q8_0 | 96.6% |

### English (noisy)

| Model | Accuracy (%) |
| --- | --- |
| Fluid Speech Pro F32 full | 94.7% |
| Fluid Speech Pro Q8 q8_0 | 94.7% |
| Parakeet V3 F16 full | 94.6% |
| Parakeet V3 Q5 full | 94.6% |
| Parakeet V3 Q6 full | 94.6% |
| Parakeet V3 Q8 q8_0 | 94.7% |

### Spanish

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Fluid Speech Pro F32 full | 96.8% | 98.0% |
| Fluid Speech Pro Q8 q8_0 | 96.7% | 98.0% |
| Parakeet V3 F16 full | 96.2% | 97.6% |
| Parakeet V3 Q5 full | 96.3% | 97.7% |
| Parakeet V3 Q6 full | 96.2% | 97.6% |
| Parakeet V3 Q8 q8_0 | 96.3% | 97.7% |

### Danish

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Fluid Speech Pro F32 full | 84.1% | 93.6% |
| Fluid Speech Pro Q8 q8_0 | 84.0% | 93.6% |
| Parakeet V3 F16 full | 81.4% | 92.2% |
| Parakeet V3 Q5 full | 81.2% | 92.2% |
| Parakeet V3 Q6 full | 81.5% | 92.2% |
| Parakeet V3 Q8 q8_0 | 81.4% | 92.2% |

### Hungarian

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Fluid Speech Pro F32 full | 85.5% | 95.6% |
| Fluid Speech Pro Q8 q8_0 | 85.5% | 95.6% |
| Parakeet V3 F16 full | 82.7% | 94.3% |
| Parakeet V3 Q5 full | 82.4% | 94.2% |
| Parakeet V3 Q6 full | 82.6% | 94.2% |
| Parakeet V3 Q8 q8_0 | 82.7% | 94.3% |

## Speed by Condition

### English (clean)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro F32 full | 9 ms |
| Fluid Speech Pro Q8 q8_0 | 9 ms |
| Parakeet V3 F16 full | 9 ms |
| Parakeet V3 Q5 full | 12 ms |
| Parakeet V3 Q6 full | 10 ms |
| Parakeet V3 Q8 q8_0 | 9 ms |

### English (noisy)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro F32 full | 10 ms |
| Fluid Speech Pro Q8 q8_0 | 9 ms |
| Parakeet V3 F16 full | 10 ms |
| Parakeet V3 Q5 full | 10 ms |
| Parakeet V3 Q6 full | 10 ms |
| Parakeet V3 Q8 q8_0 | 9 ms |

### Spanish

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro F32 full | 8 ms |
| Fluid Speech Pro Q8 q8_0 | 8 ms |
| Parakeet V3 F16 full | 8 ms |
| Parakeet V3 Q5 full | 8 ms |
| Parakeet V3 Q6 full | 8 ms |
| Parakeet V3 Q8 q8_0 | 8 ms |

### Danish

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro F32 full | 8 ms |
| Fluid Speech Pro Q8 q8_0 | 8 ms |
| Parakeet V3 F16 full | 8 ms |
| Parakeet V3 Q5 full | 9 ms |
| Parakeet V3 Q6 full | 8 ms |
| Parakeet V3 Q8 q8_0 | 8 ms |

### Hungarian

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Fluid Speech Pro F32 full | 9 ms |
| Fluid Speech Pro Q8 q8_0 | 8 ms |
| Parakeet V3 F16 full | 8 ms |
| Parakeet V3 Q5 full | 9 ms |
| Parakeet V3 Q6 full | 8 ms |
| Parakeet V3 Q8 q8_0 | 8 ms |
