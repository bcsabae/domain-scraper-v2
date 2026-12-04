select plan(20);
select tests.as_admin();

select is((select count(*)::int from core.signals where workspace_id = :'workspace_id'), 17, 'all 17 signals are installed');
select is((select count(*)::int from core.signals where workspace_id = :'workspace_id' and fails_run), 1, 'one signal marks a blocked site');
select is((select kind from core.signals where workspace_id = :'workspace_id' and name = 'has_webshop_cart'), 'pattern', 'the cart signal is a pattern');
select is(
  (select count(*)::int from core.field_definitions where workspace_id = :'workspace_id' and type = 'boolean'),
  19, 'each signal has its boolean field, plus the qualifier''s two'
);
select ok((select is_default from core.scrape_profiles where workspace_id = :'workspace_id' and name = 'default'), 'the default scrape profile is installed');
select is(
  (select jsonb_array_length(config #> '{crawl,preferred_paths}') from core.scrape_profiles where workspace_id = :'workspace_id'),
  20, 'with today''s preferred paths'
);
select is(
  (select config -> 'facts' from core.scrape_profiles where workspace_id = :'workspace_id' and is_default),
  '{"tax_no": "hu.company_info.tax_number", "reg_no": "hu.company_info.registration_number", "legal_name": "hu.company_info.company_name", "webshop_engine": "webshop.engine"}'::jsonb,
  'the crawl fills the tax and registration numbers, the legal name and the webshop engine'
);
select ok(
  (select config #> '{crawl,screenshots}' = '["home", "product"]' and config #> '{page_classification,rules}' @> '[{"type": "product"}]'
   from core.scrape_profiles where workspace_id = :'workspace_id' and is_default),
  'the homepage and a product page are screenshotted'
);
select results_eq(
  format($$select kind, config ->> 'provider', "trigger" from core.enrichers where workspace_id = %L order by kind$$, :'workspace_id'),
  $$values ('ai_prompt'::text, 'openai_compatible_llm'::text, 'after_crawl'::text), ('registry', 'hu_beszamolo', 'after_crawl')$$,
  'the AI qualifier and the registry enricher run after a crawl'
);
select is(
  (select writes from core.enrichers where workspace_id = :'workspace_id' and kind = 'ai_prompt'),
  array['is_serious', 'has_webshop', 'profile'],
  'the qualifier writes its three fields'
);
select results_eq(
  format($$select p.kind, count(s.*)::int from core.pipelines p join core.stages s on s.pipeline_id = p.id where p.workspace_id = %L group by p.kind order by p.kind$$, :'workspace_id'),
  $$values ('outreach'::text, 11), ('sales', 4)$$,
  'outreach and sales pipelines are installed'
);
select is(
  (select array_agg(key::text order by position) from core.stages s join core.pipelines p on p.id = s.pipeline_id where p.workspace_id = :'workspace_id' and p.kind = 'outreach' and s.kind = 'lost'),
  array['dead', 'disqualified', 'alternative_services'],
  'with today''s outcome stages'
);
select is(
  (select array_agg(key::text order by position) from core.stages s join core.pipelines p on p.id = s.pipeline_id where p.workspace_id = :'workspace_id' and p.kind = 'outreach' and s.is_automatic),
  array['strong', 'needs_check', 'dead'],
  'with triage stages that qualification rules keep sorting'
);

select tests.as_user(:'owner_id');
select api_v1.upsert_company('{"name": "Shop", "country": "HU", "tax_no": "12345678"}', '[{"kind": "domain", "url": "shop.test"}]') as co \gset
select lives_ok(
  format($$select api_v1.run_enricher((select id from api_v1.enrichers where kind = 'registry'), array[%L]::uuid[])$$, :'co'),
  'the registry enricher accepts a company with a tax number'
);
select is((select count(*)::int from api_v1.jobs where kind = 'registry'), 1, 'and queues the lookup');

select tests.as_admin();
select is(
  (select value #>> '{}' from core.signals where workspace_id = :'workspace_id' and name = 'has_webshop_cart'),
  $v$href="[^"]*(/kosar|/cart\b|/checkout|/penztar|shop_cart)|>\s*kos[aá]rba\b|"kos[aá]rba\b|kos[aá]rba\s*tesz$v$,
  'the cart pattern is today''s, byte for byte'
);
select ok(
  (select config ->> 'system_prompt' like 'Your task is to read available data about this company%'
      and config ->> 'system_prompt' like '%"profile": "warehouse accessories webshop"}'
   from core.enrichers where workspace_id = :'workspace_id' and kind = 'ai_prompt'),
  'the qualifier prompt is the n8n one'
);
select is(
  (select array_agg(key::text order by key) from core.field_definitions where workspace_id = :'workspace_id' and type <> 'boolean'),
  array['brand_name', 'ceo_name', 'employees', 'financial_year', 'greeting_name', 'product_url', 'profile', 'profit', 'revenue', 'webshop_engine'],
  'the company fields are installed'
);
select tests.as_user(:'owner_id');
select is(
  api_v1.define_field('company', 'brand_name', 'Brand name', 'text'),
  (select id from api_v1.field_definitions where entity = 'company' and key = 'brand_name'),
  'pack steps can be re-applied without duplicates'
);
select is((select settings #>> '{packs,hu-webshop}' from api_v1.workspaces), '1', 'the workspace records the installed pack version');

select * from finish();
