import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        globals: true,
        environment: 'happy-dom',
        setupFiles: ['./test/setup.ts'],
        // Run in a time zone with daylight saving so date maths is tested across it.
        globalSetup: ['./test/global-setup.ts'],
    },
});
