// Builds one HTML file per page from public/index.html, so every address has its own
// title, description, canonical link and content for search engines and AI crawlers.
// On Vercel (VERCEL=1) it writes into public/; elsewhere into the folder given as the
// first argument (default .build-preview/) so the source file is never overwritten locally.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES, REDIRECTS, SITE } from './pages.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.env.VERCEL ? join(root, 'public') : resolve(root, process.argv[2] || '.build-preview');
let src = readFileSync(join(root, 'public', 'index.html'), 'utf8');

const routes = Object.fromEntries(PAGES.map(p => [p.id, p.path]));
src = src.replace(/\/\*ROUTES\*\/[\s\S]*?\/\*END_ROUTES\*\//, '/*ROUTES*/' + JSON.stringify(routes) + '/*END_ROUTES*/');

// Locate each <div class="page" id="page-..."> and its closing tag (skipping scripts, styles, comments).
function closeOf(s, start) {
  const tok = /<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->|<div\b|<\/div>/g;
  tok.lastIndex = start; let depth = 0, m;
  while ((m = tok.exec(s))) {
    if (m[0].startsWith('<div')) depth++;
    else if (m[0] === '</div>' && --depth === 0) return tok.lastIndex;
  }
  throw new Error('Unclosed page div at ' + start);
}
const spans = [];
for (const m of src.matchAll(/<div class="page(?: active)?" id="page-([a-z0-9-]+)"[^>]*>/g)) {
  spans.push({ id: m[1], start: m.index, end: closeOf(src, m.index) });
}
for (let i = 1; i < spans.length; i++) {
  const gap = src.slice(spans[i - 1].end, spans[i].start).replace(/<!--[\s\S]*?-->/g, '');
  if (gap.trim()) throw new Error('Content between page sections near ' + spans[i].id);
}
const prefix = src.slice(0, spans[0].start), suffix = src.slice(spans.at(-1).end);
const byId = Object.fromEntries(spans.map(s => [s.id, src.slice(s.start, s.end)]));
for (const p of PAGES) if (!byId[p.id]) throw new Error('No page section for ' + p.id);

const esc = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const setMeta = (html, re, tag) => { if (!re.test(html)) throw new Error('Missing head tag ' + re); return html.replace(re, tag); };
const ORG = { '@id': SITE + '/#organization' };
const products = {
  swiftship: { name: 'SwiftShip', category: 'BusinessApplication', about: 'Courier orchestration and multi-courier shipping software' },
  waresync: { name: 'WareSync', category: 'BusinessApplication', about: 'Warehouse management system (WMS)' },
  brandstack: { name: 'BrandStack by Sendit', category: 'BusinessApplication', about: 'Social commerce platform for selling on Instagram and WhatsApp' },
};

function schemaFor(p) {
  const url = SITE + (p.path === '/' ? '/' : p.path);
  const out = [];
  if (p.path !== '/') {
    const items = [{ name: 'Home', item: SITE + '/' }];
    if (p.type === 'post') items.push({ name: 'Resources', item: SITE + '/resources' });
    items.push({ name: p.title.split(' | ')[0], item: url });
    out.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, ...it })) });
  }
  if (p.type === 'post') {
    const a = { '@context': 'https://schema.org', '@type': 'Article', headline: p.title.split(' | ')[0],
      description: p.description, mainEntityOfPage: url, author: ORG, publisher: ORG };
    if (p.published) a.datePublished = p.published;
    out.push(a);
  }
  if (products[p.id]) {
    const x = products[p.id];
    out.push({ '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: x.name,
      applicationCategory: x.category, operatingSystem: 'Web', description: x.about, url, publisher: ORG });
  }
  return out.map(o => '<script type="application/ld+json">' + JSON.stringify(o) + '</script>').join('\n');
}

function build(p) {
  const url = SITE + (p.path === '/' ? '/' : p.path);
  const image = SITE + (p.image || '/sendit-og.png');
  let head = prefix;
  head = setMeta(head, /<title>[\s\S]*?<\/title>/, `<title>${esc(p.title)}</title>`);
  head = setMeta(head, /<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(p.description)}">`);
  head = setMeta(head, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">`);
  head = setMeta(head, /<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(p.title)}">`);
  head = setMeta(head, /<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(p.description)}">`);
  head = setMeta(head, /<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${url}">`);
  head = setMeta(head, /<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${image}">`);
  head = setMeta(head, /<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${esc(p.title)}">`);
  head = setMeta(head, /<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${esc(p.description)}">`);
  head = setMeta(head, /<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${image}">`);
  if (p.type === 'post') head = head.replace('<meta property="og:type" content="website">', '<meta property="og:type" content="article">');
  if (p.index === false) head = setMeta(head, /<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex, follow">');
  // The home page FAQ schema belongs to the home page only.
  if (p.id !== 'home') head = head.replace(/<script type="application\/ld\+json">\s*\{\s*"@context": "https:\/\/schema.org",\s*"@type": "FAQPage"[\s\S]*?<\/script>\s*/, '');
  head = head.replace('</head>', schemaFor(p) + '\n</head>');
  const page = byId[p.id].replace(/^<div class="page(?: active)?"/, '<div class="page active"');
  return head + page + suffix;
}

let n = 0;
for (const p of PAGES) {
  const file = p.path === '/' ? 'index.html' : p.id === '404' ? '404.html' : p.path.slice(1) + '.html';
  mkdirSync(dirname(join(outDir, file)), { recursive: true });
  writeFileSync(join(outDir, file), build(p));
  n++;
}

const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  PAGES.filter(p => p.index !== false).map(p =>
    `  <url><loc>${SITE}${p.path === '/' ? '/' : p.path}</loc><priority>${p.priority || '0.5'}</priority></url>`).join('\n') +
  '\n</urlset>\n';
writeFileSync(join(outDir, 'sitemap.xml'), sitemap);
console.log(`Built ${n} pages and sitemap.xml (${PAGES.filter(p => p.index !== false).length} URLs) into ${outDir}`);
void REDIRECTS;
