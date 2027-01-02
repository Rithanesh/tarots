import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  resolve: { alias: { '@shared': resolve('shared'), '@': resolve('src') } },
  test: { include: ['tests/**/*.test.{ts,tsx}'], environment: 'node', testTimeout: 20000 }
})
