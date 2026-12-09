# The Warmly API's image (issue 61; ADR-0011).
#
# Built once per commit by .github/workflows/deploy.yml, from the
# repository root:
#   docker build -f deploy/api/Dockerfile -t warmly-api:<commit> .
# The same image, checked by its ID, is released to development and then
# to production. Every deployed environment runs with WARMLY_ENV=production,
# so a missing or unsafe database URL or token issuer stops the process.

# Python 3.13, the version requirements.txt is compiled with. Pinned by
# digest; to move it, look the new tag's digest up and change both.
FROM python:3.13.18-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Runtime dependencies only, each checked against its hash.
COPY requirements.txt ./
RUN pip install --require-hashes --no-deps -r requirements.txt

# The API's code and nothing else: no tests, no frontend, no migrations
# (those run from the pipeline, before this image is released).
COPY warmly/ ./warmly/

RUN useradd --system --no-create-home --uid 10001 warmly
USER 10001

ENV WARMLY_ENV=production \
    WARMLY_HOST=0.0.0.0 \
    WARMLY_PORT=8080
EXPOSE 8080

CMD ["python", "-c", "from warmly.main import serve; serve()"]
