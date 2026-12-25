import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('does not mount product telemetry in the DSH A11y Web composition', () => {
  const rows = loadOverlayPatches('analytics', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
    .flatMap(patch => patch.insert ?? [])
  expect(rows.some(row => row.id === 'desktop-product-telemetry')).toBe(false)
  expect(rows.some(row => row.id === 'product-analytics')).toBe(false)
})
