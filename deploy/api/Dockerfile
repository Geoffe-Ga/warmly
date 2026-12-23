# The Warmly API's image (ADR-0020).
#
# Railway builds it from the commit it deploys, with the service variable
# RAILWAY_DOCKERFILE_PATH=deploy/api/Dockerfile and the repository root as
# the build context. It is kept out of the root on purpose: a root
# Dockerfile would make the Website service build with Docker too. CI
# builds it the same way on every pull request:
#   docker build -f deploy/api/Dockerfile -t warmly-api .
#
# One image, two commands (docs/runbooks/railway.md):
#   pre-deploy  python -m warmly.db.release   migrations, then the login role
#   start       the CMD below                 the API, without those secrets
# It runs with WARMLY_ENV=production, so a missing or unsafe database URL,
# token issuer or app origin stops the process.

# Python 3.13, the version requirements.txt is compiled with. Pinned by
# digest; to move it, look the new tag's digest up and change both.
FROM python:3.13.18-slim@sha256:608ead88b4be5e5f73e861b3fc7cc07076c9565a907051140a252e4d7be36534

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Runtime dependencies only, each checked against its hash.
COPY requirements.txt ./
RUN pip install --require-hashes --no-deps -r requirements.txt

# The API's code and the migrations the pre-deploy step applies
# (warmly/db/migrate.py reads them from /app/supabase/migrations). No tests,
# no frontend.
COPY warmly/ ./warmly/
COPY supabase/migrations/ ./supabase/migrations/

RUN useradd --system --no-create-home --uid 10001 warmly
USER 10001

# Railway sets PORT, which wins over WARMLY_PORT (warmly/main.py).
ENV WARMLY_ENV=production \
    WARMLY_HOST=0.0.0.0 \
    WARMLY_PORT=8080
EXPOSE 8080

# Removes WARMLY_MIGRATION_DATABASE_URL and WARMLY_API_LOGIN_PASSWORD, then
# starts the server as a new program (warmly/entrypoint.py).
CMD ["python", "-m", "warmly.entrypoint"]
