// Electrobun 1.18.1 ships its macOS CLI binary with an invalid ad-hoc signature
// ("code or signature have been modified"; byte-identical to the release asset).
// Recent macOS versions SIGKILL it on launch, and electrobun's node wrapper maps
// the signal to exit 0, so `electrobun dev` silently does nothing. Re-sign the
// binary ad hoc after install. No-op off macOS, when the binary is missing, or
// when its signature already verifies.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

if (process.platform !== 'darwin') process.exit(0)

const dir = join(import.meta.dir, '..', 'node_modules', 'electrobun')
for (const path of [join(dir, 'bin', 'electrobun'), join(dir, '.cache', 'electrobun')]) {
  if (!existsSync(path)) continue
  const verify = Bun.spawnSync(['codesign', '--verify', path], { stderr: 'pipe' })
  if (verify.exitCode === 0) continue
  const sign = Bun.spawnSync(['codesign', '-f', '-s', '-', path], { stderr: 'pipe' })
  if (sign.exitCode === 0) console.log(`[resign-electrobun-cli] re-signed ${path}`)
  else console.warn(`[resign-electrobun-cli] could not re-sign ${path}: ${sign.stderr.toString().trim()}`)
}
