\set ON_ERROR_STOP on
select set_config('request.jwt.claims', json_build_object('sub', :'owner_id', 'role', 'authenticated')::text, true);
select set_config('request.headers', json_build_object('x-workspace-id', :'workspace_id')::text, true);

select api_v1.define_field('company', 'brand_name', 'Brand name', 'text');
select api_v1.define_field('company', 'greeting_name', 'Greeting name', 'text');
select api_v1.define_field('company', 'ceo_name', 'CEO', 'text');
select api_v1.define_field('company', 'has_webshop', 'Has webshop', 'boolean');
select api_v1.define_field('company', 'is_serious', 'Serious operation', 'boolean');
select api_v1.define_field('company', 'profile', 'Sector profile', 'text');
select api_v1.define_field('company', 'webshop_engine', 'Webshop engine', 'text');
select api_v1.define_field('company', 'product_url', 'Product page', 'url');
select api_v1.define_field('company', 'revenue', 'Revenue (HUF)', 'number');
select api_v1.define_field('company', 'profit', 'Profit (HUF)', 'number');
select api_v1.define_field('company', 'employees', 'Employees', 'number');
select api_v1.define_field('company', 'financial_year', 'Financial year', 'number');

select api_v1.save_signal(jsonb_build_object('name', s.name, 'field_key', s.name, 'label', s.label, 'kind', s.kind, 'value', s.value, 'target', 'html', 'fails_run', s.fails_run))
from (values
  ('has_google_tagmanager', 'Google Tag Manager', 'contains', to_jsonb('googletagmanager'::text), false),
  ('has_fb_pixel', 'Facebook pixel', 'contains', to_jsonb($v$fbq('$v$::text), false),
  ('has_tiktok_pixel', 'TikTok pixel', 'contains', to_jsonb('ttq.load('::text), false),
  ('has_hotjar', 'Hotjar', 'contains', to_jsonb('hjid:'::text), false),
  ('has_hubspot', 'HubSpot', 'contains', to_jsonb('hs-script-loader'::text), false),
  ('has_clarity', 'Microsoft Clarity', 'contains', to_jsonb($v$clarity('set'$v$::text), false),
  ('has_cookiebot', 'Cookiebot', 'contains', to_jsonb('cookiebot'::text), false),
  ('seo_has_title', 'SEO: title', 'contains', to_jsonb('<title>'::text), false),
  ('seo_has_description', 'SEO: description', 'contains', to_jsonb($v$<meta name="description"$v$::text), false),
  ('seo_has_canonical', 'SEO: canonical', 'contains', to_jsonb($v$<link rel="canonical"$v$::text), false),
  ('seo_has_og', 'SEO: Open Graph', 'contains', to_jsonb($v$<meta property="og:$v$::text), false),
  ('seo_has_schema', 'SEO: structured data', 'contains', to_jsonb($v$type="application/ld+json"$v$::text), false),
  ('legal_has_fogyasztobarat', 'Legal: Fogyasztóbarát', 'contains', to_jsonb('fogyasztobarat.hu'::text), false),
  ('legal_has_aszfgenerator', 'Legal: ÁSZF generátor', 'contains', to_jsonb('aszfgenerator.hu'::text), false),
  ('legal_has_virtualjog', 'Legal: Virtualjog', 'contains', to_jsonb('api.virtualjog.hu'::text), false),
  ('blocked_mediacenter', 'Blocked: Mediacenter protection', 'contains', to_jsonb('mc_fantasztikus_wp_admin_cms_vedelem'::text), true),
  ('has_webshop_cart', 'Webshop cart', 'pattern',
    to_jsonb($v$href="[^"]*(/kosar|/cart\b|/checkout|/penztar|shop_cart)|>\s*kos[aá]rba\b|"kos[aá]rba\b|kos[aá]rba\s*tesz$v$::text), false)
) as s(name, label, kind, value, fails_run);

select api_v1.save_scrape_profile($json${
  "name": "default",
  "is_default": true,
  "config": {
    "crawl": {
      "max_depth": 2,
      "max_pages": 30,
      "request_timeout": 10,
      "user_agent": "Mozilla/5.0 (compatible; IntelBot/1.0)",
      "follow_subdomains": false,
      "strip_query_strings": false,
      "fetch_strategy": "playwright",
      "playwright_browser": "chromium",
      "stealth_mode": true,
      "page_load_wait": "load",
      "request_delay_ms": [300, 800],
      "max_visits_per_path": 3,
      "preferred_budget": 10,
      "load_iframes": true,
      "exclude_patterns": [],
      "preferred_paths": [
        "/rolunk", "/bemutatkozas", "/cegunrol", "/kapcsolat", "ajanlat", "/contact", "/impresszum", "/imprint",
        "/csapat", "/team", "/adatvedelem", "/adatkezel", "/privacy", "/aszf", "/terms", "altalanos", "feltetel",
        "adatvedel", "/shop_help", "/shop_contact"
      ],
      "skip_extensions": [".pdf", ".jpg", ".jpeg", ".png", ".gif", ".svg", ".zip", ".xls", ".xlsx", ".doc", ".docx"],
      "screenshots": ["home", "product"]
    },
    "contacts": {
      "excluded_domains": [
        "gov.hu", "hbkik.hu", "bkik.hu", "pmkik.hu", "bokik.hu", "cskik.hu", "gymskik.hu", "fmkik.hu", "2x.png",
        "baranyabekeltetes.hu", "naih.hu"
      ],
      "generic_prefixes": ["info", "hello", "contact", "kapcsolat", "support", "sales", "admin", "office", "iroda", "titkarsag"]
    },
    "page_classification": {
      "rules": [
        {"pattern": "/(impresszum|imprint|impressum)", "type": "imprint"},
        {"pattern": "/(rolunk|about|about-us|uber-uns)", "type": "about"},
        {"pattern": "/(csapat|team|our-team)", "type": "team"},
        {"pattern": "/(adatvedelem|privacy|datenschutz)", "type": "privacy"},
        {"pattern": "/(kapcsolat|contact|kontakt)", "type": "contact"},
        {"pattern": "/(aszf|terms|agb)", "type": "terms"},
        {"pattern": "/(termek|product|products|spd)/", "type": "product"}
      ],
      "title_keywords": {
        "imprint": ["impresszum", "imprint", "impressum"],
        "about": ["rólunk", "about us", "über uns"],
        "team": ["csapat", "team"]
      },
      "default_type": "other",
      "home_paths": ["/", ""]
    },
    "checks": {
      "hu.company_info": true,
      "contacts": true,
      "page_content": true,
      "hu.phones": true,
      "social_links": true,
      "webshop.engine": true
    },
    "facts": {
      "tax_no": "hu.company_info.tax_number",
      "reg_no": "hu.company_info.registration_number",
      "legal_name": "hu.company_info.company_name",
      "webshop_engine": "webshop.engine"
    }
  }
}$json$::jsonb);

select api_v1.save_enricher($json${
  "kind": "registry",
  "name": "Hungarian company registry (beszamolo)",
  "trigger": "after_crawl",
  "refresh_after": "180 days",
  "condition": {"any": [{"field": "reg_no", "op": "exists"}, {"field": "tax_no", "op": "exists"}]},
  "writes": ["legal_name", "ceo_name", "revenue", "profit", "employees", "financial_year"],
  "config": {
    "provider": "hu_beszamolo",
    "lookup_order": ["reg", "tax"],
    "tax_number_digits": 8,
    "field_map": {
      "CompanyName": "legal_name",
      "CEO": "ceo_name",
      "Sales": "revenue",
      "Profit": "profit",
      "EmployeesNum": "employees",
      "DisclosureYear": "financial_year"
    }
  }
}$json$::jsonb);

select api_v1.save_enricher($json${
  "kind": "ai_prompt",
  "name": "Lead qualifier",
  "trigger": "after_crawl",
  "writes": ["is_serious", "has_webshop", "profile"],
  "config": {
    "provider": "anthropic_claude",
    "model": "claude-opus-5-5",
    "inputs": ["all_urls", "page_content"],
    "system_prompt": "Your task is to read available data about this company and help with lead qualification.\n\nICP are building material and/or wholesale and/or B2B webshop companies, that presumably have an e-commerce platform, an ERP and maybe some logistics software. They should be big enough in operation that they have meaningful order numbers, and can presumably afford some custom software implementation.\n\nYou get access to links that we scraped and maybe some content. Content is auto-scraped, so might contain irrelevant data (e.g. cookie consent text).\n\nYour job is that based on the info, gather these using your best judgement:\n- does this page have a webshop?\n- is this company serious? (that is, big enough for us or micro-operator)\n- what sector does it work in?\n\nFor sectors, mention if it has a store, has b2b store, and what it sells / does. This is a free form field, you can also leave it empty if its not determinable. Examples: \"wholesale windows and doors\", \"residential building material webshop\", \"machine rental\", \"cleaning materials b2b webshop\", \"planning services\".\n\nThe output should be one JSON only, undeterminable fields can be left empty.\n\nExample output:\n{\"is_serious\": true, \"has_webshop\": true, \"profile\": \"warehouse accessories webshop\"}",
    "user_template": "all urls: [{{all_urls}}] other content: [{{page_content}}]",
    "response_schema": {
      "type": "object",
      "properties": {
        "is_serious": {"type": "boolean"},
        "has_webshop": {"type": "boolean"},
        "profile": {"type": "string"}
      },
      "required": ["is_serious"],
      "additionalProperties": false
    }
  }
}$json$::jsonb);

select api_v1.save_pipeline($json${
  "name": "Outreach",
  "kind": "outreach",
  "stages": [
    {"key": "new", "label": "New"},
    {"key": "strong", "label": "Strong", "is_automatic": true},
    {"key": "needs_check", "label": "Needs check", "is_automatic": true},
    {"key": "qualified", "label": "Qualified"},
    {"key": "contacted", "label": "Contacted"},
    {"key": "replied", "label": "Replied"},
    {"key": "meeting", "label": "Meeting"},
    {"key": "handed_to_sales", "label": "Handed to sales", "kind": "won"},
    {"key": "dead", "label": "Dead", "kind": "lost", "is_automatic": true},
    {"key": "disqualified", "label": "Disqualified", "kind": "lost"},
    {"key": "alternative_services", "label": "Alternative services", "kind": "lost"}
  ]
}$json$::jsonb);

select api_v1.save_pipeline($json${
  "name": "Sales",
  "kind": "sales",
  "stages": [
    {"key": "proposal", "label": "Proposal"},
    {"key": "negotiation", "label": "Negotiation"},
    {"key": "won", "label": "Won", "kind": "won"},
    {"key": "lost", "label": "Lost", "kind": "lost"}
  ]
}$json$::jsonb);

select api_v1.update_workspace_settings('{"packs": {"hu-webshop": 1}}');

select set_config('request.jwt.claims', '', true);
select set_config('request.headers', '', true);
