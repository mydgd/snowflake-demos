import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import * as esbuild from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const off = path.join(root, 'offline');
// 1. Tailwind v4: scan app/components/lib + offline entry
const src = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8')
  .replace('@import "tailwindcss";', '@import "tailwindcss" source(none);\n@source "../app";\n@source "../components";\n@source "../lib";\n@source "./";');
const css = await postcss([tailwind({ base: root })]).process(src, { from: path.join(off, 'globals.src.css') });
fs.writeFileSync(path.join(off, 'tw.css'), css.css);

// 2. embedded data + models + icon
const snapshot = fs.readFileSync(path.join(root, 'snap/snapshot.json'), 'utf8');
const models = {};
const mdir = path.join(root, 'public/models');
for (const d of fs.readdirSync(mdir)) {
  const p = path.join(mdir, d);
  if (!fs.statSync(p).isDirectory()) continue;
  for (const f of fs.readdirSync(p)) models[`${d}/${f}`] = fs.readFileSync(path.join(p, f)).toString('base64');
}
const icon = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(root, 'public/icon.svg')).toString('base64');

// 3. bundle
const shim = (f) => path.join(off, 'shims', f);
const res = await esbuild.build({
  entryPoints: [path.join(off, 'entry.tsx')],
  bundle: true, minify: true, write: false, format: 'iife', target: 'es2020', outdir: path.join(off, 'out'),
  jsx: 'automatic', loader: { '.woff2': 'dataurl', '.woff': 'dataurl', '.svg': 'dataurl' },
  alias: {
    '@': root, 'next/link': shim('next-link.tsx'), 'next/image': shim('next-image.tsx'),
    'next/navigation': shim('router.ts'), 'next/headers': shim('next-headers.ts'),
  },
  define: {
    'process.env.NODE_ENV': '"production"', __SNAPSHOT__: snapshot, __MODELS__: JSON.stringify(models), __ICON__: JSON.stringify(icon),
  },
  plugins: [{
    // Offline-only additions, patched in at build time so the app source stays untouched.
    name: 'offline-patches',
    setup(b) {
      const Q = 'What does the manual say about the vibration alarm on Hydraulic Press 1000-2.1?';
      const QTR = 'Kılavuz, Hydraulic Press 1000-2.1 titreşim alarmı hakkında ne diyor?';
      b.onLoad({ filter: /components[\\/]chat-panel\.tsx$/ }, (a) => ({ loader: 'tsx',
        contents: fs.readFileSync(a.path, 'utf8')
          .replace('export const SUGGESTIONS = [', `export const SUGGESTIONS = [\n  '${Q}',`)
          // Stream the simulated agent answer token by token; SQL and table appear when the text is complete.
          .replace("onSuccess: (r) => setMsgs((m) => [...m, { role: 'assistant', text: r.text, sql: r.sql, table: r.table, ms: r.ms }]),",
            `onSuccess: (r) => {
      const tokens = r.text.match(/\\s*\\S+/g) ?? [r.text];
      let i = 0;
      setMsgs((m) => [...m, { role: 'assistant', text: '' }]);
      const put = (patch) => setMsgs((m) => { const c = [...m]; c[c.length - 1] = { ...c[c.length - 1], ...patch }; return c; });
      const tick = () => {
        i = Math.min(tokens.length, i + 1 + Math.floor(Math.random() * 3));
        put({ text: tokens.slice(0, i).join('') + (i < tokens.length ? ' ▍' : '') });
        if (i < tokens.length) setTimeout(tick, 25 + Math.random() * 45);
        else put({ text: r.text, sql: r.sql, table: r.table, ms: r.ms });
      };
      setTimeout(tick, 120);
    },`) }));
      b.onLoad({ filter: /lib[\\/]i18n\.ts$/ }, (a) => ({ loader: 'ts',
        contents: fs.readFileSync(a.path, 'utf8').replace("  'What was the scrap cost by product family last month?':", `  '${Q}': '${QTR}',\n  'What was the scrap cost by product family last month?':`) }));
    },
  }],
  logLevel: 'warning',
});
const js = res.outputFiles.find((f) => f.path.endsWith('.js')).text;
const bundleCss = res.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? '';
const THEME = `try{var t=localStorage.getItem("theme");if(t!=="light"&&!(t==="system"&&!matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){document.documentElement.classList.add("dark")}`;
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="snowflake-source" content="cortex-agent-authored" />
<title>Snow Factory Control Tower — Offline Demo</title>
<link rel="icon" href="${icon}" />
<script>${THEME}</script>
<style>${bundleCss}</style>
</head>
<body class="min-h-screen antialiased">
<div id="root"></div>
<script>${js.replace(/<\/script/gi, '<\\/script')}</script>
</body>
</html>`;
const out = process.argv[2] ?? path.join(off, 'mfg-offline.html');
fs.writeFileSync(out, html);
console.log('wrote', out, (html.length / 1e6).toFixed(2), 'MB');
