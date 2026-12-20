import { cp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const editorPolicy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; worker-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'";
const runnerPolicy = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net/pyodide/v0.27.7/full/; connect-src https://cdn.jsdelivr.net/pyodide/v0.27.7/full/; worker-src blob:; frame-ancestors 'self'; sandbox allow-scripts";
const pagePolicy = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const backend = process.env.NSEC_BACKEND_URL ?? 'http://127.0.0.1:4173';
const backendOrigin = new URL(backend).origin;

function pages(): Plugin {
  let output: string;
  let root: string;
  const pageHeaders = (dev: boolean) => (request: { url?: string }, response: { setHeader(name: string, value: string): void }, next: () => void) => {
    const path = request.url?.split('?')[0];
    if (path === '/editor.html') response.setHeader('Content-Security-Policy', editorPolicy);
    else if (path === '/runner.html') response.setHeader('Content-Security-Policy', runnerPolicy);
    else if (path === '/' || /^\/(?:index\.html|(?:admin|login)(?:\/|\.html)?)$/.test(path ?? '')) {
      const policy = dev ? pagePolicy.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'") : pagePolicy;
      response.setHeader('Content-Security-Policy', path?.startsWith('/login')
        ? policy
          .replace("script-src 'self'", "script-src 'self' https://www.gstatic.com/firebasejs/ https://apis.google.com")
          .replace("connect-src 'self'", "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com")
          .replace("frame-src 'self'", "frame-src 'self' https://*.firebaseapp.com") : policy);
      response.setHeader('X-Content-Type-Options', 'nosniff');
    }
    next();
  };
  return {
    name: 'arena-pages',
    configResolved(config) {
      root = config.root;
      output = resolve(root, config.build.outDir);
    },
    configureServer(server) { server.middlewares.use(pageHeaders(true)); },
    configurePreviewServer(server) { server.middlewares.use(pageHeaders(false)); },
    async closeBundle() {
      // The backend also imports language and challenge helpers from js/.
      const files = [
        'admin.html', 'admin.css', 'login.html', 'login.css', 'styles.css', 'tokens.css', 'assets',
        ...['admin', 'login', 'menu', 'ui', 'service', 'languages', 'event-problems', 'practice-days', 'codeforces-search'].map(name => 'js/' + name + '.js')
      ];
      await Promise.all(files.map(file => cp(resolve(root, file), resolve(output, file), { recursive: true, force: false })));
    }
  };
}

export default defineConfig({
  plugins: [pages()],
  server: {
    proxy: {
      '/api/standings-live': {
        target: backend, ws: true, changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReqWs', (outgoing, request) => {
            if (request.headers.origin === 'http://' + request.headers.host) outgoing.setHeader('origin', backendOrigin);
          });
        }
      },
      '/api': {
        target: backend, changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (outgoing, request) => {
            if (request.headers.origin === 'http://' + request.headers.host) outgoing.setHeader('origin', backendOrigin);
          });
        }
      },
      '^/(login|admin)/?$': { target: backend, changeOrigin: true }
    }
  },
  build: {
    rollupOptions: {
      input: { arena: 'index.html', editor: 'editor.html' }
    }
  }
});
