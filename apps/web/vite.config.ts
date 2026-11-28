import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: { include: ['jspdf', 'svg2pdf.js', 'read-excel-file/web-worker'] },
});
