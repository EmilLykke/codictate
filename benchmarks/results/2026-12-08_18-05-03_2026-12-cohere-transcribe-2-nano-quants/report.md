# STT Benchmark Report

**Description:** The other four Cohere Transcribe 2 Nano Quantizations (f16, q6_k, q5_k and q5_0) on every clip of LibriSpeech test-clean and test-other and FLEURS Spanish. Cohere Transcribe does not speak Danish or Hungarian, so those two are not measured

- **Date:** 2026-12-08T19:47:22.114Z
- **Hardware:** Apple M4 Max / 36 GB / macOS 27.2.1
- **Pooled unique scored clips per dataset:** 2936
- **Sample selection:** `--to 5000` (topped every dataset up to depth 5000)
- **Warmup utterances:** 3
- **ASR Harness:** crispasr
- **Combinations tested:** 4

> Response times are not measured the same way for both products: Codictate is timed at the direct adapter call boundary, Wispr Flow is timed from the UI-observed paste.

Accuracy and speed are **pooled**: `sum(errors) / sum(references)` and `sum(response time) / sum(audio)`. An unweighted mean of per-dataset rates is a different number and is never published. Leaves with no denominator are skipped, never counted as zero.

Speed comes from `speedV2` - the provenance-filtered v2 measurement - and a leaf that has none is shown as `(legacy)`, from `meanRTF`. The two are different measurements (`meanRTF` is session wall clock over audio, over every scored Sample) and neither ever stands in for the other.

## Summary

| Model | Disk | Min Peak RSS | Avg Peak RSS | Max Peak RSS | Transcribe Time / sec Audio | Pooled Overall | Pooled English | Pooled Multilingual | English (clean) | English (noisy) | Spanish | Pooled Char Accuracy | Failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cohere Transcribe 2 Nano F16 full | 876 MB | 1.1 GB | 1.2 GB | 1.2 GB | 38 ms | 96.7% | 96.7% | 96.9% | 97.6% | 95.8% | 96.9% | 98.0% | 0 |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | **323 MB** | 578 MB | 619 MB | 673 MB | **28 ms** | **96.7%** | **96.7%** | **96.9%** | **97.6%** | 95.8% | **96.9%** | **98.0%** | 0 |
| Cohere Transcribe 2 Nano Q5_K full | **323 MB** | **575 MB** | **612 MB** | **667 MB** | 28 ms | 96.7% | 96.7% | 96.9% | 97.6% | 95.8% | 96.9% | 98.0% | 0 |
| Cohere Transcribe 2 Nano Q6_K full | 379 MB | 620 MB | 658 MB | 716 MB | 28 ms | 96.7% | 96.7% | **96.9%** | 97.6% | **95.8%** | **96.9%** | 98.0% | 0 |

## Ratings (1-10)

| Model | Speed | Accuracy | Languages |
| --- | --- | --- | --- |
| Cohere Transcribe 2 Nano F16 full | 9 | 10 | 6 |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 9 | 10 | 6 |
| Cohere Transcribe 2 Nano Q5_K full | 9 | 10 | 6 |
| Cohere Transcribe 2 Nano Q6_K full | 9 | 10 | 6 |

## Charts (All Models)

![Accuracy Comparison](accuracy-comparison.png)

![Speed Comparison](speed-comparison.png)

![Average Accuracy](accuracy-averages.png)

![Character Accuracy](cer-comparison.png)

## Accuracy by Condition

### English (clean)

| Model | Accuracy (%) |
| --- | --- |
| Cohere Transcribe 2 Nano F16 full | 97.6% |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 97.6% |
| Cohere Transcribe 2 Nano Q5_K full | 97.6% |
| Cohere Transcribe 2 Nano Q6_K full | 97.6% |

### English (noisy)

| Model | Accuracy (%) |
| --- | --- |
| Cohere Transcribe 2 Nano F16 full | 95.8% |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 95.8% |
| Cohere Transcribe 2 Nano Q5_K full | 95.8% |
| Cohere Transcribe 2 Nano Q6_K full | 95.8% |

### Spanish

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Cohere Transcribe 2 Nano F16 full | 96.9% | 98.0% |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 96.9% | 98.0% |
| Cohere Transcribe 2 Nano Q5_K full | 96.9% | 98.0% |
| Cohere Transcribe 2 Nano Q6_K full | 96.9% | 98.0% |

## Speed by Condition

### English (clean)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Cohere Transcribe 2 Nano F16 full | 39 ms |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 28 ms |
| Cohere Transcribe 2 Nano Q5_K full | 29 ms |
| Cohere Transcribe 2 Nano Q6_K full | 29 ms |

### English (noisy)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Cohere Transcribe 2 Nano F16 full | 44 ms |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 32 ms |
| Cohere Transcribe 2 Nano Q5_K full | 32 ms |
| Cohere Transcribe 2 Nano Q6_K full | 32 ms |

### Spanish

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Cohere Transcribe 2 Nano F16 full | 27 ms |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 20 ms |
| Cohere Transcribe 2 Nano Q5_K full | 20 ms |
| Cohere Transcribe 2 Nano Q6_K full | 20 ms |
