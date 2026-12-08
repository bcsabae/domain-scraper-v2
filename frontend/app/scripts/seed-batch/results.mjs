import { taxNumberDigits } from './identifiers.mjs';

const SIGNAL_CHANCES = {
  has_google_tagmanager: 0.7,
  has_fb_pixel: 0.5,
  has_tiktok_pixel: 0.15,
  has_hotjar: 0.15,
  has_hubspot: 0.05,
  has_clarity: 0.2,
  has_cookiebot: 0.3,
  seo_has_title: 1,
  seo_has_description: 0.85,
  seo_has_canonical: 0.6,
  seo_has_og: 0.6,
  seo_has_schema: 0.4,
  legal_has_fogyasztobarat: 0.25,
  legal_has_aszfgenerator: 0.15,
  legal_has_virtualjog: 0.1,
};
const BLOCKING_SIGNAL = 'blocked_mediacenter';
const CART_SIGNAL = 'has_webshop_cart';
const EMPTY_CRAWL_REASONS = [
  'ConnectError: [Errno -2] Name or service not known',
  'http 404',
  'blocked_address: 10.0.0.12',
  'ReadTimeout',
  'http 503',
];
const FIRST_NAMES = ['Péter', 'Anna', 'Gábor', 'Katalin', 'László', 'Eszter', 'Zoltán', 'Judit', 'Balázs', 'Réka'];
const LAST_NAMES = ['Nagy', 'Kovács', 'Tóth', 'Szabó', 'Horváth', 'Varga', 'Kiss', 'Molnár', 'Németh', 'Farkas'];

function siteUrl(company, path = '/') {
  return `https://${company.domain}${path}`;
}

function signalValues(random, company, signalNames, blocked) {
  return Object.fromEntries(
    signalNames.map((name) => {
      if (name === BLOCKING_SIGNAL) return [name, blocked];
      if (name === CART_SIGNAL) return [name, company.cart];
      return [name, random.chance(SIGNAL_CHANCES[name] ?? 0)];
    }),
  );
}

function personName(random) {
  return { first: random.pick(FIRST_NAMES), last: random.pick(LAST_NAMES) };
}

function emailLocal(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function companyInfo(company) {
  const info = {
    ...(company.taxNo ? { tax_number: company.taxNo } : {}),
    ...(company.regNo ? { registration_number: company.regNo } : {}),
    ...(company.taxNo || company.regNo ? { company_name: company.legalName } : {}),
  };
  return Object.keys(info).length ? info : null;
}

function doneExtracts(random, company) {
  const person = personName(random);
  const info = companyInfo(company);
  return {
    ...(info ? { 'hu.company_info': info } : {}),
    ...(company.engine ? { 'webshop.engine': company.engine } : {}),
    contacts: random.chance(0.6)
      ? [{ email: `${emailLocal(person.first)}.${emailLocal(person.last)}@${company.domain}`, page_url: siteUrl(company, '/kapcsolat') }]
      : null,
    generic_contacts: [{ email: `info@${company.domain}`, page_url: siteUrl(company, '/kapcsolat') }],
    'hu.phones': company.phone ? [{ phone: company.phone, page_url: siteUrl(company, '/kapcsolat') }] : null,
    social_links: random.chance(0.7) ? { facebook: `https://www.facebook.com/${company.domain.split('.')[0]}` } : null,
    page_content: { home: [`${company.brand}: ${company.sector.profile} with home delivery across Hungary.`] },
  };
}

function doneFacts(company) {
  return {
    ...(company.taxNo ? { tax_no: company.taxNo } : {}),
    ...(company.regNo ? { reg_no: company.regNo } : {}),
    ...(company.taxNo || company.regNo ? { legal_name: company.legalName } : {}),
    ...(company.engine ? { webshop_engine: company.engine } : {}),
  };
}

function doneStats(random) {
  const products = random.int(2, 18);
  const other = random.int(1, 8);
  return {
    pages: 4 + products + other,
    page_types: { home: 1, about: 1, contact: 1, imprint: 1, product: products, other },
    failed_pages: [],
  };
}

function timing(random, finishedAt) {
  const startedAt = new Date(finishedAt.getTime() - random.int(20, 240) * 1000);
  return { started_at: startedAt.toISOString(), finished_at: finishedAt.toISOString() };
}

function doneRun(random, company, signalNames) {
  return {
    status: 'done',
    signals: signalValues(random, company, signalNames, false),
    facts: doneFacts(company),
    extracts: doneExtracts(random, company),
    stats: doneStats(random),
  };
}

function emptyRun(random, company) {
  return {
    status: 'empty',
    stats: { pages: 0, page_types: {}, failed_pages: [{ url: siteUrl(company), depth: 0, reason: random.pick(EMPTY_CRAWL_REASONS) }] },
  };
}

function blockedRun(random, company, signalNames) {
  return {
    status: 'failed',
    error: `blocked_by_signal: ${BLOCKING_SIGNAL}`,
    signals: signalValues(random, company, signalNames, true),
    stats: { pages: 1, page_types: { home: 1 }, failed_pages: [] },
  };
}

function deadlineRun() {
  return { status: 'failed', error: 'run_deadline_exceeded', stats: { pages: 0, page_types: {}, failed_pages: [] } };
}

const RUN_BUILDERS = {
  empty: (random, company) => emptyRun(random, company),
  blocked: (random, company, signalNames) => blockedRun(random, company, signalNames),
  deadline: () => deadlineRun(),
};

export function crawlRunValues(random, company, signalNames, finishedAt) {
  const build = RUN_BUILDERS[company.outcome] ?? doneRun;
  return { ...build(random, company, signalNames), ...timing(random, finishedAt) };
}

export function crawlJobResult(runId, values) {
  return {
    crawl_run_id: runId,
    status: values.status,
    pages: values.stats.pages,
    failed_pages: values.stats.failed_pages.length,
    screenshots: 0,
    uploaded_files: 0,
  };
}

function lookupUrl(company) {
  return company.regNo
    ? `https://registry.example/lookup?reg=${company.regNo}`
    : `https://registry.example/lookup?tax=${taxNumberDigits(company.taxNo)}`;
}

export function registryFailure(company) {
  return company.taxNo
    ? `registry_result_empty: no record for tax number ${taxNumberDigits(company.taxNo)}`
    : `registry_result_empty: no record for registration number ${company.regNo}`;
}

export function registryData(random, company) {
  const ceo = personName(random);
  const revenue = random.int(40, 3200) * 1000000;
  return {
    country: 'HU',
    source_url: lookupUrl(company),
    tax_no: company.taxNo,
    reg_no: company.regNo,
    values: {
      legal_name: `${company.brand} Kereskedelmi és Szolgáltató Korlátolt Felelősségű Társaság`,
      ceo_name: `${ceo.last} ${ceo.first}`,
      revenue,
      profit: Math.round(revenue * (random.int(-8, 15) / 100)),
      employees: random.int(2, 140),
      financial_year: 2025,
    },
  };
}

export function registryJobResult(data) {
  return { source: 'registry', fields: Object.keys(data.values) };
}

export function qualifierValues(random, company) {
  const hasWebshop = Boolean(company.engine || company.cart);
  return { values: { is_serious: hasWebshop && random.chance(0.7), has_webshop: hasWebshop, profile: company.sector.profile } };
}
