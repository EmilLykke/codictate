# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = [
#     "voxcpm==2.0.3",
#     "torch==2.11.0",
#     "torchaudio==2.11.0",
#     "torchcodec==0.11.1",
#     "soundfile==0.13.1",
#     "soxr==1.1.0",
# ]
#
# [tool.uv]
# # Everything not pinned above resolves as of voxcpm 2.0.3's release day.
# exclude-newer = "2026-05-12T00:00:00Z"
# ///
"""Generate the Term Test's synthetic audio with VoxCPM2.

Reads benchmarks/term-test/v<version>/sentences.json, speaks every sentence in one
of several designed voices, writes 16 kHz mono 16-bit WAVs to
benchmarks/datasets/termtest/v<version>/<lang>/<sentenceId>.wav and records each
clip (sha256, voice, seed) in benchmarks/term-test/v<version>/audio-lock.json.

    uv run benchmarks/term-test/generate-audio.py --dry-run
    uv run benchmarks/term-test/generate-audio.py
    uv run benchmarks/term-test/generate-audio.py --only en-014,da-007 --seed 2000 --force

Maintainer-run on a Mac, never in CI. See benchmarks/term-test/README.md for the
whole flow, including publishing the audio to Hugging Face.

English voices are designed from a text description (VoxCPM2's Voice Design: the
description goes in parentheses before the text). Danish Voice Design drifted toward
Swedish and German accents, so the Danish voices are cloned instead (VoxCPM2's prompt
continuation) from four FLEURS da_dk test-split speakers (CC BY 4.0), which needs
FLEURS da_dk on disk. All eight voices are reserved for the Term Test: Codictator
training data must never reuse these descriptions or these FLEURS speakers.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import sys
from dataclasses import dataclass
from pathlib import Path

TERM_TEST_VERSION = 1
SCRIPT_DIR = Path(__file__).resolve().parent
DATASETS_DIR = SCRIPT_DIR.parent / "datasets"

HF_DATASET_REPO = "emillykkegrann/codictate-term-test"
VOXCPM_MODEL_REPO = "openbmb/VoxCPM2"
# The model commit the audio was generated with. Bump it deliberately, never float.
VOXCPM_MODEL_REVISION = "7936080b41163874f38610f46f438e2c0757f9fd"
VOXCPM_PACKAGE = "voxcpm==2.0.3"

TARGET_SAMPLE_RATE = 16_000
DEFAULT_SEED = 1000
# VoxCPM2's own defaults, written out so a library default change cannot move them.
CFG_VALUE = 2.0
INFERENCE_TIMESTEPS = 10

LANGUAGES = ("en", "da")


@dataclass(frozen=True)
class Voice:
    id: str
    description: str
    # Cloned voices: a FLEURS clip (relative to benchmarks/datasets/) and its exact
    # transcript, used as VoxCPM2's continuation prompt. None for designed voices.
    prompt_clip: str | None = None
    prompt_text: str | None = None


# Four per language, assigned round-robin over the sentences in id order, so every
# voice reads sentences from the whole list. Descriptions are in English, which is
# how VoxCPM2's own Voice Design examples are written; the sentence text sets the
# spoken language.
VOICES: dict[str, tuple[Voice, ...]] = {
    "en": (
        Voice("en-a", "A woman in her thirties with an American accent, calm and clear, at a natural dictation pace"),
        Voice("en-b", "A man in his forties with a British accent, brisk and matter-of-fact"),
        Voice("en-c", "A young woman with an Australian accent, relaxed and casual"),
        Voice("en-d", "An older man with a deep, warm voice, unhurried and steady"),
    ),
    "da": (
        # FLEURS labels every da_dk test speaker MALE; the women were found by pitch
        # (median F0 186 and 174 Hz). The two men read different sentences at 85 Hz and
        # a typical male pitch, so they are different speakers.
        Voice(
            "da-a",
            "FLEURS da_dk woman (cloned)",
            "fleurs/da_dk/audio/test/13241244912684439485.wav",
            "Det har givet os toget, bilen og mange andre transportmidler.",
        ),
        Voice(
            "da-b",
            "FLEURS da_dk man (cloned)",
            "fleurs/da_dk/audio/test/12149430079508542992.wav",
            "Som i alle sydafrikanske nationalparker er der daglige bevarelses- og adgangsgebyrer til parken.",
        ),
        Voice(
            "da-c",
            "FLEURS da_dk woman (cloned)",
            "fleurs/da_dk/audio/test/8825639604970004438.wav",
            "I det varme klima i Mellemøsten var huset ikke så vigtigt.",
        ),
        Voice(
            "da-d",
            "FLEURS da_dk man, low voice (cloned)",
            "fleurs/da_dk/audio/test/14714232569743650926.wav",
            "Samme måned kørte et andet fly for langt på en landingsbane i Mashhad og ramte en mur, hvilket førte til sytten dødsfald.",
        ),
    ),
}


@dataclass(frozen=True)
class Job:
    sentence_id: str
    language: str
    text: str
    voice: Voice
    seed: int
    # Relative to benchmarks/datasets/, so it is also the clipId: termtest/v1/en/en-001.wav.
    # The HF dataset repo holds the same file at this path minus its "termtest/" prefix.
    path: str

    @property
    def target(self) -> Path:
        return DATASETS_DIR / self.path


def fail(message: str) -> None:
    print(f"generate-audio: {message}", file=sys.stderr)
    raise SystemExit(1)


def load_sentences(version: int) -> list[dict]:
    path = SCRIPT_DIR / f"v{version}" / "sentences.json"
    if not path.exists():
        fail(f"{path} not found")
    sentences = json.loads(path.read_text(encoding="utf-8"))
    seen: set[str] = set()
    for s in sentences:
        if s["language"] not in LANGUAGES:
            fail(f"{s['id']}: language {s['language']!r} has no voices")
        if s["id"] in seen:
            fail(f"duplicate sentence id {s['id']}")
        seen.add(s["id"])
    return sorted(sentences, key=lambda s: (s["language"], s["id"]))


def plan_jobs(sentences: list[dict], version: int, base_seed: int, only: set[str] | None) -> list[Job]:
    jobs: list[Job] = []
    for language in LANGUAGES:
        voices = VOICES[language]
        in_language = [s for s in sentences if s["language"] == language]
        for index, s in enumerate(in_language):
            if only is not None and s["id"] not in only:
                continue
            jobs.append(
                Job(
                    sentence_id=s["id"],
                    language=language,
                    text=s["text"],
                    voice=voices[index % len(voices)],
                    seed=base_seed + index,
                    path=f"termtest/v{version}/{language}/{s['id']}.wav",
                )
            )
    return jobs


def load_lock(version: int) -> tuple[Path, dict]:
    path = SCRIPT_DIR / f"v{version}" / "audio-lock.json"
    if path.exists():
        lock = json.loads(path.read_text(encoding="utf-8"))
    else:
        lock = {"hfRepo": HF_DATASET_REPO, "hfRevision": None, "engine": None, "clips": []}
    return path, lock


def pick_device(requested: str) -> str:
    import torch

    if requested != "auto":
        return requested
    if torch.backends.mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


def to_pcm16(wav, source_rate: int):
    import numpy as np
    import soxr

    audio = np.asarray(wav, dtype=np.float32)
    if audio.ndim > 1:
        audio = audio.mean(axis=-1)
    if source_rate != TARGET_SAMPLE_RATE:
        audio = soxr.resample(audio, source_rate, TARGET_SAMPLE_RATE, quality="VHQ")
    audio = np.clip(audio, -1.0, 1.0)
    return np.round(audio * 32767.0).astype(np.int16)


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def seed_everything(seed: int) -> None:
    import numpy as np
    import torch

    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)


def generate(jobs: list[Job], device: str) -> list[dict]:
    import soundfile as sf
    from huggingface_hub import snapshot_download
    from voxcpm import VoxCPM

    model_dir = snapshot_download(repo_id=VOXCPM_MODEL_REPO, revision=VOXCPM_MODEL_REVISION)
    # optimize=False: torch.compile only works on CUDA, and it would also run a warmup generation.
    model = VoxCPM.from_pretrained(model_dir, load_denoiser=False, optimize=False, device=device)
    source_rate = model.tts_model.sample_rate

    clips: list[dict] = []
    for n, job in enumerate(jobs, start=1):
        print(f"[{n}/{len(jobs)}] {job.sentence_id} ({job.voice.id}, seed {job.seed})", file=sys.stderr)
        seed_everything(job.seed)
        if job.voice.prompt_clip is None:
            voice_args = {"text": f"({job.voice.description}){job.text}"}
        else:
            prompt_wav = DATASETS_DIR / job.voice.prompt_clip
            if not prompt_wav.exists():
                fail(f"{job.voice.id} clones {prompt_wav}, which is missing: download FLEURS da_dk first")
            voice_args = {
                "text": job.text,
                "prompt_wav_path": str(prompt_wav),
                "prompt_text": job.voice.prompt_text,
            }
        wav = model.generate(
            **voice_args,
            cfg_value=CFG_VALUE,
            inference_timesteps=INFERENCE_TIMESTEPS,
        )
        job.target.parent.mkdir(parents=True, exist_ok=True)
        sf.write(job.target, to_pcm16(wav, source_rate), TARGET_SAMPLE_RATE, subtype="PCM_16")
        clips.append(
            {
                "sentenceId": job.sentence_id,
                "language": job.language,
                "path": job.path,
                "sha256": sha256_of(job.target),
                "voice": job.voice.id,
                "seed": job.seed,
            }
        )
    return clips


def write_lock(path: Path, lock: dict, new_clips: list[dict]) -> None:
    replaced = {c["sentenceId"] for c in new_clips}
    kept = [c for c in lock.get("clips", []) if c["sentenceId"] not in replaced]
    lock["clips"] = sorted(kept + new_clips, key=lambda c: (c["language"], c["sentenceId"]))
    lock["hfRepo"] = lock.get("hfRepo") or HF_DATASET_REPO
    # New audio is not what any published commit holds, so the pin no longer applies.
    lock["hfRevision"] = None
    lock["engine"] = (
        f"VoxCPM2 ({VOXCPM_PACKAGE}, {VOXCPM_MODEL_REPO}@{VOXCPM_MODEL_REVISION}, "
        f"en Voice Design, da cloned from FLEURS da_dk, cfg {CFG_VALUE}, {INFERENCE_TIMESTEPS} steps, {TARGET_SAMPLE_RATE} Hz mono s16)"
    )
    path.write_text(json.dumps(lock, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate the Term Test's synthetic audio with VoxCPM2.")
    parser.add_argument("--version", type=int, default=TERM_TEST_VERSION, help="Term Test version (default %(default)s)")
    parser.add_argument("--only", help="comma-separated sentence ids to (re)generate; the rest of the lock is kept")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED, help="base seed; a clip's seed is base + its index in its language (default %(default)s)")
    parser.add_argument("--device", default="auto", choices=["auto", "mps", "cuda", "cpu"], help="default: mps when available")
    parser.add_argument("--force", action="store_true", help="overwrite WAVs that already exist")
    parser.add_argument("--dry-run", action="store_true", help="print what would be generated and write nothing")
    args = parser.parse_args()

    sentences = load_sentences(args.version)
    only = {s.strip() for s in args.only.split(",") if s.strip()} if args.only else None
    if only is not None:
        unknown = only - {s["id"] for s in sentences}
        if unknown:
            fail(f"unknown sentence ids: {', '.join(sorted(unknown))}")
    jobs = plan_jobs(sentences, args.version, args.seed, only)
    if not jobs:
        fail("no sentences to generate")

    existing = [job for job in jobs if job.target.exists()]
    if existing and not args.force:
        fail(
            f"{len(existing)} WAV(s) already exist (first: {existing[0].target}). "
            "Pass --force to overwrite them."
        )

    if args.dry_run:
        for job in jobs:
            flag = " (overwrite)" if job.target.exists() else ""
            print(f"{job.path}  voice={job.voice.id}  seed={job.seed}{flag}")
        print(f"{len(jobs)} clip(s); nothing written (--dry-run).", file=sys.stderr)
        return

    lock_path, lock = load_lock(args.version)
    device = pick_device(args.device)
    print(f"Generating {len(jobs)} clip(s) on {device}.", file=sys.stderr)
    clips = generate(jobs, device)
    write_lock(lock_path, lock, clips)
    print(
        f"Wrote {len(clips)} clip(s) and {lock_path}. hfRevision is now null: listen, publish and pin "
        "(benchmarks/term-test/README.md).",
        file=sys.stderr,
    )


if __name__ == "__main__":
    main()
