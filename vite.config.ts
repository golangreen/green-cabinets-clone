import { defineConfig, type Plugin, type UserConfig } from "vite";
import path from "path";
import { spawnSync } from "node:child_process";
import { componentTagger } from "lovable-tagger";
import { handleSwatch } from "./worker/index";
import { findSwcEnv } from "./scripts/swc-env.mjs";

// Runs the LocalBusiness JSON-LD validator at build start. Fails the build on errors.
function validateJsonLdPlugin(): Plugin {
  return {
    name: "validate-localbusiness-jsonld",
    apply: "build",
    buildStart() {
      const result = spawnSync(
        process.execPath,
        [path.resolve(__dirname, "scripts/validate-localbusiness-jsonld.mjs")],
        { stdio: "inherit" }
      );
      if (result.status !== 0) {
        this.error("LocalBusiness JSON-LD validation failed — aborting build.");
      }
    },
  };
}

function earlyModuleLoadRecoveryPlugin(): Plugin {
  const recoveryScript = String.raw`
(function(){
  var FLAG="__gc_module_reload_count__";
  var TS="__gc_module_reload_ts__";
  var WINDOW_MS=30000;
  var MAX=2;
  var MODULE_RE=/Importing a module script failed|Failed to fetch dynamically imported module|ChunkLoadError|Loading chunk [\d]+ failed|Outdated Optimize Dep/i;
  var URL_RE=/\/node_modules\/\.vite\/deps\/|\/assets\/.*\.(?:js|css)(?:\?|$)/i;
  function n(k){try{return Number(sessionStorage.getItem(k)||"0")||0}catch(e){return 0}}
  function s(k,v){try{sessionStorage.setItem(k,v)}catch(e){}}
  function isModuleFailure(e){
    var t=e&&e.target;
    var targetUrl=t&&(t.src||t.href)||"";
    var msg=[e&&e.message,e&&e.filename,e&&e.error&&e.error.message,targetUrl,String(e&&e.reason&&e.reason.message||e&&e.reason||"")].filter(Boolean).join(" ");
    return MODULE_RE.test(msg)||URL_RE.test(msg);
  }
  function clearCaches(){
    var tasks=[];
    if("serviceWorker" in navigator)tasks.push(navigator.serviceWorker.getRegistrations().then(function(rs){return Promise.allSettled(rs.map(function(r){return r.unregister()}))}));
    if("caches" in window)tasks.push(caches.keys().then(function(keys){return Promise.allSettled(keys.map(function(k){return caches.delete(k)}))}));
    return Promise.allSettled(tasks);
  }
  function recover(reason){
    var now=Date.now();
    var last=n(TS);
    var count=last&&now-last<WINDOW_MS?n(FLAG):0;
    if(count>=MAX)return;
    s(FLAG,String(count+1));s(TS,String(now));
    var u=new URL(location.href);u.searchParams.set("_r",now.toString(36));
    var done=false;function go(){if(done)return;done=true;location.replace(u.toString())}
    setTimeout(go,600);clearCaches().finally(go);
  }
  addEventListener("error",function(e){if(isModuleFailure(e))recover("module error")},true);
  addEventListener("unhandledrejection",function(e){if(isModuleFailure(e))recover("module rejection")});
  addEventListener("load",function(){setTimeout(function(){try{sessionStorage.removeItem(FLAG);sessionStorage.removeItem(TS)}catch(e){}},6000)});
})();`;

  return {
    name: "early-module-load-recovery",
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "text/javascript" },
          children: recoveryScript,
          injectTo: "head-prepend",
        },
      ];
    },
  };
}

// Dev only: the same allow-listed /swatch image proxy the Worker serves in
// production (worker/index.ts), so WebGL can texture supplier photos locally.
function swatchDevProxyPlugin(): Plugin {
  return {
    name: "swatch-dev-proxy",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url || "/", "http://localhost");
        if (url.pathname !== "/swatch") return next();
        try {
          const r = await handleSwatch(new Request(url.toString(), { method: req.method || "GET" }));
          res.statusCode = r.status;
          r.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await r.arrayBuffer()));
        } catch {
          res.statusCode = 502;
          res.end("swatch proxy failed");
        }
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(async ({ mode, isSsrBuild }): Promise<UserConfig> => {
  // Cloudflare Workers Builds (WORKERS_CI=1): swc unpacks its compiler into a cache and
  // refuses the build machine's default one ("Failed to load native binding", since
  // 2026-11-18). Pick swc's documented cache settings that work there (scripts/swc-env.mjs)
  // before swc loads, which is why the React plugin is imported here and not at the top.
  // If no setting works there, build with the standard React plugin (Babel, plain JavaScript).
  let swcOk = true;
  if (process.env.WORKERS_CI === "1" || process.env.PLAN_FORCE_BABEL === "1") {
    const env = process.env.PLAN_FORCE_BABEL === "1" ? null : findSwcEnv((line) => console.log(`[swc-env] ${line}`));
    if (env) Object.assign(process.env, env);
    else swcOk = false;
  }
  if (!swcOk) console.log("[swc-env] swc cannot load here: building with @vitejs/plugin-react (Babel)");
  const { default: react } = swcOk ? await import("@vitejs/plugin-react-swc") : await import("@vitejs/plugin-react");
  return {
  server: {
    host: "::",
    port: 8080,
  },
  optimizeDeps: {
    include: [
      "@radix-ui/react-tooltip",
      "@supabase/supabase-js",
      "@tanstack/react-query",
      "lucide-react",
      "react",
      "react-dom/client",
      "react/jsx-dev-runtime",
      "react-router-dom",
    ],
  },
  plugins: [
    earlyModuleLoadRecoveryPlugin(),
    swatchDevProxyPlugin(),
    !isSsrBuild && validateJsonLdPlugin(),
    react(), 
    mode === "development" && componentTagger(),
  ].filter(Boolean),
  // Only used by the build-time pre-render bundle: CommonJS packages that
  // Node can't import by name are bundled instead of left external.
  ssr: {
    noExternal: ["react-helmet-async"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // Price my plans: pure TS shared with the edge functions (never rates.ts / engine.ts in the browser)
      "@plans": path.resolve(__dirname, "./supabase/functions/_shared/plans"),
    },
  },
  esbuild: {
    drop: mode === "production" ? ["console", "debugger"] : [],
  },
  build: {
    // The build-time pre-render bundle (vite build --ssr) keeps Vite's default
    // chunking; vendor splitting only applies to the browser build.
    rollupOptions: isSsrBuild ? {} : {
      output: {
        // Vendor splitting for better caching. The supabase chunk holds only
        // @supabase/* packages: the object form also pulled their shared
        // helpers in, which made every page import the chunk.
        manualChunks: (id: string) => {
          if (!id.includes('/node_modules/')) return undefined;
          if (/\/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler|@remix-run\/router)\//.test(id)) return 'react-vendor';
          if (/\/node_modules\/(zustand|@tanstack\/react-query|@tanstack\/query-core)\//.test(id)) return 'state-vendor';
          if (id.includes('/node_modules/@supabase/')) return 'supabase-vendor';
          // tslib is shared by supabase and the UI libraries; keep it out of the supabase chunk.
          if (id.includes('/node_modules/tslib/')) return 'react-vendor';
          return undefined;
        },
      },
    },
    chunkSizeWarningLimit: 1000,
  },
};
});
