const OUTCOMES = [
  { outcome: 'no_website', count: 4, stage: 'new' },
  { outcome: 'still_queued', count: 8, stage: 'new' },
  { outcome: 'crawl_job_failed', count: 6, stage: 'new' },
  { outcome: 'empty', count: 5, stage: 'dead' },
  { outcome: 'blocked', count: 3, stage: 'dead' },
  { outcome: 'deadline', count: 2, stage: 'dead' },
  { outcome: 'strong', count: 30, stage: 'strong', tax: true, reg: true },
  { outcome: 'tax_only', count: 8, stage: 'needs_check', tax: true },
  { outcome: 'reg_only', count: 4, stage: 'needs_check', reg: true },
  { outcome: 'no_shop', count: 4, stage: 'needs_check', tax: true, reg: true, noShop: true },
  { outcome: 'no_numbers', count: 6, stage: 'needs_check' },
];

const CRAWLED_OUTCOMES = new Set(['strong', 'tax_only', 'reg_only', 'no_shop', 'no_numbers']);
const REGISTRY_FAILURES = 5;
const AI_COMPLETIONS = 12;
const LONG_NAME_EVERY = 10;

const CRAWL_JOB_FAILURES = [
  'run_crashed: net::ERR_NAME_NOT_RESOLVED',
  'run_deadline_exceeded',
  'job_cancelled',
  'run_crashed: net::ERR_NAME_NOT_RESOLVED',
  'run_deadline_exceeded',
  'job_cancelled',
];

const SECTORS = [
  { words: ['Kerti', 'Kertész', 'Zöldövezet'], goods: 'garden', profile: 'garden tools and furniture webshop' },
  { words: ['Csempe', 'Burkolat', 'Fürdőszoba'], goods: 'tiles', profile: 'tiles and bathroom fittings webshop' },
  { words: ['Építő', 'Tégla', 'Szigetelés'], goods: 'building', profile: 'residential building material webshop' },
  { words: ['Bútor', 'Lakberendező', 'Otthon'], goods: 'furniture', profile: 'home furniture webshop' },
  { words: ['Szerszám', 'Gépház', 'Barkács'], goods: 'tools', profile: 'power tools and machine rental' },
  { words: ['Ablak', 'Nyílászáró', 'Ajtó'], goods: 'windows', profile: 'wholesale windows and doors' },
  { words: ['Tisztító', 'Higiénia', 'Takarító'], goods: 'cleaning', profile: 'cleaning materials b2b webshop' },
  { words: ['Világítás', 'Lámpa', 'Fényforrás'], goods: 'lighting', profile: 'lighting and electrical webshop' },
  { words: ['Raktár', 'Polc', 'Logisztika'], goods: 'storage', profile: 'warehouse accessories webshop' },
  { words: ['Festék', 'Színes', 'Vakolat'], goods: 'paint', profile: 'paints and plaster wholesale' },
];
const SUFFIXES = ['Webáruház', 'Shop', 'Centrum', 'Diszkont', 'Pont', 'Áruház', 'Bolt', 'Depo'];
const CITIES = [
  ['1097', 'Budapest'], ['4025', 'Debrecen'], ['6720', 'Szeged'], ['7621', 'Pécs'], ['9021', 'Győr'],
  ['3525', 'Miskolc'], ['6000', 'Kecskemét'], ['8000', 'Székesfehérvár'], ['4400', 'Nyíregyháza'],
  ['9700', 'Szombathely'], ['3300', 'Eger'], ['8200', 'Veszprém'], ['9400', 'Sopron'], ['8900', 'Zalaegerszeg'],
];
const STREETS = ['Fő utca', 'Kossuth Lajos utca', 'Petőfi Sándor utca', 'Ipari park', 'Váci út', 'Rákóczi út', 'Szent István körút'];
const ENGINES = ['shoprenter', 'unas', 'shopify', 'wordpress'];
const REGIONS = ['Dunántúli', 'Alföldi', 'Észak-magyarországi', 'Közép-magyarországi', 'Tiszántúli'];

export function slugOf(text) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function brandNames(random, count) {
  const all = SECTORS.flatMap((sector) => sector.words.flatMap((word) => SUFFIXES.map((suffix) => ({ sector, brand: `${word} ${suffix}` }))));
  return random.shuffle(all).slice(0, count);
}

function longName(random, brand, sector) {
  return `${random.pick(REGIONS)} ${brand} ${sector.goods === 'building' ? 'Építőanyag-kereskedelmi' : 'Kereskedelmi'} és Szolgáltató Korlátolt Felelősségű Társaság`;
}

function address(random) {
  const [zip, city] = random.pick(CITIES);
  return `${zip} ${city}, ${random.pick(STREETS)} ${random.int(1, 140)}.`;
}

function phone(random) {
  return `+36${random.pick(['1', '20', '30', '70'])}${random.digits(7)}`;
}

function shopShape(random, plan) {
  if (plan.outcome === 'strong') {
    const cart = random.chance(0.8);
    return { engine: !cart || random.chance(0.75) ? random.pick(ENGINES) : null, cart };
  }
  if (plan.noShop) return { engine: null, cart: false };
  return { engine: random.chance(0.5) ? random.pick(ENGINES) : null, cart: random.chance(0.4) };
}

function expandPlan() {
  return OUTCOMES.flatMap((plan) => Array.from({ length: plan.count }, (_, index) => ({ ...plan, index })));
}

function companyOf(random, ids, tag, plan, named, position) {
  const isLong = position % LONG_NAME_EVERY === 3;
  const legalName = `${named.brand} Kft.`;
  const shop = CRAWLED_OUTCOMES.has(plan.outcome) ? shopShape(random, plan) : { engine: null, cart: false };
  return {
    outcome: plan.outcome,
    expectedStage: plan.stage,
    name: isLong ? longName(random, named.brand, named.sector) : legalName,
    brand: named.brand,
    legalName,
    sector: named.sector,
    domain: plan.outcome === 'no_website' ? null : `${slugOf(named.brand)}-${tag}.example`,
    address: address(random),
    phone: plan.outcome === 'no_website' || random.chance(0.3) ? phone(random) : null,
    taxNo: plan.tax ? ids.taxNumber() : null,
    regNo: plan.reg ? ids.regNumber() : null,
    engine: shop.engine,
    cart: shop.cart,
    crawlFailure: plan.outcome === 'crawl_job_failed' ? CRAWL_JOB_FAILURES[plan.index % CRAWL_JOB_FAILURES.length] : null,
    registry: null,
    ai: null,
  };
}

function markEnrichments(companies) {
  const registryEligible = companies.filter((company) => CRAWLED_OUTCOMES.has(company.outcome) && (company.taxNo || company.regNo));
  const failEvery = Math.floor(registryEligible.length / REGISTRY_FAILURES);
  registryEligible.forEach((company, index) => {
    company.registry = index % failEvery === failEvery - 1 && index < failEvery * REGISTRY_FAILURES ? 'failed' : 'done';
  });
  const aiEligible = companies.filter((company) => CRAWLED_OUTCOMES.has(company.outcome));
  aiEligible.forEach((company, index) => {
    company.ai = index < AI_COMPLETIONS ? 'done' : 'queued';
  });
}

export function fakeCompanies(random, ids, tag) {
  const plans = expandPlan();
  const names = brandNames(random, plans.length);
  const companies = random.shuffle(plans.map((plan, position) => companyOf(random, ids, tag, plan, names[position], position)));
  markEnrichments(companies);
  return companies;
}

export function isCrawledOutcome(outcome) {
  return CRAWLED_OUTCOMES.has(outcome);
}
