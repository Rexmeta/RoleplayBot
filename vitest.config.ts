import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    // FFmpeg/media tests otherwise contend for this workspace's limited CPU.
    maxWorkers: 1,
    environment: 'node',
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      // Downloaded/generated external projects are not this application's tests.
      '**/generated-artifacts/**',
      '**/.local/avatarrouter-stt-pr/**',
      '**/.local/avatarrouter-user-speech-pr/**',
      // This independently tested router clone uses node:test, not Vitest.
      '**/.local/avatarrouter-connection/**',
      '**/*.smoke.test.ts',
    ],
    environmentMatchGlobs: [
      ['tests/client/**', 'happy-dom'],
      ['client/src/**/__tests__/**', 'happy-dom'],
    ],
    setupFiles: ['tests/setup.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'server/services/voice/geminiMessageHandler.ts',
        'server/services/voice/geminiReconnector.ts',
        'server/services/voice/clientMessageHandler.ts',
        'client/src/hooks/useAudioPlayback.ts',
        'client/src/hooks/useVoiceActivityDetection.ts',
        'client/src/components/report/generatePrintableContent.ts',
        'client/src/components/report/reportUtils.ts',
        'client/src/components/report/reportStyles.ts',
      ],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve('./client/src'),
      '@shared': path.resolve('./shared'),
    },
  },
});
