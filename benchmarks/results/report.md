# STT Benchmark Report

**Description:** Aggregated results from all benchmark runs

- **Date:** 2026-12-09T02:33:19.529Z
- **Hardware:** Apple M4 Max / 36 GB / macOS 27.2.1
- **Pooled unique scored clips per dataset:** 2936
- **Warmup utterances:** 3
- **ASR Harnesses:** crispasr (untagged rows), whisper-cli (rows tagged `[whisper-cli]`), parakeet-cli (rows tagged `[parakeet-cli]`)
- **Combinations tested:** 77

> Response times are not measured the same way for both products: Codictate is timed at the direct adapter call boundary, Wispr Flow is timed from the UI-observed paste.

Accuracy and speed are **pooled**: `sum(errors) / sum(references)` and `sum(response time) / sum(audio)`. An unweighted mean of per-dataset rates is a different number and is never published. Leaves with no denominator are skipped, never counted as zero.

Speed comes from `speedV2` - the provenance-filtered v2 measurement - and a leaf that has none is shown as `(legacy)`, from `meanRTF`. The two are different measurements (`meanRTF` is session wall clock over audio, over every scored Sample) and neither ever stands in for the other.

## Summary

| Model | Disk | Min Peak RSS | Avg Peak RSS | Max Peak RSS | Transcribe Time / sec Audio | Pooled Overall | Pooled English | Pooled Multilingual | English (clean) | English (noisy) | Spanish | Danish | Hungarian | Pooled Char Accuracy | Failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Base q5_1 [whisper-cli] | 57 MB | 214 MB | 219 MB | 227 MB | 57 ms (legacy) | 70.1% | 90.2% | 58.8% | 90.8% | 89.9% | 88.9% | 37.6% | 36.4% | N/A | 0 (+5 leafs not counted) |
| Base q8_0 [whisper-cli] | 78 MB | 243 MB | 247 MB | 256 MB | 57 ms (legacy) | 70.3% | 91.0% | 58.6% | 92.4% | 90.1% | 88.6% | 38.4% | 35.5% | N/A | 0 (+5 leafs not counted) |
| Base q5_1 en [whisper-cli] | 57 MB | 215 MB | 217 MB | 225 MB | 58 ms (legacy) | 20.3% | 92.1% | -4.2% | 92.7% | 92.1% | 3.8% | -9.6% | -10.2% | N/A | 0 (+5 leafs not counted) |
| Base q8_0 en [whisper-cli] | 78 MB | 243 MB | 247 MB | 259 MB | 58 ms (legacy) | 30.6% | 92.0% | -4.2% | 92.4% | 91.8% | 3.2% | -7.9% | -10.9% | N/A | 0 (+5 leafs not counted) |
| Base full en [whisper-cli] | 142 MB | 330 MB | 333 MB | 340 MB | 59 ms (legacy) | 37.8% | 92.3% | -5.3% | 93.1% | 91.8% | 0.8% | -7.0% | -13.8% | N/A | 0 (+5 leafs not counted) |
| Base full [whisper-cli] | 142 MB | 330 MB | 334 MB | 343 MB | 57 ms (legacy) | 70.4% | 91.1% | 58.8% | 91.8% | 90.6% | 88.4% | 39.5% | 35.3% | N/A | 0 (+5 leafs not counted) |
| Cohere Transcribe 2 F16 full | 4.1 GB | 4.4 GB | 4.4 GB | 4.5 GB | 100 ms | 97.3% | 97.2% | 97.6% | 97.9% | 96.6% | 97.6% | - | - | 98.4% | 0 |
| Cohere Transcribe 2 Nano F16 full | 876 MB | 1.1 GB | 1.2 GB | 1.2 GB | 38 ms | 96.7% | 96.7% | 96.9% | 97.6% | 95.8% | 96.9% | - | - | 98.0% | 0 |
| Cohere Transcribe 2 Nano Q4_K full | 271 MB | 492 MB | 532 MB | 585 MB | 25 ms | 96.7% | 96.7% | 96.9% | 97.6% | 95.7% | 96.9% | - | - | 98.0% | 0 |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 323 MB | 578 MB | 619 MB | 673 MB | 28 ms | 96.7% | 96.7% | 96.9% | 97.6% | 95.8% | 96.9% | - | - | 98.0% | 0 |
| Cohere Transcribe 2 Nano Q5_K full | 323 MB | 575 MB | 612 MB | 667 MB | 28 ms | 96.7% | 96.7% | 96.9% | 97.6% | 95.8% | 96.9% | - | - | 98.0% | 0 |
| Cohere Transcribe 2 Nano Q6_K full | 379 MB | 620 MB | 658 MB | 716 MB | 28 ms | 96.7% | 96.7% | 96.9% | 97.6% | 95.8% | 96.9% | - | - | 98.0% | 0 |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 481 MB | 695 MB | 734 MB | 792 MB | 29 ms | 96.7% | 96.7% | 96.9% | 97.6% | 95.8% | 96.9% | - | - | 98.0% | 0 |
| Cohere Transcribe 2 Q4_K full | 1.2 GB | 1.4 GB | 1.5 GB | 1.5 GB | 53 ms | 97.3% | 97.2% | **97.7%** | **97.9%** | 96.5% | **97.7%** | - | - | 98.4% | 0 |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 1.3 GB | 1.5 GB | 1.6 GB | 1.6 GB | 54 ms | 97.3% | 97.2% | 97.7% | 97.9% | 96.5% | 97.7% | - | - | **98.4%** | 0 |
| Cohere Transcribe 2 Q5_0 q5_0 | 1.4 GB | 1.7 GB | 1.8 GB | 1.8 GB | 58 ms | 97.3% | 97.2% | 97.6% | **97.9%** | 96.5% | 97.6% | - | - | 98.4% | 0 |
| Cohere Transcribe 2 Q5_K full | 1.4 GB | 1.7 GB | 1.8 GB | 1.8 GB | 59 ms | 97.3% | 97.2% | 97.6% | 97.9% | 96.6% | 97.6% | - | - | **98.4%** | 0 |
| Cohere Transcribe 2 Q6_K full | 1.7 GB | 2.0 GB | 2.0 GB | 2.1 GB | 62 ms | 97.3% | 97.2% | 97.6% | 97.8% | **96.6%** | 97.6% | - | - | **98.4%** | 0 |
| Cohere Transcribe 2 Q8_0 q8_0 | 2.2 GB | 2.5 GB | 2.5 GB | 2.6 GB | 70 ms | **97.3%** | **97.2%** | 97.6% | 97.9% | **96.6%** | 97.6% | - | - | 98.4% | 0 |
| Edda V0.2 F16 full | 1.5 GB | 1.9 GB | 1.9 GB | 1.9 GB | 74 ms | 92.5% | - | 92.5% | - | - | - | **92.5%** | - | 95.6% | 0 |
| Edda V0.2 Q5 q5_0 | 547 MB | 786 MB | 787 MB | 789 MB | 53 ms | 92.5% | - | 92.5% | - | - | - | 92.5% | - | 95.6% | 0 |
| Edda V0.2 Q8 q8_0 | 834 MB | 1.1 GB | 1.1 GB | 1.1 GB | 57 ms | 92.5% | - | 92.5% | - | - | - | 92.5% | - | 95.6% | 0 |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | 152 MB | 299 MB | 299 MB | 299 MB | 17 ms | 90.1% | - | 90.1% | - | - | - | 90.1% | - | 92.3% | 0 |
| Fluid Speech Pro F32 full | 2.4 GB | 98 MB | 108 MB | **144 MB** | 9 ms | 93.4% | 95.7% | 89.4% | 96.7% | 94.7% | 96.8% | 84.1% | 85.5% | 95.8% | 0 |
| Fluid Speech Pro full | 644 MB | 98 MB | 108 MB | **144 MB** | 9 ms | 93.2% | 95.6% | 88.8% | 96.7% | 94.6% | 96.8% | 82.9% | 84.9% | 95.6% | 0 |
| Fluid Speech Pro Q8 q8_0 | 897 MB | 98 MB | 108 MB | **144 MB** | **9 ms** | 93.4% | 95.7% | 89.3% | 96.7% | 94.7% | 96.7% | 84.0% | 85.5% | 95.8% | 0 |
| Hviske V5 Tiny F16 full | 503 MB | 634 MB | 647 MB | 660 MB | 22 ms | 88.6% | - | 88.6% | - | - | - | 88.6% | - | 93.2% | 0 |
| Hviske V5 Tiny Q4 full | 153 MB | 289 MB | 298 MB | 310 MB | 18 ms | 88.6% | - | 88.6% | - | - | - | 88.6% | - | 93.1% | 0 |
| Hviske V5 Tiny Q5 q5_0 | 181 MB | 317 MB | 327 MB | 339 MB | 18 ms | 88.7% | - | 88.7% | - | - | - | 88.7% | - | 93.2% | 0 |
| Hviske V5 Tiny Q6 full | 232 MB | 368 MB | 377 MB | 389 MB | 19 ms | 88.6% | - | 88.6% | - | - | - | 88.6% | - | 93.2% | 0 |
| Hviske V5 Tiny Q8 q8_0 | 268 MB | 400 MB | 413 MB | 425 MB | 19 ms | 88.6% | - | 88.6% | - | - | - | 88.6% | - | 93.2% | 0 |
| Large V1 full | 2.9 GB | 3.5 GB | 3.5 GB | 3.5 GB | 165 ms | 91.9% | 95.1% | 86.2% | 96.5% | 93.6% | 96.3% | 82.1% | 77.3% | 94.4% | 0 |
| Large V1 full [whisper-cli] | 2.9 GB | 4.0 GB | 4.0 GB | 4.0 GB | 184 ms (legacy) | 89.9% | 94.1% | 87.5% | 94.7% | 93.7% | 95.8% | 80.7% | 82.2% | N/A | 0 (+5 leafs not counted) |
| Large V2 full | 2.9 GB | 3.5 GB | 3.5 GB | 3.5 GB | 164 ms | 92.9% | 95.4% | 88.5% | 96.7% | 94.0% | 96.7% | 85.3% | 81.0% | 95.2% | 0 |
| Large V2 q5_0 | 1.1 GB | 1.5 GB | 1.5 GB | 1.5 GB | 106 ms | 92.8% | 95.3% | 88.4% | 96.7% | 94.0% | 96.7% | 85.0% | 80.9% | 95.2% | 0 |
| Large V2 q5_0 [whisper-cli] | 1.1 GB | 2.0 GB | 2.0 GB | 2.0 GB | 146 ms (legacy) | 91.4% | 94.9% | 89.4% | 95.3% | 94.6% | 96.1% | 83.9% | 85.3% | N/A | 0 (+5 leafs not counted) |
| Large V2 q8_0 | 1.5 GB | 2.1 GB | 2.1 GB | 2.1 GB | 123 ms | 92.8% | 95.3% | 88.5% | 96.7% | 94.0% | 96.7% | 85.3% | 81.0% | 95.2% | 0 |
| Large V2 q8_0 [whisper-cli] | 1.5 GB | 2.5 GB | 2.5 GB | 2.6 GB | 154 ms (legacy) | 91.5% | 94.9% | 89.6% | 95.0% | 94.9% | 96.1% | 84.6% | 85.2% | N/A | 0 (+5 leafs not counted) |
| Large V2 full [whisper-cli] | 2.9 GB | 4.0 GB | 4.0 GB | 4.0 GB | 185 ms (legacy) | 91.5% | 94.8% | 89.6% | 95.0% | 94.7% | 96.1% | 84.5% | 85.3% | N/A | 0 (+5 leafs not counted) |
| Large V3 full | 2.9 GB | 3.5 GB | 3.5 GB | 3.6 GB | 164 ms | 94.0% | 96.0% | 90.7% | 97.0% | 94.9% | 97.1% | 87.6% | 85.5% | 96.1% | 0 |
| Large V3 q5_0 | 1.1 GB | 1.5 GB | 1.5 GB | 1.6 GB | 106 ms | 94.0% | 96.0% | 90.6% | 97.1% | 94.9% | 97.1% | 87.4% | 85.6% | 96.1% | 0 |
| Large V3 q5_0 [whisper-cli] | 1.1 GB | 2.0 GB | 2.0 GB | 2.0 GB | 147 ms (legacy) | 92.2% | 95.3% | 90.4% | 96.5% | 94.0% | 97.0% | 87.1% | 85.5% | N/A | 0 (+5 leafs not counted) |
| Large V3 Turbo full | 1.5 GB | 1.8 GB | 1.9 GB | 1.9 GB | 93 ms | 93.6% | 95.9% | 89.6% | 97.0% | 94.7% | 96.7% | 86.5% | 83.4% | 95.7% | 0 |
| Large V3 Turbo q5_0 | 574 MB | 768 MB | 778 MB | 785 MB | 66 ms | 93.5% | 95.9% | 89.3% | 97.0% | 94.8% | 96.7% | 86.1% | 83.0% | 95.6% | 0 |
| Large V3 Turbo q5_0 [whisper-cli] | 574 MB | 798 MB | 801 MB | 805 MB | 105 ms (legacy) | 91.3% | 95.0% | 89.3% | 96.2% | 93.8% | 96.8% | 85.4% | 83.5% | N/A | 0 (+5 leafs not counted) |
| Large V3 Turbo q8_0 | 834 MB | 1.1 GB | 1.1 GB | 1.1 GB | 73 ms | 93.6% | 95.9% | 89.6% | 97.0% | 94.8% | 96.7% | 86.5% | 83.4% | 95.7% | 0 |
| Large V3 Turbo q8_0 [whisper-cli] | 834 MB | 1.1 GB | 1.1 GB | 1.1 GB | 108 ms (legacy) | 90.2% | 95.1% | 85.4% | 95.5% | 94.8% | 96.7% | 83.2% | 87.5% | N/A | 0 (+5 leafs not counted) |
| Large V3 Turbo full [whisper-cli] | 1.5 GB | 1.9 GB | 1.9 GB | 1.9 GB | 109 ms (legacy) | 91.1% | 95.0% | 83.2% | 95.4% | 94.7% | 96.7% | 83.2% | 87.4% | N/A | 0 (+5 leafs not counted) |
| Large V3 full [whisper-cli] | 2.9 GB | 4.0 GB | 4.0 GB | 4.0 GB | 183 ms (legacy) | 92.3% | 93.8% | 91.8% | 96.3% | 93.8% | 96.5% | 87.3% | **89.5%** | N/A | 0 (+5 leafs not counted) |
| Medium full | 1.5 GB | 1.9 GB | 1.9 GB | 1.9 GB | 93 ms | 90.8% | 94.8% | 83.9% | 96.4% | 93.2% | 96.1% | 78.8% | 73.2% | 93.7% | 0 |
| Medium q5_0 | 514 MB | 872 MB | 878 MB | 882 MB | 65 ms | 90.8% | 94.8% | 83.7% | 96.4% | 93.2% | 96.1% | 78.5% | 72.8% | 93.6% | 0 |
| Medium q5_0 [whisper-cli] | 514 MB | 1.1 GB | 1.1 GB | 1.1 GB | 99 ms (legacy) | 88.3% | 94.1% | 85.0% | 95.3% | 93.3% | 95.2% | 77.1% | 78.2% | N/A | 0 (+5 leafs not counted) |
| Medium q8_0 | 785 MB | 1.2 GB | 1.2 GB | 1.2 GB | 72 ms | 90.8% | 94.8% | 83.9% | 96.4% | 93.2% | 96.1% | 78.7% | 73.1% | 93.7% | 0 |
| Medium q8_0 [whisper-cli] | 785 MB | 1.4 GB | 1.4 GB | 1.4 GB | 106 ms (legacy) | 85.8% | 94.0% | 77.9% | 95.0% | 93.4% | 95.2% | 77.9% | 77.9% | N/A | 0 (+5 leafs not counted) |
| Medium English q5_0 en | 514 MB | 830 MB | 832 MB | 834 MB | 60 ms (legacy) | 61.6% | 94.4% | 13.7% | 95.0% | 93.6% | 13.7% | - | - | 42.2% | 0 (+3 leafs not counted) |
| Medium English q5_0 en [whisper-cli] | 514 MB | 1.1 GB | 1.1 GB | 1.1 GB | 96 ms (legacy) | 17.1% | 93.1% | -8.9% | 95.7% | 93.1% | 9.2% | -11.4% | -32.0% | N/A | 0 (+5 leafs not counted) |
| Medium q8_0 en [whisper-cli] | 785 MB | 1.4 GB | 1.4 GB | 1.4 GB | 103 ms (legacy) | 17.3% | 93.0% | -8.6% | 95.7% | 93.0% | 10.0% | -16.3% | -27.4% | N/A | 0 (+5 leafs not counted) |
| Medium full en [whisper-cli] | 1.5 GB | 2.1 GB | 2.1 GB | 2.1 GB | 116 ms (legacy) | 18.5% | 93.5% | -7.0% | 95.7% | 93.5% | 10.8% | -13.9% | -25.6% | N/A | 0 (+5 leafs not counted) |
| Medium full [whisper-cli] | 1.5 GB | 2.1 GB | 2.1 GB | 2.1 GB | 116 ms (legacy) | 86.0% | 94.0% | 78.3% | 94.8% | 93.4% | 95.2% | 78.2% | 78.3% | N/A | 0 (+5 leafs not counted) |
| Parakeet V3 full | 644 MB | **78 MB** | **94 MB** | **144 MB** | 9 ms | 92.5% | 95.5% | 87.1% | 96.5% | 94.5% | 96.3% | 80.4% | 82.4% | 94.7% | 0 |
| Parakeet V3 F16 full | 1.4 GB | 98 MB | 108 MB | 145 MB | 9 ms | 92.7% | 95.6% | 87.5% | 96.6% | 94.6% | 96.2% | 81.4% | 82.7% | 94.8% | 0 |
| Parakeet V3 Q5 full | 707 MB | 98 MB | 108 MB | **144 MB** | 10 ms | 92.6% | 95.6% | 87.4% | 96.6% | 94.6% | 96.3% | 81.2% | 82.4% | 94.8% | 0 |
| Parakeet V3 Q6 full | 775 MB | 98 MB | 108 MB | **144 MB** | 9 ms | 92.7% | 95.6% | 87.5% | 96.6% | 94.6% | 96.2% | 81.5% | 82.6% | 94.8% | 0 |
| Parakeet V3 Q8 q8_0 | 897 MB | 98 MB | 108 MB | **144 MB** | 9 ms | 92.7% | 95.6% | 87.5% | 96.6% | 94.7% | 96.3% | 81.4% | 82.7% | 94.8% | 0 |
| Small q5_1 | 181 MB | 382 MB | 383 MB | 386 MB | 30 ms (legacy) | 80.7% | 93.3% | 73.2% | 95.4% | 91.1% | 93.8% | 62.5% | 56.3% | 89.4% | 0 (+5 leafs not counted) |
| Small q5_1 [whisper-cli] | 181 MB | 473 MB | 477 MB | 482 MB | 58 ms (legacy) | 81.1% | 93.0% | 74.4% | 94.9% | 91.1% | 94.1% | 64.3% | 59.4% | N/A | 0 (+5 leafs not counted) |
| Small q8_0 [whisper-cli] | 252 MB | 555 MB | 558 MB | 566 MB | 58 ms (legacy) | 81.9% | 92.9% | 75.7% | 94.1% | 92.1% | 94.0% | 63.9% | 61.0% | N/A | 0 (+5 leafs not counted) |
| Small English q5_1 en [whisper-cli] | 181 MB | 472 MB | 475 MB | 482 MB | 62 ms (legacy) | 27.3% | 94.0% | -10.3% | 95.4% | 93.0% | 5.7% | -17.2% | -26.3% | N/A | 0 (+5 leafs not counted) |
| Small q8_0 en [whisper-cli] | 252 MB | 555 MB | 558 MB | 568 MB | 60 ms (legacy) | 28.7% | 93.7% | -8.1% | 95.3% | 92.7% | 10.1% | -19.3% | -23.0% | N/A | 0 (+5 leafs not counted) |
| Small full en [whisper-cli] | 466 MB | 804 MB | 807 MB | 815 MB | 61 ms (legacy) | 29.4% | 93.8% | -7.1% | 95.3% | 92.8% | 9.0% | -15.3% | -21.9% | N/A | 0 (+5 leafs not counted) |
| Small full [whisper-cli] | 466 MB | 804 MB | 807 MB | 812 MB | 59 ms (legacy) | 82.1% | 92.9% | 76.0% | 94.3% | 92.0% | 94.0% | 64.2% | 61.8% | N/A | 0 (+5 leafs not counted) |
| Tiny q5_1 [whisper-cli] | **31 MB** | 151 MB | 157 MB | 165 MB | 58 ms (legacy) | 58.4% | 86.4% | 42.6% | 87.1% | 86.0% | 83.5% | 14.4% | 11.7% | N/A | 0 (+5 leafs not counted) |
| Tiny q8_0 [whisper-cli] | 42 MB | 168 MB | 174 MB | 180 MB | 57 ms (legacy) | 59.6% | 86.9% | 44.1% | 87.2% | 86.8% | 85.0% | 11.2% | 17.9% | N/A | 0 (+5 leafs not counted) |
| Tiny q5_1 en [whisper-cli] | **31 MB** | 151 MB | 157 MB | 162 MB | 59 ms (legacy) | 22.4% | 88.0% | -14.7% | 88.8% | 87.5% | -1.0% | -26.0% | -23.2% | N/A | 0 (+5 leafs not counted) |
| Tiny q8_0 en [whisper-cli] | 42 MB | 168 MB | 173 MB | 181 MB | 58 ms (legacy) | 21.8% | 88.5% | -15.9% | 89.1% | 88.1% | -2.3% | -20.7% | -30.7% | N/A | 0 (+5 leafs not counted) |
| Tiny full en [whisper-cli] | 75 MB | 218 MB | 224 MB | 228 MB | 59 ms (legacy) | 23.5% | 88.2% | -13.1% | 88.9% | 87.8% | -1.2% | -18.7% | -24.4% | N/A | 0 (+5 leafs not counted) |
| Tiny full [whisper-cli] | 75 MB | 218 MB | 224 MB | 231 MB | 57 ms (legacy) | 52.6% | 87.6% | 44.7% | 87.6% | 86.4% | 85.0% | 14.2% | 16.9% | N/A | 0 (+5 leafs not counted) |

## Ratings (1-10)

| Model | Speed | Accuracy | Languages |
| --- | --- | --- | --- |
| Base q5_1 [whisper-cli] | 9 | 5 | 10 |
| Base q8_0 [whisper-cli] | 9 | 5 | 10 |
| Base q5_1 en [whisper-cli] | 9 | 1 (9 en) | 1 |
| Base q8_0 en [whisper-cli] | 9 | 1 (9 en) | 1 |
| Base full en [whisper-cli] | 8 | 1 (9 en) | 1 |
| Base full [whisper-cli] | 9 | 5 | 10 |
| Cohere Transcribe 2 F16 full | 7 | 10 | 6 |
| Cohere Transcribe 2 Nano F16 full | 9 | 10 | 6 |
| Cohere Transcribe 2 Nano Q4_K full | 9 | 10 | 6 |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 9 | 10 | 6 |
| Cohere Transcribe 2 Nano Q5_K full | 9 | 10 | 6 |
| Cohere Transcribe 2 Nano Q6_K full | 9 | 10 | 6 |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 9 | 10 | 6 |
| Cohere Transcribe 2 Q4_K full | 9 | 10 | 6 |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 9 | 10 | 6 |
| Cohere Transcribe 2 Q5_0 q5_0 | 8 | 10 | 6 |
| Cohere Transcribe 2 Q5_K full | 8 | 10 | 6 |
| Cohere Transcribe 2 Q6_K full | 8 | 10 | 6 |
| Cohere Transcribe 2 Q8_0 q8_0 | 8 | 10 | 6 |
| Edda V0.2 F16 full | 8 | 9 | 1 |
| Edda V0.2 Q5 q5_0 | 9 | 9 | 1 |
| Edda V0.2 Q8 q8_0 | 9 | 9 | 1 |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | 10 | 9 | 1 |
| Fluid Speech Pro F32 full | 10 | 10 | 8 |
| Fluid Speech Pro full | 10 | 10 | 8 |
| Fluid Speech Pro Q8 q8_0 | 10 | 10 | 8 |
| Hviske V5 Tiny F16 full | 9 | 9 | 1 |
| Hviske V5 Tiny Q4 full | 10 | 9 | 1 |
| Hviske V5 Tiny Q5 q5_0 | 10 | 9 | 1 |
| Hviske V5 Tiny Q6 full | 10 | 9 | 1 |
| Hviske V5 Tiny Q8 q8_0 | 10 | 9 | 1 |
| Large V1 full | 6 | 9 | 10 |
| Large V1 full [whisper-cli] | 5 | 9 | 10 |
| Large V2 full | 6 | 10 | 10 |
| Large V2 q5_0 | 7 | 10 | 10 |
| Large V2 q5_0 [whisper-cli] | 6 | 9 | 10 |
| Large V2 q8_0 | 7 | 10 | 10 |
| Large V2 q8_0 [whisper-cli] | 6 | 9 | 10 |
| Large V2 full [whisper-cli] | 5 | 9 | 10 |
| Large V3 full | 6 | 10 | 10 |
| Large V3 q5_0 | 7 | 10 | 10 |
| Large V3 q5_0 [whisper-cli] | 6 | 9 | 10 |
| Large V3 Turbo full | 8 | 10 | 10 |
| Large V3 Turbo q5_0 | 8 | 10 | 10 |
| Large V3 Turbo q5_0 [whisper-cli] | 7 | 9 | 10 |
| Large V3 Turbo q8_0 | 8 | 10 | 10 |
| Large V3 Turbo q8_0 [whisper-cli] | 7 | 9 | 10 |
| Large V3 Turbo full [whisper-cli] | 7 | 9 | 10 |
| Large V3 full [whisper-cli] | 5 | 9 | 10 |
| Medium full | 8 | 9 | 10 |
| Medium q5_0 | 8 | 9 | 10 |
| Medium q5_0 [whisper-cli] | 7 | 9 | 10 |
| Medium q8_0 | 8 | 9 | 10 |
| Medium q8_0 [whisper-cli] | 7 | 8 | 10 |
| Medium English q5_0 en | 8 | 3 (10 en) | 1 |
| Medium English q5_0 en [whisper-cli] | 8 | 1 (10 en) | 1 |
| Medium q8_0 en [whisper-cli] | 7 | 1 (10 en) | 1 |
| Medium full en [whisper-cli] | 7 | 1 (10 en) | 1 |
| Medium full [whisper-cli] | 7 | 8 | 10 |
| Parakeet V3 full | 10 | 9 | 8 |
| Parakeet V3 F16 full | 10 | 10 | 8 |
| Parakeet V3 Q5 full | 10 | 10 | 8 |
| Parakeet V3 Q6 full | 10 | 10 | 8 |
| Parakeet V3 Q8 q8_0 | 10 | 10 | 8 |
| Small q5_1 | 9 | 7 | 10 |
| Small q5_1 [whisper-cli] | 9 | 7 | 10 |
| Small q8_0 [whisper-cli] | 8 | 7 | 10 |
| Small English q5_1 en [whisper-cli] | 8 | 1 (10 en) | 1 |
| Small q8_0 en [whisper-cli] | 8 | 1 (10 en) | 1 |
| Small full en [whisper-cli] | 8 | 1 (10 en) | 1 |
| Small full [whisper-cli] | 8 | 7 | 10 |
| Tiny q5_1 [whisper-cli] | 9 | 3 | 10 |
| Tiny q8_0 [whisper-cli] | 9 | 3 | 10 |
| Tiny q5_1 en [whisper-cli] | 8 | 1 (9 en) | 1 |
| Tiny q8_0 en [whisper-cli] | 8 | 1 (9 en) | 1 |
| Tiny full en [whisper-cli] | 8 | 1 (9 en) | 1 |
| Tiny full [whisper-cli] | 9 | 2 | 10 |

## Charts (All Models)

![Accuracy Comparison](accuracy-comparison.png)

![Speed Comparison](speed-comparison.png)

![Average Accuracy](accuracy-averages.png)

![Character Accuracy](cer-comparison.png)

## Accuracy by Condition

### English (clean)

| Model | Accuracy (%) |
| --- | --- |
| Base q5_1 [whisper-cli] | 90.8% |
| Base q8_0 [whisper-cli] | 92.4% |
| Base q5_1 en [whisper-cli] | 92.7% |
| Base q8_0 en [whisper-cli] | 92.4% |
| Base full en [whisper-cli] | 93.1% |
| Base full [whisper-cli] | 91.8% |
| Cohere Transcribe 2 F16 full | 97.9% |
| Cohere Transcribe 2 Nano F16 full | 97.6% |
| Cohere Transcribe 2 Nano Q4_K full | 97.6% |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 97.6% |
| Cohere Transcribe 2 Nano Q5_K full | 97.6% |
| Cohere Transcribe 2 Nano Q6_K full | 97.6% |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 97.6% |
| Cohere Transcribe 2 Q4_K full | 97.9% |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 97.9% |
| Cohere Transcribe 2 Q5_0 q5_0 | 97.9% |
| Cohere Transcribe 2 Q5_K full | 97.9% |
| Cohere Transcribe 2 Q6_K full | 97.8% |
| Cohere Transcribe 2 Q8_0 q8_0 | 97.9% |
| Edda V0.2 F16 full | - |
| Edda V0.2 Q5 q5_0 | - |
| Edda V0.2 Q8 q8_0 | - |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | - |
| Fluid Speech Pro F32 full | 96.7% |
| Fluid Speech Pro full | 96.7% |
| Fluid Speech Pro Q8 q8_0 | 96.7% |
| Hviske V5 Tiny F16 full | - |
| Hviske V5 Tiny Q4 full | - |
| Hviske V5 Tiny Q5 q5_0 | - |
| Hviske V5 Tiny Q6 full | - |
| Hviske V5 Tiny Q8 q8_0 | - |
| Large V1 full | 96.5% |
| Large V1 full [whisper-cli] | 94.7% |
| Large V2 full | 96.7% |
| Large V2 q5_0 | 96.7% |
| Large V2 q5_0 [whisper-cli] | 95.3% |
| Large V2 q8_0 | 96.7% |
| Large V2 q8_0 [whisper-cli] | 95.0% |
| Large V2 full [whisper-cli] | 95.0% |
| Large V3 full | 97.0% |
| Large V3 q5_0 | 97.1% |
| Large V3 q5_0 [whisper-cli] | 96.5% |
| Large V3 Turbo full | 97.0% |
| Large V3 Turbo q5_0 | 97.0% |
| Large V3 Turbo q5_0 [whisper-cli] | 96.2% |
| Large V3 Turbo q8_0 | 97.0% |
| Large V3 Turbo q8_0 [whisper-cli] | 95.5% |
| Large V3 Turbo full [whisper-cli] | 95.4% |
| Large V3 full [whisper-cli] | 96.3% |
| Medium full | 96.4% |
| Medium q5_0 | 96.4% |
| Medium q5_0 [whisper-cli] | 95.3% |
| Medium q8_0 | 96.4% |
| Medium q8_0 [whisper-cli] | 95.0% |
| Medium English q5_0 en | 95.0% |
| Medium English q5_0 en [whisper-cli] | 95.7% |
| Medium q8_0 en [whisper-cli] | 95.7% |
| Medium full en [whisper-cli] | 95.7% |
| Medium full [whisper-cli] | 94.8% |
| Parakeet V3 full | 96.5% |
| Parakeet V3 F16 full | 96.6% |
| Parakeet V3 Q5 full | 96.6% |
| Parakeet V3 Q6 full | 96.6% |
| Parakeet V3 Q8 q8_0 | 96.6% |
| Small q5_1 | 95.4% |
| Small q5_1 [whisper-cli] | 94.9% |
| Small q8_0 [whisper-cli] | 94.1% |
| Small English q5_1 en [whisper-cli] | 95.4% |
| Small q8_0 en [whisper-cli] | 95.3% |
| Small full en [whisper-cli] | 95.3% |
| Small full [whisper-cli] | 94.3% |
| Tiny q5_1 [whisper-cli] | 87.1% |
| Tiny q8_0 [whisper-cli] | 87.2% |
| Tiny q5_1 en [whisper-cli] | 88.8% |
| Tiny q8_0 en [whisper-cli] | 89.1% |
| Tiny full en [whisper-cli] | 88.9% |
| Tiny full [whisper-cli] | 87.6% |

### English (noisy)

| Model | Accuracy (%) |
| --- | --- |
| Base q5_1 [whisper-cli] | 89.9% |
| Base q8_0 [whisper-cli] | 90.1% |
| Base q5_1 en [whisper-cli] | 92.1% |
| Base q8_0 en [whisper-cli] | 91.8% |
| Base full en [whisper-cli] | 91.8% |
| Base full [whisper-cli] | 90.6% |
| Cohere Transcribe 2 F16 full | 96.6% |
| Cohere Transcribe 2 Nano F16 full | 95.8% |
| Cohere Transcribe 2 Nano Q4_K full | 95.7% |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 95.8% |
| Cohere Transcribe 2 Nano Q5_K full | 95.8% |
| Cohere Transcribe 2 Nano Q6_K full | 95.8% |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 95.8% |
| Cohere Transcribe 2 Q4_K full | 96.5% |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 96.5% |
| Cohere Transcribe 2 Q5_0 q5_0 | 96.5% |
| Cohere Transcribe 2 Q5_K full | 96.6% |
| Cohere Transcribe 2 Q6_K full | 96.6% |
| Cohere Transcribe 2 Q8_0 q8_0 | 96.6% |
| Edda V0.2 F16 full | - |
| Edda V0.2 Q5 q5_0 | - |
| Edda V0.2 Q8 q8_0 | - |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | - |
| Fluid Speech Pro F32 full | 94.7% |
| Fluid Speech Pro full | 94.6% |
| Fluid Speech Pro Q8 q8_0 | 94.7% |
| Hviske V5 Tiny F16 full | - |
| Hviske V5 Tiny Q4 full | - |
| Hviske V5 Tiny Q5 q5_0 | - |
| Hviske V5 Tiny Q6 full | - |
| Hviske V5 Tiny Q8 q8_0 | - |
| Large V1 full | 93.6% |
| Large V1 full [whisper-cli] | 93.7% |
| Large V2 full | 94.0% |
| Large V2 q5_0 | 94.0% |
| Large V2 q5_0 [whisper-cli] | 94.6% |
| Large V2 q8_0 | 94.0% |
| Large V2 q8_0 [whisper-cli] | 94.9% |
| Large V2 full [whisper-cli] | 94.7% |
| Large V3 full | 94.9% |
| Large V3 q5_0 | 94.9% |
| Large V3 q5_0 [whisper-cli] | 94.0% |
| Large V3 Turbo full | 94.7% |
| Large V3 Turbo q5_0 | 94.8% |
| Large V3 Turbo q5_0 [whisper-cli] | 93.8% |
| Large V3 Turbo q8_0 | 94.8% |
| Large V3 Turbo q8_0 [whisper-cli] | 94.8% |
| Large V3 Turbo full [whisper-cli] | 94.7% |
| Large V3 full [whisper-cli] | 93.8% |
| Medium full | 93.2% |
| Medium q5_0 | 93.2% |
| Medium q5_0 [whisper-cli] | 93.3% |
| Medium q8_0 | 93.2% |
| Medium q8_0 [whisper-cli] | 93.4% |
| Medium English q5_0 en | 93.6% |
| Medium English q5_0 en [whisper-cli] | 93.1% |
| Medium q8_0 en [whisper-cli] | 93.0% |
| Medium full en [whisper-cli] | 93.5% |
| Medium full [whisper-cli] | 93.4% |
| Parakeet V3 full | 94.5% |
| Parakeet V3 F16 full | 94.6% |
| Parakeet V3 Q5 full | 94.6% |
| Parakeet V3 Q6 full | 94.6% |
| Parakeet V3 Q8 q8_0 | 94.7% |
| Small q5_1 | 91.1% |
| Small q5_1 [whisper-cli] | 91.1% |
| Small q8_0 [whisper-cli] | 92.1% |
| Small English q5_1 en [whisper-cli] | 93.0% |
| Small q8_0 en [whisper-cli] | 92.7% |
| Small full en [whisper-cli] | 92.8% |
| Small full [whisper-cli] | 92.0% |
| Tiny q5_1 [whisper-cli] | 86.0% |
| Tiny q8_0 [whisper-cli] | 86.8% |
| Tiny q5_1 en [whisper-cli] | 87.5% |
| Tiny q8_0 en [whisper-cli] | 88.1% |
| Tiny full en [whisper-cli] | 87.8% |
| Tiny full [whisper-cli] | 86.4% |

### Spanish

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Base q5_1 [whisper-cli] | 88.9% | N/A |
| Base q8_0 [whisper-cli] | 88.6% | N/A |
| Base q5_1 en [whisper-cli] | 3.8% | N/A |
| Base q8_0 en [whisper-cli] | 3.2% | N/A |
| Base full en [whisper-cli] | 0.8% | N/A |
| Base full [whisper-cli] | 88.4% | N/A |
| Cohere Transcribe 2 F16 full | 97.6% | 98.4% |
| Cohere Transcribe 2 Nano F16 full | 96.9% | 98.0% |
| Cohere Transcribe 2 Nano Q4_K full | 96.9% | 98.0% |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 96.9% | 98.0% |
| Cohere Transcribe 2 Nano Q5_K full | 96.9% | 98.0% |
| Cohere Transcribe 2 Nano Q6_K full | 96.9% | 98.0% |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 96.9% | 98.0% |
| Cohere Transcribe 2 Q4_K full | 97.7% | 98.4% |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 97.7% | 98.4% |
| Cohere Transcribe 2 Q5_0 q5_0 | 97.6% | 98.4% |
| Cohere Transcribe 2 Q5_K full | 97.6% | 98.4% |
| Cohere Transcribe 2 Q6_K full | 97.6% | 98.4% |
| Cohere Transcribe 2 Q8_0 q8_0 | 97.6% | 98.4% |
| Edda V0.2 F16 full | - | N/A |
| Edda V0.2 Q5 q5_0 | - | N/A |
| Edda V0.2 Q8 q8_0 | - | N/A |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | - | N/A |
| Fluid Speech Pro F32 full | 96.8% | 98.0% |
| Fluid Speech Pro full | 96.8% | 98.0% |
| Fluid Speech Pro Q8 q8_0 | 96.7% | 98.0% |
| Hviske V5 Tiny F16 full | - | N/A |
| Hviske V5 Tiny Q4 full | - | N/A |
| Hviske V5 Tiny Q5 q5_0 | - | N/A |
| Hviske V5 Tiny Q6 full | - | N/A |
| Hviske V5 Tiny Q8 q8_0 | - | N/A |
| Large V1 full | 96.3% | 97.6% |
| Large V1 full [whisper-cli] | 95.8% | N/A |
| Large V2 full | 96.7% | 97.8% |
| Large V2 q5_0 | 96.7% | 97.8% |
| Large V2 q5_0 [whisper-cli] | 96.1% | N/A |
| Large V2 q8_0 | 96.7% | 97.8% |
| Large V2 q8_0 [whisper-cli] | 96.1% | N/A |
| Large V2 full [whisper-cli] | 96.1% | N/A |
| Large V3 full | 97.1% | 98.1% |
| Large V3 q5_0 | 97.1% | 98.1% |
| Large V3 q5_0 [whisper-cli] | 97.0% | N/A |
| Large V3 Turbo full | 96.7% | 97.8% |
| Large V3 Turbo q5_0 | 96.7% | 97.8% |
| Large V3 Turbo q5_0 [whisper-cli] | 96.8% | N/A |
| Large V3 Turbo q8_0 | 96.7% | 97.8% |
| Large V3 Turbo q8_0 [whisper-cli] | 96.7% | N/A |
| Large V3 Turbo full [whisper-cli] | 96.7% | N/A |
| Large V3 full [whisper-cli] | 96.5% | N/A |
| Medium full | 96.1% | 97.5% |
| Medium q5_0 | 96.1% | 97.5% |
| Medium q5_0 [whisper-cli] | 95.2% | N/A |
| Medium q8_0 | 96.1% | 97.5% |
| Medium q8_0 [whisper-cli] | 95.2% | N/A |
| Medium English q5_0 en | 13.7% | 42.2% |
| Medium English q5_0 en [whisper-cli] | 9.2% | N/A |
| Medium q8_0 en [whisper-cli] | 10.0% | N/A |
| Medium full en [whisper-cli] | 10.8% | N/A |
| Medium full [whisper-cli] | 95.2% | N/A |
| Parakeet V3 full | 96.3% | 97.7% |
| Parakeet V3 F16 full | 96.2% | 97.6% |
| Parakeet V3 Q5 full | 96.3% | 97.7% |
| Parakeet V3 Q6 full | 96.2% | 97.6% |
| Parakeet V3 Q8 q8_0 | 96.3% | 97.7% |
| Small q5_1 | 93.8% | 96.8% |
| Small q5_1 [whisper-cli] | 94.1% | N/A |
| Small q8_0 [whisper-cli] | 94.0% | N/A |
| Small English q5_1 en [whisper-cli] | 5.7% | N/A |
| Small q8_0 en [whisper-cli] | 10.1% | N/A |
| Small full en [whisper-cli] | 9.0% | N/A |
| Small full [whisper-cli] | 94.0% | N/A |
| Tiny q5_1 [whisper-cli] | 83.5% | N/A |
| Tiny q8_0 [whisper-cli] | 85.0% | N/A |
| Tiny q5_1 en [whisper-cli] | -1.0% | N/A |
| Tiny q8_0 en [whisper-cli] | -2.3% | N/A |
| Tiny full en [whisper-cli] | -1.2% | N/A |
| Tiny full [whisper-cli] | 85.0% | N/A |

### Danish

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Base q5_1 [whisper-cli] | 37.6% | N/A |
| Base q8_0 [whisper-cli] | 38.4% | N/A |
| Base q5_1 en [whisper-cli] | -9.6% | N/A |
| Base q8_0 en [whisper-cli] | -7.9% | N/A |
| Base full en [whisper-cli] | -7.0% | N/A |
| Base full [whisper-cli] | 39.5% | N/A |
| Cohere Transcribe 2 F16 full | - | N/A |
| Cohere Transcribe 2 Nano F16 full | - | N/A |
| Cohere Transcribe 2 Nano Q4_K full | - | N/A |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | - | N/A |
| Cohere Transcribe 2 Nano Q5_K full | - | N/A |
| Cohere Transcribe 2 Nano Q6_K full | - | N/A |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | - | N/A |
| Cohere Transcribe 2 Q4_K full | - | N/A |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | - | N/A |
| Cohere Transcribe 2 Q5_0 q5_0 | - | N/A |
| Cohere Transcribe 2 Q5_K full | - | N/A |
| Cohere Transcribe 2 Q6_K full | - | N/A |
| Cohere Transcribe 2 Q8_0 q8_0 | - | N/A |
| Edda V0.2 F16 full | 92.5% | 95.6% |
| Edda V0.2 Q5 q5_0 | 92.5% | 95.6% |
| Edda V0.2 Q8 q8_0 | 92.5% | 95.6% |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | 90.1% | 92.3% |
| Fluid Speech Pro F32 full | 84.1% | 93.6% |
| Fluid Speech Pro full | 82.9% | 93.1% |
| Fluid Speech Pro Q8 q8_0 | 84.0% | 93.6% |
| Hviske V5 Tiny F16 full | 88.6% | 93.2% |
| Hviske V5 Tiny Q4 full | 88.6% | 93.1% |
| Hviske V5 Tiny Q5 q5_0 | 88.7% | 93.2% |
| Hviske V5 Tiny Q6 full | 88.6% | 93.2% |
| Hviske V5 Tiny Q8 q8_0 | 88.6% | 93.2% |
| Large V1 full | 82.1% | 92.3% |
| Large V1 full [whisper-cli] | 80.7% | N/A |
| Large V2 full | 85.3% | 93.3% |
| Large V2 q5_0 | 85.0% | 93.2% |
| Large V2 q5_0 [whisper-cli] | 83.9% | N/A |
| Large V2 q8_0 | 85.3% | 93.3% |
| Large V2 q8_0 [whisper-cli] | 84.6% | N/A |
| Large V2 full [whisper-cli] | 84.5% | N/A |
| Large V3 full | 87.6% | 94.4% |
| Large V3 q5_0 | 87.4% | 94.4% |
| Large V3 q5_0 [whisper-cli] | 87.1% | N/A |
| Large V3 Turbo full | 86.5% | 94.1% |
| Large V3 Turbo q5_0 | 86.1% | 93.9% |
| Large V3 Turbo q5_0 [whisper-cli] | 85.4% | N/A |
| Large V3 Turbo q8_0 | 86.5% | 94.1% |
| Large V3 Turbo q8_0 [whisper-cli] | 83.2% | N/A |
| Large V3 Turbo full [whisper-cli] | 83.2% | N/A |
| Large V3 full [whisper-cli] | 87.3% | N/A |
| Medium full | 78.8% | 91.1% |
| Medium q5_0 | 78.5% | 91.0% |
| Medium q5_0 [whisper-cli] | 77.1% | N/A |
| Medium q8_0 | 78.7% | 91.1% |
| Medium q8_0 [whisper-cli] | 77.9% | N/A |
| Medium English q5_0 en | - | N/A |
| Medium English q5_0 en [whisper-cli] | -11.4% | N/A |
| Medium q8_0 en [whisper-cli] | -16.3% | N/A |
| Medium full en [whisper-cli] | -13.9% | N/A |
| Medium full [whisper-cli] | 78.2% | N/A |
| Parakeet V3 full | 80.4% | 91.8% |
| Parakeet V3 F16 full | 81.4% | 92.2% |
| Parakeet V3 Q5 full | 81.2% | 92.2% |
| Parakeet V3 Q6 full | 81.5% | 92.2% |
| Parakeet V3 Q8 q8_0 | 81.4% | 92.2% |
| Small q5_1 | 62.5% | 84.5% |
| Small q5_1 [whisper-cli] | 64.3% | N/A |
| Small q8_0 [whisper-cli] | 63.9% | N/A |
| Small English q5_1 en [whisper-cli] | -17.2% | N/A |
| Small q8_0 en [whisper-cli] | -19.3% | N/A |
| Small full en [whisper-cli] | -15.3% | N/A |
| Small full [whisper-cli] | 64.2% | N/A |
| Tiny q5_1 [whisper-cli] | 14.4% | N/A |
| Tiny q8_0 [whisper-cli] | 11.2% | N/A |
| Tiny q5_1 en [whisper-cli] | -26.0% | N/A |
| Tiny q8_0 en [whisper-cli] | -20.7% | N/A |
| Tiny full en [whisper-cli] | -18.7% | N/A |
| Tiny full [whisper-cli] | 14.2% | N/A |

### Hungarian

| Model | Word Accuracy (%) | Char Accuracy (%) |
| --- | --- | --- |
| Base q5_1 [whisper-cli] | 36.4% | N/A |
| Base q8_0 [whisper-cli] | 35.5% | N/A |
| Base q5_1 en [whisper-cli] | -10.2% | N/A |
| Base q8_0 en [whisper-cli] | -10.9% | N/A |
| Base full en [whisper-cli] | -13.8% | N/A |
| Base full [whisper-cli] | 35.3% | N/A |
| Cohere Transcribe 2 F16 full | - | N/A |
| Cohere Transcribe 2 Nano F16 full | - | N/A |
| Cohere Transcribe 2 Nano Q4_K full | - | N/A |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | - | N/A |
| Cohere Transcribe 2 Nano Q5_K full | - | N/A |
| Cohere Transcribe 2 Nano Q6_K full | - | N/A |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | - | N/A |
| Cohere Transcribe 2 Q4_K full | - | N/A |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | - | N/A |
| Cohere Transcribe 2 Q5_0 q5_0 | - | N/A |
| Cohere Transcribe 2 Q5_K full | - | N/A |
| Cohere Transcribe 2 Q6_K full | - | N/A |
| Cohere Transcribe 2 Q8_0 q8_0 | - | N/A |
| Edda V0.2 F16 full | - | N/A |
| Edda V0.2 Q5 q5_0 | - | N/A |
| Edda V0.2 Q8 q8_0 | - | N/A |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | - | N/A |
| Fluid Speech Pro F32 full | 85.5% | 95.6% |
| Fluid Speech Pro full | 84.9% | 95.4% |
| Fluid Speech Pro Q8 q8_0 | 85.5% | 95.6% |
| Hviske V5 Tiny F16 full | - | N/A |
| Hviske V5 Tiny Q4 full | - | N/A |
| Hviske V5 Tiny Q5 q5_0 | - | N/A |
| Hviske V5 Tiny Q6 full | - | N/A |
| Hviske V5 Tiny Q8 q8_0 | - | N/A |
| Large V1 full | 77.3% | 93.1% |
| Large V1 full [whisper-cli] | 82.2% | N/A |
| Large V2 full | 81.0% | 94.2% |
| Large V2 q5_0 | 80.9% | 94.2% |
| Large V2 q5_0 [whisper-cli] | 85.3% | N/A |
| Large V2 q8_0 | 81.0% | 94.2% |
| Large V2 q8_0 [whisper-cli] | 85.2% | N/A |
| Large V2 full [whisper-cli] | 85.3% | N/A |
| Large V3 full | 85.5% | 95.5% |
| Large V3 q5_0 | 85.6% | 95.5% |
| Large V3 q5_0 [whisper-cli] | 85.5% | N/A |
| Large V3 Turbo full | 83.4% | 95.0% |
| Large V3 Turbo q5_0 | 83.0% | 94.9% |
| Large V3 Turbo q5_0 [whisper-cli] | 83.5% | N/A |
| Large V3 Turbo q8_0 | 83.4% | 95.0% |
| Large V3 Turbo q8_0 [whisper-cli] | 87.5% | N/A |
| Large V3 Turbo full [whisper-cli] | 87.4% | N/A |
| Large V3 full [whisper-cli] | 89.5% | N/A |
| Medium full | 73.2% | 92.0% |
| Medium q5_0 | 72.8% | 91.8% |
| Medium q5_0 [whisper-cli] | 78.2% | N/A |
| Medium q8_0 | 73.1% | 91.9% |
| Medium q8_0 [whisper-cli] | 77.9% | N/A |
| Medium English q5_0 en | - | N/A |
| Medium English q5_0 en [whisper-cli] | -32.0% | N/A |
| Medium q8_0 en [whisper-cli] | -27.4% | N/A |
| Medium full en [whisper-cli] | -25.6% | N/A |
| Medium full [whisper-cli] | 78.3% | N/A |
| Parakeet V3 full | 82.4% | 94.2% |
| Parakeet V3 F16 full | 82.7% | 94.3% |
| Parakeet V3 Q5 full | 82.4% | 94.2% |
| Parakeet V3 Q6 full | 82.6% | 94.2% |
| Parakeet V3 Q8 q8_0 | 82.7% | 94.3% |
| Small q5_1 | 56.3% | 85.7% |
| Small q5_1 [whisper-cli] | 59.4% | N/A |
| Small q8_0 [whisper-cli] | 61.0% | N/A |
| Small English q5_1 en [whisper-cli] | -26.3% | N/A |
| Small q8_0 en [whisper-cli] | -23.0% | N/A |
| Small full en [whisper-cli] | -21.9% | N/A |
| Small full [whisper-cli] | 61.8% | N/A |
| Tiny q5_1 [whisper-cli] | 11.7% | N/A |
| Tiny q8_0 [whisper-cli] | 17.9% | N/A |
| Tiny q5_1 en [whisper-cli] | -23.2% | N/A |
| Tiny q8_0 en [whisper-cli] | -30.7% | N/A |
| Tiny full en [whisper-cli] | -24.4% | N/A |
| Tiny full [whisper-cli] | 16.9% | N/A |

## Speed by Condition

### English (clean)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Base q5_1 [whisper-cli] | 120 ms (legacy) |
| Base q8_0 [whisper-cli] | 119 ms (legacy) |
| Base q5_1 en [whisper-cli] | 119 ms (legacy) |
| Base q8_0 en [whisper-cli] | 120 ms (legacy) |
| Base full en [whisper-cli] | 120 ms (legacy) |
| Base full [whisper-cli] | 120 ms (legacy) |
| Cohere Transcribe 2 F16 full | 104 ms |
| Cohere Transcribe 2 Nano F16 full | 39 ms |
| Cohere Transcribe 2 Nano Q4_K full | 26 ms |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 28 ms |
| Cohere Transcribe 2 Nano Q5_K full | 29 ms |
| Cohere Transcribe 2 Nano Q6_K full | 29 ms |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 31 ms |
| Cohere Transcribe 2 Q4_K full | 55 ms |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 56 ms |
| Cohere Transcribe 2 Q5_0 q5_0 | 59 ms |
| Cohere Transcribe 2 Q5_K full | 61 ms |
| Cohere Transcribe 2 Q6_K full | 64 ms |
| Cohere Transcribe 2 Q8_0 q8_0 | 72 ms |
| Edda V0.2 F16 full | - |
| Edda V0.2 Q5 q5_0 | - |
| Edda V0.2 Q8 q8_0 | - |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | - |
| Fluid Speech Pro F32 full | 9 ms |
| Fluid Speech Pro full | 10 ms |
| Fluid Speech Pro Q8 q8_0 | 9 ms |
| Hviske V5 Tiny F16 full | - |
| Hviske V5 Tiny Q4 full | - |
| Hviske V5 Tiny Q5 q5_0 | - |
| Hviske V5 Tiny Q6 full | - |
| Hviske V5 Tiny Q8 q8_0 | - |
| Large V1 full | 184 ms |
| Large V1 full [whisper-cli] | 338 ms (legacy) |
| Large V2 full | 183 ms |
| Large V2 q5_0 | 118 ms |
| Large V2 q5_0 [whisper-cli] | 242 ms (legacy) |
| Large V2 q8_0 | 135 ms |
| Large V2 q8_0 [whisper-cli] | 263 ms (legacy) |
| Large V2 full [whisper-cli] | 341 ms (legacy) |
| Large V3 full | 182 ms |
| Large V3 q5_0 | 117 ms |
| Large V3 q5_0 [whisper-cli] | 199 ms (legacy) |
| Large V3 Turbo full | 105 ms |
| Large V3 Turbo q5_0 | 75 ms |
| Large V3 Turbo q5_0 [whisper-cli] | 165 ms (legacy) |
| Large V3 Turbo q8_0 | 83 ms |
| Large V3 Turbo q8_0 [whisper-cli] | 228 ms (legacy) |
| Large V3 Turbo full [whisper-cli] | 228 ms (legacy) |
| Large V3 full [whisper-cli] | 340 ms (legacy) |
| Medium full | 102 ms |
| Medium q5_0 | 71 ms |
| Medium q5_0 [whisper-cli] | 158 ms (legacy) |
| Medium q8_0 | 79 ms |
| Medium q8_0 [whisper-cli] | 202 ms (legacy) |
| Medium English q5_0 en | 63 ms (legacy) |
| Medium English q5_0 en [whisper-cli] | 156 ms (legacy) |
| Medium q8_0 en [whisper-cli] | 207 ms (legacy) |
| Medium full en [whisper-cli] | 228 ms (legacy) |
| Medium full [whisper-cli] | 227 ms (legacy) |
| Parakeet V3 full | 10 ms |
| Parakeet V3 F16 full | 9 ms |
| Parakeet V3 Q5 full | 12 ms |
| Parakeet V3 Q6 full | 10 ms |
| Parakeet V3 Q8 q8_0 | 9 ms |
| Small q5_1 | 36 ms (legacy) |
| Small q5_1 [whisper-cli] | 92 ms (legacy) |
| Small q8_0 [whisper-cli] | 120 ms (legacy) |
| Small English q5_1 en [whisper-cli] | 120 ms (legacy) |
| Small q8_0 en [whisper-cli] | 121 ms (legacy) |
| Small full en [whisper-cli] | 121 ms (legacy) |
| Small full [whisper-cli] | 120 ms (legacy) |
| Tiny q5_1 [whisper-cli] | 120 ms (legacy) |
| Tiny q8_0 [whisper-cli] | 120 ms (legacy) |
| Tiny q5_1 en [whisper-cli] | 120 ms (legacy) |
| Tiny q8_0 en [whisper-cli] | 119 ms (legacy) |
| Tiny full en [whisper-cli] | 120 ms (legacy) |
| Tiny full [whisper-cli] | 120 ms (legacy) |

### English (noisy)

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Base q5_1 [whisper-cli] | 63 ms (legacy) |
| Base q8_0 [whisper-cli] | 63 ms (legacy) |
| Base q5_1 en [whisper-cli] | 63 ms (legacy) |
| Base q8_0 en [whisper-cli] | 63 ms (legacy) |
| Base full en [whisper-cli] | 63 ms (legacy) |
| Base full [whisper-cli] | 63 ms (legacy) |
| Cohere Transcribe 2 F16 full | 115 ms |
| Cohere Transcribe 2 Nano F16 full | 44 ms |
| Cohere Transcribe 2 Nano Q4_K full | 29 ms |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 32 ms |
| Cohere Transcribe 2 Nano Q5_K full | 32 ms |
| Cohere Transcribe 2 Nano Q6_K full | 32 ms |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 33 ms |
| Cohere Transcribe 2 Q4_K full | 60 ms |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 61 ms |
| Cohere Transcribe 2 Q5_0 q5_0 | 68 ms |
| Cohere Transcribe 2 Q5_K full | 67 ms |
| Cohere Transcribe 2 Q6_K full | 71 ms |
| Cohere Transcribe 2 Q8_0 q8_0 | 80 ms |
| Edda V0.2 F16 full | - |
| Edda V0.2 Q5 q5_0 | - |
| Edda V0.2 Q8 q8_0 | - |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | - |
| Fluid Speech Pro F32 full | 10 ms |
| Fluid Speech Pro full | 10 ms |
| Fluid Speech Pro Q8 q8_0 | 9 ms |
| Hviske V5 Tiny F16 full | - |
| Hviske V5 Tiny Q4 full | - |
| Hviske V5 Tiny Q5 q5_0 | - |
| Hviske V5 Tiny Q6 full | - |
| Hviske V5 Tiny Q8 q8_0 | - |
| Large V1 full | 204 ms |
| Large V1 full [whisper-cli] | 190 ms (legacy) |
| Large V2 full | 203 ms |
| Large V2 q5_0 | 130 ms |
| Large V2 q5_0 [whisper-cli] | 149 ms (legacy) |
| Large V2 q8_0 | 150 ms |
| Large V2 q8_0 [whisper-cli] | 157 ms (legacy) |
| Large V2 full [whisper-cli] | 191 ms (legacy) |
| Large V3 full | 203 ms |
| Large V3 q5_0 | 130 ms |
| Large V3 q5_0 [whisper-cli] | 163 ms (legacy) |
| Large V3 Turbo full | 119 ms |
| Large V3 Turbo q5_0 | 85 ms |
| Large V3 Turbo q5_0 [whisper-cli] | 129 ms (legacy) |
| Large V3 Turbo q8_0 | 93 ms |
| Large V3 Turbo q8_0 [whisper-cli] | 120 ms (legacy) |
| Large V3 Turbo full [whisper-cli] | 121 ms (legacy) |
| Large V3 full [whisper-cli] | 191 ms (legacy) |
| Medium full | 114 ms |
| Medium q5_0 | 78 ms |
| Medium q5_0 [whisper-cli] | 97 ms (legacy) |
| Medium q8_0 | 87 ms |
| Medium q8_0 [whisper-cli] | 108 ms (legacy) |
| Medium English q5_0 en | 82 ms (legacy) |
| Medium English q5_0 en [whisper-cli] | 98 ms (legacy) |
| Medium q8_0 en [whisper-cli] | 108 ms (legacy) |
| Medium full en [whisper-cli] | 124 ms (legacy) |
| Medium full [whisper-cli] | 125 ms (legacy) |
| Parakeet V3 full | 10 ms |
| Parakeet V3 F16 full | 10 ms |
| Parakeet V3 Q5 full | 10 ms |
| Parakeet V3 Q6 full | 10 ms |
| Parakeet V3 Q8 q8_0 | 9 ms |
| Small q5_1 | 37 ms (legacy) |
| Small q5_1 [whisper-cli] | 77 ms (legacy) |
| Small q8_0 [whisper-cli] | 65 ms (legacy) |
| Small English q5_1 en [whisper-cli] | 65 ms (legacy) |
| Small q8_0 en [whisper-cli] | 64 ms (legacy) |
| Small full en [whisper-cli] | 65 ms (legacy) |
| Small full [whisper-cli] | 64 ms (legacy) |
| Tiny q5_1 [whisper-cli] | 63 ms (legacy) |
| Tiny q8_0 [whisper-cli] | 63 ms (legacy) |
| Tiny q5_1 en [whisper-cli] | 63 ms (legacy) |
| Tiny q8_0 en [whisper-cli] | 63 ms (legacy) |
| Tiny full en [whisper-cli] | 63 ms (legacy) |
| Tiny full [whisper-cli] | 63 ms (legacy) |

### Spanish

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Base q5_1 [whisper-cli] | 44 ms (legacy) |
| Base q8_0 [whisper-cli] | 44 ms (legacy) |
| Base q5_1 en [whisper-cli] | 45 ms (legacy) |
| Base q8_0 en [whisper-cli] | 45 ms (legacy) |
| Base full en [whisper-cli] | 45 ms (legacy) |
| Base full [whisper-cli] | 44 ms (legacy) |
| Cohere Transcribe 2 F16 full | 68 ms |
| Cohere Transcribe 2 Nano F16 full | 27 ms |
| Cohere Transcribe 2 Nano Q4_K full | 18 ms |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | 20 ms |
| Cohere Transcribe 2 Nano Q5_K full | 20 ms |
| Cohere Transcribe 2 Nano Q6_K full | 20 ms |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | 20 ms |
| Cohere Transcribe 2 Q4_K full | 38 ms |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | 39 ms |
| Cohere Transcribe 2 Q5_0 q5_0 | 41 ms |
| Cohere Transcribe 2 Q5_K full | 41 ms |
| Cohere Transcribe 2 Q6_K full | 44 ms |
| Cohere Transcribe 2 Q8_0 q8_0 | 48 ms |
| Edda V0.2 F16 full | - |
| Edda V0.2 Q5 q5_0 | - |
| Edda V0.2 Q8 q8_0 | - |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | - |
| Fluid Speech Pro F32 full | 8 ms |
| Fluid Speech Pro full | 8 ms |
| Fluid Speech Pro Q8 q8_0 | 8 ms |
| Hviske V5 Tiny F16 full | - |
| Hviske V5 Tiny Q4 full | - |
| Hviske V5 Tiny Q5 q5_0 | - |
| Hviske V5 Tiny Q6 full | - |
| Hviske V5 Tiny Q8 q8_0 | - |
| Large V1 full | 122 ms |
| Large V1 full [whisper-cli] | 142 ms (legacy) |
| Large V2 full | 122 ms |
| Large V2 q5_0 | 79 ms |
| Large V2 q5_0 [whisper-cli] | 118 ms (legacy) |
| Large V2 q8_0 | 98 ms |
| Large V2 q8_0 [whisper-cli] | 127 ms (legacy) |
| Large V2 full [whisper-cli] | 146 ms (legacy) |
| Large V3 full | 122 ms |
| Large V3 q5_0 | 80 ms |
| Large V3 q5_0 [whisper-cli] | 123 ms (legacy) |
| Large V3 Turbo full | 67 ms |
| Large V3 Turbo q5_0 | 48 ms |
| Large V3 Turbo q5_0 [whisper-cli] | 88 ms (legacy) |
| Large V3 Turbo q8_0 | 53 ms |
| Large V3 Turbo q8_0 [whisper-cli] | 83 ms (legacy) |
| Large V3 Turbo full [whisper-cli] | 84 ms (legacy) |
| Large V3 full [whisper-cli] | 142 ms (legacy) |
| Medium full | 69 ms |
| Medium q5_0 | 49 ms |
| Medium q5_0 [whisper-cli] | 84 ms (legacy) |
| Medium q8_0 | 54 ms |
| Medium q8_0 [whisper-cli] | 84 ms (legacy) |
| Medium English q5_0 en | 46 ms (legacy) |
| Medium English q5_0 en [whisper-cli] | 73 ms (legacy) |
| Medium q8_0 en [whisper-cli] | 71 ms (legacy) |
| Medium full en [whisper-cli] | 89 ms (legacy) |
| Medium full [whisper-cli] | 90 ms (legacy) |
| Parakeet V3 full | 9 ms |
| Parakeet V3 F16 full | 8 ms |
| Parakeet V3 Q5 full | 8 ms |
| Parakeet V3 Q6 full | 8 ms |
| Parakeet V3 Q8 q8_0 | 8 ms |
| Small q5_1 | 24 ms (legacy) |
| Small q5_1 [whisper-cli] | 47 ms (legacy) |
| Small q8_0 [whisper-cli] | 45 ms (legacy) |
| Small English q5_1 en [whisper-cli] | 47 ms (legacy) |
| Small q8_0 en [whisper-cli] | 45 ms (legacy) |
| Small full en [whisper-cli] | 47 ms (legacy) |
| Small full [whisper-cli] | 45 ms (legacy) |
| Tiny q5_1 [whisper-cli] | 44 ms (legacy) |
| Tiny q8_0 [whisper-cli] | 44 ms (legacy) |
| Tiny q5_1 en [whisper-cli] | 44 ms (legacy) |
| Tiny q8_0 en [whisper-cli] | 44 ms (legacy) |
| Tiny full en [whisper-cli] | 44 ms (legacy) |
| Tiny full [whisper-cli] | 44 ms (legacy) |

### Danish

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Base q5_1 [whisper-cli] | 52 ms (legacy) |
| Base q8_0 [whisper-cli] | 52 ms (legacy) |
| Base q5_1 en [whisper-cli] | 55 ms (legacy) |
| Base q8_0 en [whisper-cli] | 53 ms (legacy) |
| Base full en [whisper-cli] | 55 ms (legacy) |
| Base full [whisper-cli] | 52 ms (legacy) |
| Cohere Transcribe 2 F16 full | - |
| Cohere Transcribe 2 Nano F16 full | - |
| Cohere Transcribe 2 Nano Q4_K full | - |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | - |
| Cohere Transcribe 2 Nano Q5_K full | - |
| Cohere Transcribe 2 Nano Q6_K full | - |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | - |
| Cohere Transcribe 2 Q4_K full | - |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | - |
| Cohere Transcribe 2 Q5_0 q5_0 | - |
| Cohere Transcribe 2 Q5_K full | - |
| Cohere Transcribe 2 Q6_K full | - |
| Cohere Transcribe 2 Q8_0 q8_0 | - |
| Edda V0.2 F16 full | 74 ms |
| Edda V0.2 Q5 q5_0 | 53 ms |
| Edda V0.2 Q8 q8_0 | 57 ms |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | 17 ms |
| Fluid Speech Pro F32 full | 8 ms |
| Fluid Speech Pro full | 8 ms |
| Fluid Speech Pro Q8 q8_0 | 8 ms |
| Hviske V5 Tiny F16 full | 22 ms |
| Hviske V5 Tiny Q4 full | 18 ms |
| Hviske V5 Tiny Q5 q5_0 | 18 ms |
| Hviske V5 Tiny Q6 full | 19 ms |
| Hviske V5 Tiny Q8 q8_0 | 19 ms |
| Large V1 full | 136 ms |
| Large V1 full [whisper-cli] | 172 ms (legacy) |
| Large V2 full | 135 ms |
| Large V2 q5_0 | 89 ms |
| Large V2 q5_0 [whisper-cli] | 136 ms (legacy) |
| Large V2 q8_0 | 101 ms |
| Large V2 q8_0 [whisper-cli] | 145 ms (legacy) |
| Large V2 full [whisper-cli] | 171 ms (legacy) |
| Large V3 full | 135 ms |
| Large V3 q5_0 | 89 ms |
| Large V3 q5_0 [whisper-cli] | 139 ms (legacy) |
| Large V3 Turbo full | 73 ms |
| Large V3 Turbo q5_0 | 52 ms |
| Large V3 Turbo q5_0 [whisper-cli] | 96 ms (legacy) |
| Large V3 Turbo q8_0 | 58 ms |
| Large V3 Turbo q8_0 [whisper-cli] | 99 ms (legacy) |
| Large V3 Turbo full [whisper-cli] | 99 ms (legacy) |
| Large V3 full [whisper-cli] | 169 ms (legacy) |
| Medium full | 77 ms |
| Medium q5_0 | 55 ms |
| Medium q5_0 [whisper-cli] | 97 ms (legacy) |
| Medium q8_0 | 60 ms |
| Medium q8_0 [whisper-cli] | 99 ms (legacy) |
| Medium English q5_0 en | - |
| Medium English q5_0 en [whisper-cli] | 102 ms (legacy) |
| Medium q8_0 en [whisper-cli] | 104 ms (legacy) |
| Medium full en [whisper-cli] | 115 ms (legacy) |
| Medium full [whisper-cli] | 102 ms (legacy) |
| Parakeet V3 full | 9 ms |
| Parakeet V3 F16 full | 8 ms |
| Parakeet V3 Q5 full | 9 ms |
| Parakeet V3 Q6 full | 8 ms |
| Parakeet V3 Q8 q8_0 | 8 ms |
| Small q5_1 | 28 ms (legacy) |
| Small q5_1 [whisper-cli] | 51 ms (legacy) |
| Small q8_0 [whisper-cli] | 52 ms (legacy) |
| Small English q5_1 en [whisper-cli] | 62 ms (legacy) |
| Small q8_0 en [whisper-cli] | 56 ms (legacy) |
| Small full en [whisper-cli] | 58 ms (legacy) |
| Small full [whisper-cli] | 52 ms (legacy) |
| Tiny q5_1 [whisper-cli] | 54 ms (legacy) |
| Tiny q8_0 [whisper-cli] | 53 ms (legacy) |
| Tiny q5_1 en [whisper-cli] | 53 ms (legacy) |
| Tiny q8_0 en [whisper-cli] | 53 ms (legacy) |
| Tiny full en [whisper-cli] | 53 ms (legacy) |
| Tiny full [whisper-cli] | 53 ms (legacy) |

### Hungarian

| Model | Transcribe Time / sec Audio |
| --- | --- |
| Base q5_1 [whisper-cli] | 47 ms (legacy) |
| Base q8_0 [whisper-cli] | 47 ms (legacy) |
| Base q5_1 en [whisper-cli] | 48 ms (legacy) |
| Base q8_0 en [whisper-cli] | 48 ms (legacy) |
| Base full en [whisper-cli] | 50 ms (legacy) |
| Base full [whisper-cli] | 47 ms (legacy) |
| Cohere Transcribe 2 F16 full | - |
| Cohere Transcribe 2 Nano F16 full | - |
| Cohere Transcribe 2 Nano Q4_K full | - |
| Cohere Transcribe 2 Nano Q5_0 q5_0 | - |
| Cohere Transcribe 2 Nano Q5_K full | - |
| Cohere Transcribe 2 Nano Q6_K full | - |
| Cohere Transcribe 2 Nano Q8_0 q8_0 | - |
| Cohere Transcribe 2 Q4_K full | - |
| Cohere Transcribe 2 Q4_K/Q5_K mix full | - |
| Cohere Transcribe 2 Q5_0 q5_0 | - |
| Cohere Transcribe 2 Q5_K full | - |
| Cohere Transcribe 2 Q6_K full | - |
| Cohere Transcribe 2 Q8_0 q8_0 | - |
| Edda V0.2 F16 full | - |
| Edda V0.2 Q5 q5_0 | - |
| Edda V0.2 Q8 q8_0 | - |
| Ekko V1 Tiny Q5 q5_0 [parakeet-cli] | - |
| Fluid Speech Pro F32 full | 9 ms |
| Fluid Speech Pro full | 8 ms |
| Fluid Speech Pro Q8 q8_0 | 8 ms |
| Hviske V5 Tiny F16 full | - |
| Hviske V5 Tiny Q4 full | - |
| Hviske V5 Tiny Q5 q5_0 | - |
| Hviske V5 Tiny Q6 full | - |
| Hviske V5 Tiny Q8 q8_0 | - |
| Large V1 full | 137 ms |
| Large V1 full [whisper-cli] | 174 ms (legacy) |
| Large V2 full | 135 ms |
| Large V2 q5_0 | 90 ms |
| Large V2 q5_0 [whisper-cli] | 146 ms (legacy) |
| Large V2 q8_0 | 102 ms |
| Large V2 q8_0 [whisper-cli] | 148 ms (legacy) |
| Large V2 full [whisper-cli] | 174 ms (legacy) |
| Large V3 full | 136 ms |
| Large V3 q5_0 | 90 ms |
| Large V3 q5_0 [whisper-cli] | 141 ms (legacy) |
| Large V3 Turbo full | 71 ms |
| Large V3 Turbo q5_0 | 51 ms |
| Large V3 Turbo q5_0 [whisper-cli] | 86 ms (legacy) |
| Large V3 Turbo q8_0 | 55 ms |
| Large V3 Turbo q8_0 [whisper-cli] | 88 ms (legacy) |
| Large V3 Turbo full [whisper-cli] | 91 ms (legacy) |
| Large V3 full [whisper-cli] | 173 ms (legacy) |
| Medium full | 79 ms |
| Medium q5_0 | 56 ms |
| Medium q5_0 [whisper-cli] | 95 ms (legacy) |
| Medium q8_0 | 61 ms |
| Medium q8_0 [whisper-cli] | 95 ms (legacy) |
| Medium English q5_0 en | - |
| Medium English q5_0 en [whisper-cli] | 89 ms (legacy) |
| Medium q8_0 en [whisper-cli] | 91 ms (legacy) |
| Medium full en [whisper-cli] | 98 ms (legacy) |
| Medium full [whisper-cli] | 107 ms (legacy) |
| Parakeet V3 full | 9 ms |
| Parakeet V3 F16 full | 8 ms |
| Parakeet V3 Q5 full | 9 ms |
| Parakeet V3 Q6 full | 8 ms |
| Parakeet V3 Q8 q8_0 | 8 ms |
| Small q5_1 | 28 ms (legacy) |
| Small q5_1 [whisper-cli] | 48 ms (legacy) |
| Small q8_0 [whisper-cli] | 49 ms (legacy) |
| Small English q5_1 en [whisper-cli] | 52 ms (legacy) |
| Small q8_0 en [whisper-cli] | 52 ms (legacy) |
| Small full en [whisper-cli] | 52 ms (legacy) |
| Small full [whisper-cli] | 52 ms (legacy) |
| Tiny q5_1 [whisper-cli] | 48 ms (legacy) |
| Tiny q8_0 [whisper-cli] | 47 ms (legacy) |
| Tiny q5_1 en [whisper-cli] | 54 ms (legacy) |
| Tiny q8_0 en [whisper-cli] | 52 ms (legacy) |
| Tiny full en [whisper-cli] | 52 ms (legacy) |
| Tiny full [whisper-cli] | 48 ms (legacy) |
