FROM mcr.microsoft.com/playwright/python:v1.61.0-noble@sha256:a9731514f24121d1dcd25d58d0a38146646d290a5998fd80d3e533e7b5e21c69

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    VIRTUAL_ENV=/opt/venv \
    PATH=/opt/venv/bin:$PATH \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    WORK_DIR=/var/lib/outreach-worker/jobs

COPY requirements.txt /tmp/requirements.txt
RUN python3 -m virtualenv --no-periodic-update --no-setuptools --no-wheel /opt/venv \
    && /opt/venv/bin/pip install --require-hashes --no-deps --only-binary=:all: -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt \
    && install -d -o pwuser -g pwuser -m 0700 /var/lib/outreach-worker /var/lib/outreach-worker/jobs

WORKDIR /app
COPY outreach_worker ./outreach_worker
COPY crawl_engine ./crawl_engine
COPY crawl_checks ./crawl_checks
COPY net_guard ./net_guard

USER pwuser

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["python", "-m", "outreach_worker.health", "--probe"]

ENTRYPOINT ["python", "-m", "outreach_worker"]
