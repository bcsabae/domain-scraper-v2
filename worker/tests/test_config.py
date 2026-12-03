import pytest

from crawl_checks.registry import CHECKS, DEFAULT_CHECKS
from crawl_engine.config import DEFAULTS, REDACTED, ConfigError, deep_merge, resolve_config
from tests.pack import pack_profile


def resolve(default=None, profile=None, secrets=None):
    return resolve_config(default or {}, profile or {}, secrets or {}, CHECKS, DEFAULT_CHECKS)


def test_deep_merge_merges_objects_and_replaces_lists():
    base = {"crawl": {"max_pages": 5, "preferred_paths": ["/a", "/b"]}, "keep": {"x": 1}}
    override = {"crawl": {"max_depth": 1, "preferred_paths": ["/c"]}}
    assert deep_merge(base, override) == {
        "crawl": {"max_pages": 5, "max_depth": 1, "preferred_paths": ["/c"]},
        "keep": {"x": 1},
    }


def test_deep_merge_leaves_inputs_untouched():
    base = {"crawl": {"max_pages": 5}}
    deep_merge(base, {"crawl": {"max_pages": 6}})
    assert base == {"crawl": {"max_pages": 5}}


def test_code_defaults_apply_without_layers():
    config = resolve()
    assert config.crawl.max_pages == DEFAULTS["crawl"]["max_pages"] == 100
    assert config.crawl.screenshots == ["home"]
    assert config.enabled_checks() == ["contacts", "page_content", "social_links"]
    assert config.facts == {}


def test_three_layers_in_order():
    default = {"crawl": {"max_pages": 30, "max_depth": 2, "screenshots": ["home", "product"]}}
    profile = {"crawl": {"max_depth": 1, "screenshots": ["contact"]}, "checks": {"hu.phones": True}}
    config = resolve(default, profile)
    assert config.crawl.max_pages == 30
    assert config.crawl.max_depth == 1
    assert config.crawl.screenshots == ["contact"]
    assert config.crawl.request_timeout == 5
    assert config.enabled_checks() == ["contacts", "page_content", "social_links", "hu.phones"]


def test_profile_list_replaces_default_list():
    default = {"page_classification": {"rules": [{"pattern": "/a", "type": "a"}, {"pattern": "/b", "type": "b"}]}}
    profile = {"page_classification": {"rules": [{"pattern": "/c", "type": "c"}]}}
    config = resolve(default, profile)
    assert [rule.type for rule in config.page_classification.rules] == ["c"]
    assert config.page_classification.default_type == "other"


def test_pack_profile_resolves():
    config = resolve(pack_profile())
    assert config.crawl.fetch_strategy == "playwright"
    assert config.crawl.screenshots == ["home", "product"]
    assert set(config.enabled_checks()) == {
        "hu.company_info",
        "contacts",
        "page_content",
        "hu.phones",
        "social_links",
        "webshop.engine",
    }
    assert config.facts["tax_no"] == "hu.company_info.tax_number"


def test_secret_lands_in_its_config_path_and_is_redacted():
    config = resolve(secrets={"proxy_url": "http://user:pass@proxy.example:8080"})
    assert config.crawl.proxy_url == "http://user:pass@proxy.example:8080"
    assert config.redacted()["crawl"]["proxy_url"] == REDACTED


def test_secret_overrides_layers():
    config = resolve({"crawl": {"proxy_url": "http://a"}}, {}, {"proxy_url": "http://b"})
    assert config.crawl.proxy_url == "http://b"


def test_unknown_secret_is_rejected():
    with pytest.raises(ConfigError, match="unknown secret: api_key"):
        resolve(secrets={"api_key": "x"})


@pytest.mark.parametrize(
    ("profile", "message"),
    [
        ({"crawl": {"fetch_strategy": "curl"}}, "crawl.fetch_strategy"),
        ({"crawl": {"max_depth": -1}}, "crawl.max_depth"),
        ({"crawl": {"max_pages": 0}}, "crawl.max_pages"),
        ({"crawl": {"max_pages": "30"}}, "crawl.max_pages"),
        ({"crawl": {"request_delay_ms": [800, 300]}}, "crawl.request_delay_ms"),
        ({"crawl": {"request_delay_ms": [300]}}, "crawl.request_delay_ms"),
        ({"crawl": {"request_delay_ms": [-1, 300]}}, "crawl.request_delay_ms"),
        ({"crawl": {"preferred_budget": -1}}, "crawl.preferred_budget"),
        ({"crawl": {"max_visits_per_path": 0}}, "crawl.max_visits_per_path"),
        ({"crawl": {"request_timeout": 0}}, "crawl.request_timeout"),
        ({"crawl": {"run_deadline_seconds": 0}}, "crawl.run_deadline_seconds"),
        ({"crawl": {"page_load_wait": "forever"}}, "crawl.page_load_wait"),
        ({"crawl": {"stealth_mode": "yes"}}, "crawl.stealth_mode"),
        ({"crawl": {"exclude_patterns": ["("]}}, "invalid regular expression"),
        ({"crawl": {"screenshots": "home"}}, "crawl.screenshots"),
        ({"crawl": {"unknown_key": 1}}, "crawl.unknown_key"),
        ({"page_classification": {"rules": [{"pattern": "[", "type": "x"}]}}, "invalid regular expression"),
        ({"output": {"path": "x"}}, "output"),
        ({"checks": {"hu.phones": "yes"}}, "checks.hu.phones"),
        ({"facts": {"tax_no": ""}}, "facts.tax_no"),
        ({"crawl": {"screenshots": ["home", "../x"]}}, "screenshot kind"),
        ({"crawl": {"screenshots": ["home page"]}}, "screenshot kind"),
        ({"crawl": {"proxy_url": "socks5://proxy.example:1080"}}, "upstream proxy must be an http:// URL"),
        ({"crawl": {"playwright_browser": "firefox"}}, "crawl.playwright_browser"),
    ],
)
def test_invalid_config_raises_config_error(profile, message):
    with pytest.raises(ConfigError, match=message):
        resolve(profile=profile)


def test_unknown_check_name_is_rejected():
    with pytest.raises(ConfigError, match="unknown checks: whois"):
        resolve(profile={"checks": {"whois": True, "hu.phones": True}})


def test_niche_checks_need_a_profile_and_any_check_can_be_disabled():
    assert "hu.phones" not in resolve().enabled_checks()
    config = resolve(profile={"checks": {"contacts": False, "page_content": False, "hu.phones": True}})
    assert config.enabled_checks() == ["social_links", "hu.phones"]


def test_without_default_checks_nothing_is_enabled():
    assert resolve_config({}, {}, {}, CHECKS).enabled_checks() == []


@pytest.mark.parametrize("layer", [[], "x", 3])
def test_layers_must_be_objects(layer):
    with pytest.raises(ConfigError, match="profile must be an object"):
        resolve_config({}, layer, {}, CHECKS, DEFAULT_CHECKS)


def test_merged_budget_not_below_max_pages_is_clamped():
    config = resolve({"crawl": {"max_pages": 30, "preferred_budget": 10}}, {"crawl": {"max_pages": 10}})
    assert (config.crawl.max_pages, config.crawl.preferred_budget) == (10, 9)


def test_budget_below_max_pages_is_kept():
    assert resolve({"crawl": {"max_pages": 30, "preferred_budget": 10}}).crawl.preferred_budget == 10
