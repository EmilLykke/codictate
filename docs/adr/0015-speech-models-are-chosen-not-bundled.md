# Speech Models are chosen and downloaded, never bundled

Accepted 2026-12-09, from codictate#110.

The desktop app shipped Large V3 Turbo q5 (`large-v3-turbo-q5_0`, 574 MB) inside the signed app bundle, so a Dictation worked on first launch with no download. It was also the heal pass's fallback (ADR-0005). The cost showed up in #110: a user who moved to Parakeet and Large V3 Turbo q8 could remove both of those but not q5, because a file inside the signed bundle cannot be deleted. Deleting it breaks the code signature seal, a standard user often cannot write to `/Applications`, and every update puts it back. So no Remove button on a bundled Speech Model can free space.

The decision is that **no Speech Model ships with the app**. Choosing a Speech Model is the first onboarding screen, before the macOS permission screen and before the first onboarding step on Windows. It offers three fixed Speech Models: Large V3 Turbo q5 (preselected), Cohere Transcribe 2 Nano Q4_K and Fluid Speech Pro, with Parakeet V3 in place of Fluid Speech Pro on Windows, where Fluid Speech Pro is not offered. A "Browse all models" link below them reaches every other Speech Model. The choice cannot be skipped, and choosing starts the download. A download that fails while the macOS permission screen would show brings the choice screen back with the error and Retry, so the user can retry or pick another. The mandatory try-out Dictation step waits for that download (progress, then Retry on failure), so nobody leaves onboarding without an Installed Speech Model and one real Dictation. Every Installed Speech Model can be removed, and the user may have none. This is how the iOS app already works.

## Considered Options

- **Keep bundling, and let Remove hide the Speech Model.** Rejected. It fixes the missing button but frees no space, and space is why a user removes weights.
- **Keep bundling, and move the file out of the bundle on first launch.** Rejected. It modifies the signed bundle on the user's machine (Gatekeeper, TCC and the updater all have to tolerate that), needs write access to `/Applications`, and has to be repeated after every update.
- **Keep bundling, and copy the file to Application Support on first launch.** Rejected. It doubles the 574 MB, and removing the copy still frees nothing.
- **Download a default Speech Model silently during onboarding, without a choice.** Rejected. A silent default is how #110 happened: the user carried a model they never chose. A choice with a preselected option costs one click.

## Consequences

- First launch needs a network connection. The installer is about 574 MB smaller.
- Zero Installed Speech Models is a valid state. A Dictation, File Transcription or `codictate transcribe` in that state is blocked with `no_speech_model_installed` and reported like every blocked Dictation (error chime when Sound Effects is on, tray error, notification). There is no fallback, and the heal pass leaves the selection empty instead of resetting it to a bundled default.
- Removing the only Installed Speech Model warns in the window. The command line does not warn.
- Users upgrading from a bundled build whose Dictation or File Transcription selection names `large-v3-turbo-q5_0` get it downloaded at boot, the way a selected Speech Model with a pending update is.
- The command-line contract drops the `model_bundled` error code and the `bundled` field (`docs/CLI.md`).
