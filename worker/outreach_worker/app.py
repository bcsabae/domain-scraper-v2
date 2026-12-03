from __future__ import annotations

import logging
import os
import signal
from collections.abc import Mapping

from .client import ApiClient
from .environment import SettingsError
from .errors import ApiUnavailable, LoginRejected
from .failures import describe_exception, failure_text
from .handlers import HandlerRegistry
from .health import HealthServer
from .kinds import build_registry
from .kinds.kind_setup import KindSetup
from .loop import LoopConfig, Worker
from .redaction import Redactor
from .settings import Settings, load_settings

log = logging.getLogger("outreach_worker")

EXIT_OK = 0
EXIT_LOGIN_REJECTED = 1
EXIT_BAD_SETTINGS = 2
EXIT_CRASHED = 3
LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s %(message)s"


class StartupError(Exception):
    def __init__(self, message: str, exit_code: int) -> None:
        super().__init__(message)
        self.exit_code = exit_code


def checked_settings(environ: Mapping[str, str]) -> Settings:
    try:
        return load_settings(environ)
    except SettingsError as error:
        raise StartupError(f"invalid settings: {error}", EXIT_BAD_SETTINGS) from None


def checked_registry(setup: KindSetup, registry: HandlerRegistry | None) -> HandlerRegistry:
    try:
        registry = registry if registry is not None else build_registry(setup)
    except SettingsError as error:
        raise StartupError(f"invalid settings: {error}", EXIT_BAD_SETTINGS) from None
    missing = registry.missing(setup.settings.kinds)
    if missing:
        raise StartupError(f"no handler registered for job kinds {missing}", EXIT_BAD_SETTINGS)
    return registry


def first_login(api: ApiClient) -> None:
    try:
        api.login()
    except LoginRejected as error:
        raise StartupError(f"worker login rejected: {error.code}", EXIT_LOGIN_REJECTED) from None
    except ApiUnavailable as error:
        log.warning("Supabase not reachable yet (%s); the loop keeps retrying", error.code)


def health_server(settings: Settings, worker: Worker) -> HealthServer:
    try:
        return HealthServer(settings.health_host, settings.health_port, worker.health)
    except OSError as error:
        raise StartupError(
            f"health endpoint cannot listen on {settings.health_host}:{settings.health_port}: {error.strerror}",
            EXIT_BAD_SETTINGS,
        ) from None


def install_stop_signals(worker: Worker) -> None:
    for signum in (signal.SIGTERM, signal.SIGINT):
        signal.signal(signum, lambda received, frame: worker.stop())


def serve(settings: Settings, registry: HandlerRegistry, redactor: Redactor) -> None:
    try:
        run_worker(settings, registry, redactor)
    except StartupError:
        raise
    except Exception as error:
        message = failure_text(describe_exception(error), redactor.redact)
        raise StartupError(f"worker crashed: {message}", EXIT_CRASHED) from None


def run_worker(settings: Settings, registry: HandlerRegistry, redactor: Redactor) -> None:
    api = ApiClient.from_settings(settings, redactor)
    try:
        first_login(api)
        worker = Worker(api, api, registry, LoopConfig.from_settings(settings))
        health = health_server(settings, worker)
        health.start()
        install_stop_signals(worker)
        try:
            worker.run()
        finally:
            health.stop()
    finally:
        api.close()


def main(environ: Mapping[str, str] | None = None, registry: HandlerRegistry | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format=LOG_FORMAT)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    environ = os.environ if environ is None else environ
    redactor = Redactor()
    try:
        settings = checked_settings(environ)
        redactor.add(*settings.secret_values())
        serve(settings, checked_registry(KindSetup(settings, environ, redactor), registry), redactor)
    except StartupError as error:
        log.error("%s", error)
        return error.exit_code
    return EXIT_OK
