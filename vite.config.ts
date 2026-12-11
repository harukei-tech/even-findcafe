import { defineConfig } from 'vite';

export default defineConfig({
  // Even App の WebView は ehpk 内のファイルを相対パスで読むため base は './'
  base: './',
  server: {
    // コンテナ内では WSL からの bind mount の変更通知が届かないことがあるのでポーリングする
    watch: process.env.VITE_USE_POLLING ? { usePolling: true, interval: 300 } : undefined,
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
  },
});
