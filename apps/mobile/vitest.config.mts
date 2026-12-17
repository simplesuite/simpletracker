import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['src/**/*.test.ts'],
        // Pin the time zone so local-time reminder maths is the same everywhere.
        globalSetup: ['./vitest.global-setup.mts'],
    },
});
