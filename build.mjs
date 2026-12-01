// Build script: bundles the app with esbuild into dist/.
//   node build.mjs          production build
//   node build.mjs --watch  rebuild on change and serve on http://localhost:5173
//   node build.mjs --test   run the unit tests
import { createRequire } from "node:module";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
const pkgSite = JSON.parse(readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "package.json"), "utf8")).site || {};
const siteHost = (() => { try { return new URL(process.env.SITE_URL || pkgSite.url).hostname.replace(/^www\./, ""); } catch { return ""; } })();
const sites = siteHost && !/workers\.dev$/.test(siteHost) ? { home: `https://${siteHost}/`, app: `https://app.${siteHost}/`, live: `https://live.${siteHost}/`, recruit: `https://recruit.${siteHost}/`, beach: `https://beach.${siteHost}/`, academy: `https://academy.${siteHost}/`, lessons: `https://lessons.${siteHost}/` } : null;

const require = createRequire(import.meta.url);
const esbuild = require("esbuild");
const root = path.dirname(new URL(import.meta.url).pathname);
const args = new Set(process.argv.slice(2));
const nodePaths = (process.env.NODE_PATH || "").split(path.delimiter).filter(Boolean);
const version = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;

if (args.has("--test")) {
  const out = path.join(root, ".test-build");
  rmSync(out, { recursive: true, force: true });
  const files = readdirSync(path.join(root, "tests")).filter((f) => f.endsWith(".test.ts"));
  await esbuild.build({ entryPoints: files.map((f) => path.join(root, "tests", f)), bundle: true, platform: "node", format: "esm", outdir: out, outExtension: { ".js": ".mjs" }, nodePaths, logLevel: "warning" });
  try { execFileSync(process.execPath, ["--test", ...readdirSync(out).filter((f) => f.endsWith(".mjs")).map((f) => path.join(out, f))], { stdio: "inherit" }); }
  finally { rmSync(out, { recursive: true, force: true }); }
  process.exit(0);
}

const dist = path.join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(path.join(root, "public"), dist, { recursive: true });
// Google Play (Trusted Web Activity): proves the Play app and app.getfloorcall.com belong together. The package name and the
// signing key fingerprint(s) from Play Console go in package.json "store"; until then the list is empty.
{ const st = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).store || {};
  mkdirSync(path.join(dist, ".well-known"), { recursive: true });
  writeFileSync(path.join(dist, ".well-known", "assetlinks.json"), JSON.stringify((st.androidSha256 || []).length ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: st.androidPackage, sha256_cert_fingerprints: st.androidSha256 } }] : [])); }

const legal = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).legal || {};
const options = {
  // the coaching app, plus the public sites that live beside it: /live/ (families and fans) and /recruit/ (college coaches)
  entryPoints: { app: path.join(root, "src/main.tsx"), "live/live": path.join(root, "src/live/main.tsx"), "beach/beach": path.join(root, "src/beach/main.tsx"), "academy/academy": path.join(root, "src/academy/main.tsx"), "lessons/lessons": path.join(root, "src/lessons/main.tsx"), contact: path.join(root, "src/site/contact.ts"), flyer: path.join(root, "src/site/flyer.ts"), fx: path.join(root, "src/site/fx.ts"), ...(existsSync(path.join(root, "src/recruit/main.tsx")) ? { "recruit/recruit": path.join(root, "src/recruit/main.tsx") } : {}) },
  bundle: true, format: "esm", target: "es2020", outdir: dist, jsx: "automatic", splitting: true, chunkNames: "chunks/[name]-[hash]",
  minify: !args.has("--watch"), sourcemap: args.has("--watch") ? "inline" : false,
  define: { "process.env.NODE_ENV": args.has("--watch") ? '"development"' : '"production"', __APP_VERSION__: JSON.stringify(version), __MAXPREPS__: JSON.stringify(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).maxpreps || {}), __LEGAL_VERSION__: JSON.stringify(String(legal.version || "1")), __LEGAL_EMAIL__: JSON.stringify(legal.email || ""), __SITES__: JSON.stringify(sites) },
  loader: { ".css": "css" }, nodePaths, logLevel: "info",
};

// Legal pages: owner, contact email, state and dates come from package.json "legal".
const legalTokens = {
  "%LEGAL_OWNER%": legal.owner || "the FloorCall team",
  "%LEGAL_EMAIL%": legal.email || "[add a contact email in package.json]",
  "%LEGAL_STATE%": legal.state || "California",
  "%LEGAL_EFFECTIVE%": legal.effective || "",
  "%LEGAL_VERSION%": legal.version || "1",
  // a postal address is required for copyright notices and news emails; until one is set, the sentence is left out
  "%LEGAL_MAIL%": legal.address ? `By mail: ${legal.address}.` : "",
  "%LEGAL_SUPPORT%": JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).contact || legal.email || "",
};
for (const f of readdirSync(path.join(dist, "legal"))) {
  if (!f.endsWith(".html")) continue;
  let t = readFileSync(path.join(dist, "legal", f), "utf8");
  for (const [k, v] of Object.entries(legalTokens)) t = t.replaceAll(k, v);
  writeFileSync(path.join(dist, "legal", f), t);
}

// The site's address (package.json "site.url", or SITE_URL) makes link previews absolute; without it they stay relative.

const site = String(process.env.SITE_URL || pkgSite.url || "").replace(/\/*$/, "") + "/";
// With a real domain, each site gets its own address: app., live., recruit. (see worker/index.js)
const fill = (t) => t.replaceAll("%VERSION%", version).replaceAll("%SITE%", site).replaceAll("%APP%", sites ? sites.app : "./").replaceAll("%LIVE%", sites ? sites.live : site + "live/").replaceAll("%RECRUIT%", sites ? sites.recruit : site + "recruit/").replaceAll("%BEACH%", sites ? sites.beach : site + "beach/").replaceAll("%ACADEMY%", sites ? sites.academy : site + "academy/").replaceAll("%LESSONS%", sites ? sites.lessons : site + "lessons/");
writeFileSync(path.join(dist, "index.html"), fill(readFileSync(path.join(root, "index.html"), "utf8")));
for (const f of ["about.html", "pricing.html", "about-us.html", "contact.html", "flyer.html", "site.js", "live/index.html", "recruit/index.html", "beach/index.html", "academy/index.html", "lessons/index.html"].map((x) => path.join(dist, x))) if (existsSync(f)) writeFileSync(f, fill(readFileSync(f, "utf8")));
for (const f of ["pricing.html", "about-us.html", "contact.html", "about.html"].map((x) => path.join(dist, x))) if (existsSync(f)) writeFileSync(f, readFileSync(f, "utf8").replaceAll("%LEGAL_EMAIL%", String(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).contact || legal.email || "")));
if (!legal.email) console.warn("\n⚠  package.json legal.email is empty: the Privacy Policy and Terms have no contact address. Add it before launch.\n");
const sw = readFileSync(path.join(root, "public/sw.js"), "utf8").replace("%VERSION%", version + "-" + Date.now().toString(36));
writeFileSync(path.join(dist, "sw.js"), sw);

if (args.has("--watch")) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: dist, port: 5173 });
  console.log(`FloorCall running at http://localhost:${port}`);
} else {
  const result = await esbuild.build({ ...options, metafile: !!process.env.META });
  if (process.env.META) writeFileSync(process.env.META, JSON.stringify(result.metafile));
  if (!existsSync(path.join(dist, "app.js"))) throw new Error("build failed");
  // precache lazily loaded chunks too, so exports work offline
  const chunkDir = path.join(dist, "chunks");
  const chunks = existsSync(chunkDir) ? readdirSync(chunkDir).map((f) => "./chunks/" + f) : [];
  const swPath = path.join(dist, "sw.js");
  writeFileSync(swPath, readFileSync(swPath, "utf8").replace('"./favicon.png"]', '"./favicon.png"' + chunks.map((c) => ", " + JSON.stringify(c)).join("") + "]"));
  // preload the chunks app.js needs at startup, so the browser fetches them in parallel instead of after app.js arrives
  const startup = new Set(), walk = (f) => { for (const m of readFileSync(path.join(dist, f), "utf8").matchAll(/(?:from|import)\s*"\.\/(?:chunks\/)?([^"]+\.js)"/g)) { const c = "chunks/" + m[1].replace(/^chunks\//, ""); if (!startup.has(c) && existsSync(path.join(dist, c))) { startup.add(c); walk(c); } } };
  walk("app.js");
  const idx = path.join(dist, "index.html");
  writeFileSync(idx, readFileSync(idx, "utf8").replace("</head>", [...startup].map((c) => `<link rel="modulepreload" href="${c}">`).join("") + "</head>"));
  console.log("Built to dist/");
}
