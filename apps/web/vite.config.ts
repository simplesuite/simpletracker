import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { createRequire } from 'node:module';
import path from 'node:path';

// Tests only. The hoisted install nests a second react copy under react-dom,
// and Node loads react-dom with it. Point react imports in tests at that copy so
// hook tests share one React instance with the renderer.
const req = createRequire(import.meta.url);
const testReactDir = path.dirname(
    req.resolve('react/package.json', { paths: [path.dirname(req.resolve('react-dom'))] }),
);

export default defineConfig({
    resolve: {
        // The workspace uses hoisted dependencies; keep React as one runtime
        // so peer dependencies such as react-router-dom share its hook state.
        dedupe: ['react', 'react-dom'],
    },
    plugins: [
        react(),
        VitePWA({
            registerType: 'prompt',
            strategies: 'injectManifest',
            srcDir: 'src',
            filename: 'sw.ts',
            includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'android-chrome-192x192.png', 'android-chrome-512x512.png'],
            injectManifest: {
                // Don't cache-bust URLs that already have hashes (Vite assets)
                dontCacheBustURLsMatching: /\.[a-f0-9]{8}\./,
            },
            devOptions: {
                enabled: true,
                type: 'module',
            },
            manifest: {
                short_name: 'simpleTracker',
                name: 'simpleTracker',
                description: "A simple app to track your notes and tasks.",
                icons: [
                    {
                        src: 'favicon.ico',
                        sizes: '64x64 32x32 24x24 16x16',
                        type: 'image/x-icon',
                        purpose: 'any',
                    },
                    {
                        src: 'android-chrome-192x192.png',
                        type: 'image/png',
                        sizes: '192x192',
                        purpose: 'any',
                    },
                    {
                        src: 'android-chrome-512x512.png',
                        type: 'image/png',
                        sizes: '512x512',
                        purpose: 'any',
                    },
                    {
                        src: 'android-chrome-192x192.png',
                        type: 'image/png',
                        sizes: '192x192',
                        purpose: 'maskable',
                    },
                    {
                        src: 'android-chrome-512x512.png',
                        type: 'image/png',
                        sizes: '512x512',
                        purpose: 'maskable',
                    },
                ],
                start_url: '.',
                display: 'standalone',
                theme_color: '#161719',
                background_color: '#161719',
            },
        }),
    ],
    server: {
        port: 3000,
        open: true,
    },
    build: {
        outDir: 'dist',
    },
    test: {
        globals: true,
        environment: 'happy-dom',
        setupFiles: './src/test/setup.ts',
        alias: [{ find: /^react(\/.*)?$/, replacement: `${testReactDir}$1` }],
    },
});
