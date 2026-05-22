import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/efp.ts', 'src/extension.ts', 'src/launcher.ts'],
  format: ['esm'],
  target: 'node20',
  dts: true,
  sourcemap: true,
  clean: true
})
