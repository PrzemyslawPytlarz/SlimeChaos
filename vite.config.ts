import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, Plugin } from 'vite';

/**
 * Generates static folder index.html copies (/host, /game, /join, /controller, /codex)
 * AND a GitHub Pages 404.html SPA redirect fallback so clean History API deep links
 * (/game/K7XM, /controller/K7XM, /join/K7XM) work seamlessly on free GitHub Pages hosting.
 */
function githubPagesSpaPlugin(basePath: string): Plugin {
  const staticRoutes = ['host', 'game', 'join', 'controller', 'codex', 'lobby'];
  return {
    name: 'github-pages-spa-routes',
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      const indexHtmlPath = resolve(distDir, 'index.html');
      if (!existsSync(indexHtmlPath)) return;

      for (const route of staticRoutes) {
        const dir = resolve(distDir, route);
        mkdirSync(dir, { recursive: true });
        copyFileSync(indexHtmlPath, resolve(dir, 'index.html'));
      }

      const normalizedBase = basePath.endsWith('/') ? basePath : `${basePath}/`;
      const notFoundHtml = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Slime Chaos</title>
    <script>
      (function () {
        var fullPath = window.location.pathname + window.location.search + window.location.hash;
        try {
          window.sessionStorage.setItem('ccp_spa_redirect', fullPath);
        } catch (e) {}
        var base = ${JSON.stringify(normalizedBase)};
        if (base === './') {
          var parts = window.location.pathname.split('/').filter(Boolean);
          var known = ['host', 'game', 'join', 'controller', 'controler', 'codex', 'lobby'];
          var idx = -1;
          for (var i = 0; i < parts.length; i++) {
            if (known.indexOf(parts[i].toLowerCase()) !== -1) {
              idx = i;
              break;
            }
          }
          base = idx > 0 ? '/' + parts.slice(0, idx).join('/') + '/' : '/';
        }
        window.location.replace(window.location.origin + base);
      })();
    </script>
  </head>
  <body></body>
</html>
`;
      writeFileSync(resolve(distDir, '404.html'), notFoundHtml, 'utf-8');
    },
  };
}

const configuredBase = process.env.VITE_BASE_PATH || '/';

export default defineConfig({
  base: configuredBase,
  plugins: [githubPagesSpaPlugin(configuredBase)],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
