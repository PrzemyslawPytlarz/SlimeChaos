import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, Plugin } from 'vite';

function normalizeConfiguredBase(raw: string | undefined, isBuild: boolean): string {
  const trimmed = raw?.trim();
  if (!trimmed) {
    // Portable relative base for production builds so the exact same dist/ works
    // at /, /FriendsPartyGame/, custom domains, or any nested subpath without env vars.
    return isBuild ? './' : '/';
  }
  if (trimmed === '.' || trimmed === './') {
    return isBuild ? './' : '/';
  }
  let normalized = trimmed;
  if (!normalized.startsWith('/')) normalized = `/${normalized}`;
  if (!normalized.endsWith('/')) normalized = `${normalized}/`;
  return normalized;
}

function buildSpaRedirectHtml(basePath: string): string {
  const normalizedBase = basePath === './' ? './' : basePath.endsWith('/') ? basePath : `${basePath}/`;
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Slime Chaos</title>
    <script>
      (function () {
        var fullPath = window.location.pathname + window.location.search + window.location.hash;
        var base = ${JSON.stringify(normalizedBase)};
        if (base === './') {
          var parts = window.location.pathname.split('/').filter(Boolean);
          if (parts.length > 0 && parts[parts.length - 1].toLowerCase() === 'index.html') {
            parts.pop();
          }
          var known = ['host', 'game', 'join', 'controller', 'controler', 'codex', 'lobby'];
          var idx = -1;
          for (var i = 0; i < parts.length; i++) {
            if (known.indexOf(parts[i].toLowerCase()) !== -1) {
              idx = i;
              break;
            }
          }
          if (idx > 0) {
            base = '/' + parts.slice(0, idx).join('/') + '/';
          } else if (idx === 0) {
            base = '/';
          } else if (parts.length > 1 && window.location.hostname.slice(-10) === '.github.io') {
            base = '/' + parts[0] + '/';
          } else {
            base = '/';
          }
        }
        // Prevent redirect loops if already at the resolved base root
        if (window.location.pathname === base) return;
        var saved = false;
        try {
          window.sessionStorage.setItem('ccp_spa_redirect', fullPath);
          saved = window.sessionStorage.getItem('ccp_spa_redirect') === fullPath;
        } catch (e) {}
        var target = window.location.origin + base;
        if (!saved) {
          target += '?__spa_redirect=' + encodeURIComponent(fullPath);
        }
        window.location.replace(target);
      })();
    </script>
  </head>
  <body></body>
</html>
`;
}

/**
 * Generates static folder index.html files (/host, /game, /join, /controller, /codex, /lobby),
 * a .nojekyll marker, and a GitHub Pages 404.html SPA redirect fallback so clean History API
 * deep links (/game/K7XM, /controller/K7XM, /join/K7XM) work seamlessly on both root domains
 * and project subpaths (/FriendsPartyGame/) without requiring VITE_BASE_PATH.
 */
function githubPagesSpaPlugin(basePath: string): Plugin {
  const staticRoutes = ['host', 'game', 'join', 'controller', 'codex', 'lobby'];
  return {
    name: 'github-pages-spa-routes',
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      const indexHtmlPath = resolve(distDir, 'index.html');
      if (!existsSync(indexHtmlPath)) return;

      const redirectHtml = buildSpaRedirectHtml(basePath);
      const isPortableRelative = basePath === './';

      for (const route of staticRoutes) {
        const dir = resolve(distDir, route);
        mkdirSync(dir, { recursive: true });
        if (isPortableRelative) {
          // Use the lightweight redirect stub so relative ./assets/ always resolve from the app root
          // regardless of whether the host adds a trailing slash or serves under a subpath.
          writeFileSync(resolve(dir, 'index.html'), redirectHtml, 'utf-8');
        } else {
          copyFileSync(indexHtmlPath, resolve(dir, 'index.html'));
        }
      }

      writeFileSync(resolve(distDir, '404.html'), redirectHtml, 'utf-8');
      writeFileSync(resolve(distDir, '.nojekyll'), '', 'utf-8');
    },
  };
}

export default defineConfig(({ command }) => {
  const configuredBase = normalizeConfiguredBase(process.env.VITE_BASE_PATH, command === 'build');

  return {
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
  };
});
