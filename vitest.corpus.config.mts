import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['packages/core/acceptance/abml-corpus.acceptance.ts'] } });
