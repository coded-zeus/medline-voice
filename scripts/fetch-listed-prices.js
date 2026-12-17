// Reads the prices real Lagos pharmacies list on their own websites into MedLine's data.
//   npm run fetch-prices
// Uses data/listed-stores.json (branches, and which listing matches each medicine) and writes
// data/listed-pharmacies.json. Only public product lists are read, slowly. Check a site's
// robots.txt before adding it to listed-stores.json.
// Add --cache <folder> to keep the downloaded pages there and reuse them on the next run.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const args = process.argv.slice(2);
const cacheAt = args.indexOf('--cache');
const cacheDir = cacheAt >= 0 ? args[cacheAt + 1] : null;
if (cacheDir) mkdirSync(cacheDir, { recursive: true });

const USER_AGENT = 'Mozilla/5.0 (MedLine hackathon demo; github.com/coded-zeus/medline-voice)';
const DELAY_MS = 3000;
const MAX_PAGES = 60;

const stores = JSON.parse(readFileSync(here('../data/listed-stores.json'), 'utf8'));
const { medicines } = JSON.parse(readFileSync(here('../data/medicines.json'), 'utf8'));

async function getPage(chain, url, page) {
  const file = cacheDir && `${cacheDir}/${chain}_${page}.json`;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  await sleep(DELAY_MS);
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const body = await res.json();
  if (file) writeFileSync(file, JSON.stringify(body));
  return body;
}

// Each reader returns { [handle or slug]: { title, price, inStock, url } } for the whole shop.
const readers = {
  async shopify(key, { site }) {
    const all = {};
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { products } = await getPage(key, `${site}/products.json?limit=250&page=${page}`, page);
      if (!products?.length) break;
      for (const p of products) {
        const v = p.variants?.[0];
        if (v) all[p.handle] = { title: p.title, price: Number(v.price), inStock: Boolean(v.available), url: `${site}/products/${p.handle}` };
      }
    }
    return all;
  },
  async woocommerce(key, { site }) {
    const all = {};
    for (let page = 1; page <= MAX_PAGES; page++) {
      const products = await getPage(key, `${site}/wp-json/wc/store/v1/products?per_page=100&page=${page}&_fields=id,name,permalink,prices,is_in_stock`, page);
      if (!products?.length) break;
      for (const p of products) {
        const slug = p.permalink.replace(/\/$/, '').split('/').pop();
        all[slug] = { title: p.name, price: Number(p.prices.price) / 10 ** p.prices.currency_minor_unit, inStock: Boolean(p.is_in_stock), url: p.permalink };
      }
    }
    return all;
  },
};

const stock = {}; // chain -> { medicineId: price }
const sources = {}; // medicineId -> [{ store, url, priceNaira }]
const skipped = [];
for (const [key, chain] of Object.entries(stores.chains)) {
  console.log(`Reading ${chain.name}...`);
  const catalogue = await readers[chain.type](key, chain);
  stock[key] = {};
  for (const [medId, ref] of Object.entries(chain.products)) {
    const med = medicines.find((m) => m.id === medId);
    const item = catalogue[ref];
    const why = !med ? 'not in medicines.json' : !item ? 'listing not found' : !item.inStock ? 'listed as out of stock' : !(item.price > 0) ? 'no price' : null;
    if (why) {
      skipped.push(`${chain.name} / ${medId}: ${why}`);
      continue;
    }
    stock[key][medId] = Math.round(item.price);
    (sources[medId] ??= []).push({ store: chain.name, url: item.url, priceNaira: Math.round(item.price) });
  }
  console.log(`  ${Object.keys(stock[key]).length} of ${Object.keys(chain.products).length} medicines listed in stock`);
}

const today = new Date().toISOString().slice(0, 10);
const out = {
  _note: 'Made by scripts/fetch-listed-prices.js. Real Lagos pharmacies with the prices they list on their own websites. A listed price is the chain\'s online price: a branch can charge differently or be out of stock, so MedLine says "listed price". Edit data/listed-stores.json, not this file.',
  coverage: stores.coverage,
  checkedOn: today,
  areas: stores.areas,
  pharmacies: stores.branches.map(({ chain, ...b }) => ({ ...b, listed: true, source: stores.chains[chain].name, checkedOn: today, stock: stock[chain] })),
  sources,
};
writeFileSync(here('../data/listed-pharmacies.json'), `${JSON.stringify(out, null, 2)}\n`);

const covered = medicines.filter((m) => sources[m.id]).length;
console.log(`\nWrote data/listed-pharmacies.json: ${out.pharmacies.length} pharmacies, ${covered} of ${medicines.length} medicines have a listed price.`);
if (skipped.length) console.log(`Skipped:\n  ${skipped.join('\n  ')}`);
