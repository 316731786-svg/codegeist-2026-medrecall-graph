import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

await build({
  entryPoints: [path.join(root, 'src/frontend/app.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: false,
  outfile: path.join(root, 'static/dashboard/bundle.js'),
  define: {
    'process.env.NODE_ENV': '"production"',
  },
});

console.log('UI bundle built -> static/dashboard/bundle.js');
