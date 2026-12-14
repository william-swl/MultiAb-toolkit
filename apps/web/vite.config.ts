import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { version } from './package.json';

function releaseTag() {
  const packageTag = 'v' + version;
  if (process.env.GITHUB_EVENT_NAME !== 'release') return packageTag;
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8'));
  if (event.action !== 'published' || event.release?.draft) return packageTag;
  const tag = event.release?.tag_name;
  if (tag !== packageTag || process.env.GITHUB_REF !== 'refs/tags/' + tag ||
      execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim() !== process.env.GITHUB_SHA) {
    throw new Error('Release tag, package version or checked-out commit mismatch');
  }
  return packageTag;
}

export default defineConfig({
  server: { proxy: { '/v1': 'http://127.0.0.1:8274', '/healthz': 'http://127.0.0.1:8274' } },
  define: { __RELEASE_TAG__: JSON.stringify(releaseTag()) },
  optimizeDeps: { include: ['jspdf', 'svg2pdf.js', 'read-excel-file/web-worker'] },
});
