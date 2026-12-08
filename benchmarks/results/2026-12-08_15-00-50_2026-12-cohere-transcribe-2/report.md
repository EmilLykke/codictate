# STT Benchmark Report

**Description:** Cohere Transcribe 2 (q4_k) and Transcribe 2 Nano (q8_0 and q4_k) on every clip of LibriSpeech test-clean and test-other and FLEURS Spanish. Cohere Transcribe does not speak Danish or Hungarian, so those two are not measured

- **Date:** 2026-12-08T16:31:28.603Z
- **Hardware:** Apple M4 Max / 36 GB / macOS 27.2.1
- **Pooled unique scored clips per dataset:** 2936
- **Sample selection:** `--to 5000` (topped every dataset up to depth 5000)
- **Warmup utterances:** 3
- **ASR Harness:** crispasr
- **Combinations tested:** 3

> Response times are not measured the same way for both products: Codictate is timed at the direct adapter call boundary, Wispr Flow is timed from the UI-observed paste.

Accuracy and speed are **pooled**: `sum(errors) / sum(references)` and `sum(response time) / sum(audio)`. An unweighted mean of per-dataset rates is a different number and is never published. Leaves with no denominator are skipped, never counted as zero.

Speed comes from `speedV2` - the provenance-filtered v2 measurement - and a leaf that has none is shown as `(legacy)`, from `meanRTF`. The two are different measurements (`meanRTF` is session wall clock over audio, over every scored Sample) and neither ever stands in for the other.

## Summary

| Model | Disk | Min Peak RSS | Avg Peak RSS | Max Peak RSS | Transcribe Time / sec Audio | Pooled Overall | Pooled English | Pooled Multilingual | English (clean) | English (noisy) | Spanish | Pooled Char Accuracy | Failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cohere Transcribe 2 Nano Q4_K full | **271 MB** | **492 MB** | **532 MB** | **585 MB** | **25 ms** | 96.7% | 96.7% | 96.9% | 97.6% | 95.7% | 96.9% | 98.0% | 0 |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 481 MB | 695 MB | 734 MB | 792 MB | 29 ms | 96.7% | 96.7% | 96.9% | 97.6% | 95.8% | 96.9% | 98.0% | 0 |
| Cohere Transcribe 2 Q4_K full | 1.2 GB | 1.4 GB | 1.5 GB | 1.5 GB | 53 ms | **97.3%** | **97.2%** | **97.7%** | **97.9%** | **96.5%** | **97.7%** | **98.4%** | 0 |

## Ratings (1-10)

| Model | Speed | Accuracy | Languages |
| --- | --- | --- | --- |
| Cohere Transcribe 2 Nano Q4_K full | 9 | 10 | 6 |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 9 | 10 | 6 |
| Cohere Transcribe 2 Q4_K full | 9 | 10 | 6 |

## Charts (All Models)

![Accuracy Comparison](accuracy-comparison.png)

![Speed Comparison](speed-comparison.png)

![Average Accuracy](accuracy-averages.png)

![Character Accuracy](cer-comparison.png)

## Accuracy by Condition

### English (clean)

| Model | Accuracy (%) |
| --- | --- |
| Cohere Transcribe 2 Nano Q4_K full | 97.6% |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 97.6% |
| Cohere Transcribe 2 Q4_K full | 97.9% |

### English (noisy)

| Model | Accuracy (%) |
| --- | --- |
| Cohere Transcribe 2 Nano Q4_K full | 95.7% |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 95.8% |
| Cohere Transcribe 2 Q4_K full | 96.5% |

### Spanish

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Cohere Transcribe 2 Nano Q4_K full | 96.9% | 98.0% |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 96.9% | 98.0% |
| Cohere Transcribe 2 Q4_K full | 97.7% | 98.4% |

## Speed by Condition

### English (clean)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Cohere Transcribe 2 Nano Q4_K full | 26 ms |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 31 ms |
| Cohere Transcribe 2 Q4_K full | 55 ms |

### English (noisy)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Cohere Transcribe 2 Nano Q4_K full | 29 ms |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 33 ms |
| Cohere Transcribe 2 Q4_K full | 60 ms |

### Spanish

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Cohere Transcribe 2 Nano Q4_K full | 18 ms |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 20 ms |
| Cohere Transcribe 2 Q4_K full | 38 ms |
