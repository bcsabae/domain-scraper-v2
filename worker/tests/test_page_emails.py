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


@pytest.mark.parametrize(
    "extension",
    ["woff", "woff2", "ttf", "otf", "eot", "mp4", "webm", "mp3", "bmp", "tif", "tiff", "zip"],
)
def test_font_media_and_archive_files_are_refused(extension: str) -> None:
    assert extension in FILE_EXTENSIONS
    assert page_emails(f'<link href="/fonts/inter@3x.{extension}"> info@shop.example') == ["info@shop.example"]


def test_an_email_run_into_following_digits_is_kept() -> None:
    assert page_emails("e-mail: info@shop.hu06301234567") == ["info@shop.hu"]
