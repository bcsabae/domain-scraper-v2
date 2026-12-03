from __future__ import annotations

import pytest

from intel_framework.parsing import FILE_EXTENSIONS, page_emails


def test_retina_image_names_are_not_emails() -> None:
    html = (
        '<img srcset="/wp-content/uploads/logo@2x.8283d9f0-300x200.png 2x">'
        '<a href="mailto:info@balintszerszam.hu">info@balintszerszam.hu</a>'
    )
    assert page_emails(html) == ["info@balintszerszam.hu"]


@pytest.mark.parametrize("extension", FILE_EXTENSIONS)
def test_every_file_extension_is_refused(extension: str) -> None:
    assert page_emails(f"icon@2x.{extension.upper()} sales@shop.example") == ["sales@shop.example"]
