# STT Benchmark Report

**Description:** The other six Cohere Transcribe 2 Quantizations (q8_0, q6_k, q5_k, q5_0, q4_k-down-q5_k and f16) on every clip of LibriSpeech test-clean and test-other and FLEURS Spanish. Cohere Transcribe does not speak Danish or Hungarian, so those two are not measured

- **Date:** 2026-12-09T02:33:01.773Z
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

| Model | Disk | Min Peak RSS | Avg Peak RSS | Max Peak RSS | Transcribe Time / sec Audio | Pooled Overall | Pooled English | Pooled Multilingual | English (clean) | English (noisy) | Spanish | Pooled Char Accuracy | Failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cohere Transcribe 2 F16 full | 4.1 GB | 4.4 GB | 4.4 GB | 4.5 GB | 100 ms | 97.3% | 97.2% | 97.6% | 97.9% | 96.6% | 97.6% | 98.4% | 0 |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | **1.3 GB** | **1.5 GB** | **1.6 GB** | **1.6 GB** | **54 ms** | 97.3% | 97.2% | **97.7%** | 97.9% | 96.5% | **97.7%** | **98.4%** | 0 |
| Cohere Transcribe 2 Q5_0 q5_0 | 1.4 GB | 1.7 GB | 1.8 GB | 1.8 GB | 58 ms | 97.3% | 97.2% | 97.6% | **97.9%** | 96.5% | 97.6% | 98.4% | 0 |
| Cohere Transcribe 2 Q5_K full | 1.4 GB | 1.7 GB | 1.8 GB | 1.8 GB | 59 ms | 97.3% | 97.2% | 97.6% | 97.9% | 96.6% | 97.6% | **98.4%** | 0 |
| Cohere Transcribe 2 Q6_K full | 1.7 GB | 2.0 GB | 2.0 GB | 2.1 GB | 62 ms | 97.3% | 97.2% | 97.6% | 97.8% | **96.6%** | 97.6% | **98.4%** | 0 |
| Cohere Transcribe 2 Q8_0 q8_0 | 2.2 GB | 2.5 GB | 2.5 GB | 2.6 GB | 70 ms | **97.3%** | **97.2%** | 97.6% | 97.9% | **96.6%** | 97.6% | 98.4% | 0 |

## Ratings (1-10)

| Model | Speed | Accuracy | Languages |
| --- | --- | --- | --- |
| Cohere Transcribe 2 F16 full | 7 | 10 | 6 |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 9 | 10 | 6 |
| Cohere Transcribe 2 Q5_0 q5_0 | 8 | 10 | 6 |
| Cohere Transcribe 2 Q5_K full | 8 | 10 | 6 |
| Cohere Transcribe 2 Q6_K full | 8 | 10 | 6 |
| Cohere Transcribe 2 Q8_0 q8_0 | 8 | 10 | 6 |

## Charts (All Models)

![Accuracy Comparison](accuracy-comparison.png)

![Speed Comparison](speed-comparison.png)

![Average Accuracy](accuracy-averages.png)

![Character Accuracy](cer-comparison.png)

## Accuracy by Condition

### English (clean)

| Model | Accuracy (%) |
| --- | --- |
| Cohere Transcribe 2 F16 full | 97.9% |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 97.9% |
| Cohere Transcribe 2 Q5_0 q5_0 | 97.9% |
| Cohere Transcribe 2 Q5_K full | 97.9% |
| Cohere Transcribe 2 Q6_K full | 97.8% |
| Cohere Transcribe 2 Q8_0 q8_0 | 97.9% |

### English (noisy)

| Model | Accuracy (%) |
| --- | --- |
| Cohere Transcribe 2 F16 full | 96.6% |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 96.5% |
| Cohere Transcribe 2 Q5_0 q5_0 | 96.5% |
| Cohere Transcribe 2 Q5_K full | 96.6% |
| Cohere Transcribe 2 Q6_K full | 96.6% |
| Cohere Transcribe 2 Q8_0 q8_0 | 96.6% |

### Spanish

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Cohere Transcribe 2 F16 full | 97.6% | 98.4% |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 97.7% | 98.4% |
| Cohere Transcribe 2 Q5_0 q5_0 | 97.6% | 98.4% |
| Cohere Transcribe 2 Q5_K full | 97.6% | 98.4% |
| Cohere Transcribe 2 Q6_K full | 97.6% | 98.4% |
| Cohere Transcribe 2 Q8_0 q8_0 | 97.6% | 98.4% |

## Speed by Condition

### English (clean)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Cohere Transcribe 2 F16 full | 104 ms |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 56 ms |
| Cohere Transcribe 2 Q5_0 q5_0 | 59 ms |
| Cohere Transcribe 2 Q5_K full | 61 ms |
| Cohere Transcribe 2 Q6_K full | 64 ms |
| Cohere Transcribe 2 Q8_0 q8_0 | 72 ms |

### English (noisy)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Cohere Transcribe 2 F16 full | 115 ms |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 61 ms |
| Cohere Transcribe 2 Q5_0 q5_0 | 68 ms |
| Cohere Transcribe 2 Q5_K full | 67 ms |
| Cohere Transcribe 2 Q6_K full | 71 ms |
| Cohere Transcribe 2 Q8_0 q8_0 | 80 ms |

### Spanish

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Cohere Transcribe 2 F16 full | 68 ms |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 39 ms |
| Cohere Transcribe 2 Q5_0 q5_0 | 41 ms |
| Cohere Transcribe 2 Q5_K full | 41 ms |
| Cohere Transcribe 2 Q6_K full | 44 ms |
| Cohere Transcribe 2 Q8_0 q8_0 | 48 ms |
