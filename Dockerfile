# Maxwell Power's Documenso: the official v2.21.1 image with five changes, the
# e-records consent popup (patches/0001-esign-consent-popup.patch), the
# document's name in email subjects (patches/0002-deal-name-in-email-subjects.patch),
# an "Open-source notices" link on recipient pages (patches/0003-source-code-link.patch),
# the signer's real IP address behind the load balancer
# (patches/0004-real-client-ip.patch) and no signing-card sharing
# (patches/0005-no-signing-card-sharing.patch).
#
# Build from this folder:  docker build -t documenso-maxwell documenso/
# Runs exactly like documenso/documenso:v2.21.1 (same variables, plus
# NEXT_PRIVATE_TRUSTED_PROXIES for patch 0004, same start script); only the web
# app's compiled files differ.
#
# AGPL section 13: anyone who signs through a modified Documenso must be able to
# get its source. The source is upstream v2.21.1 plus the patches in this folder.

ARG DOCUMENSO_VERSION=v2.21.1

FROM alpine/git:latest AS source
ARG DOCUMENSO_VERSION
WORKDIR /src
RUN git clone --depth 1 --branch "${DOCUMENSO_VERSION}" https://github.com/documenso/documenso.git .
COPY patches/ /patches/
RUN for p in /patches/*.patch; do git apply --verbose "$p"; done

FROM node:24-alpine3.23 AS build
RUN apk add --no-cache libc6-compat jq make cmake g++ openssl bash font-freefont
WORKDIR /app
COPY --from=source /src/ .
COPY verify-npm-release-age.mjs /usr/local/bin/verify-npm-release-age.mjs
ENV HUSKY=0 DOCKER_OUTPUT=1 NODE_OPTIONS="--max-old-space-size=8192" \
    NEXT_PRIVATE_ENCRYPTION_KEY=CAFEBABE NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY=DEADBEEF \
    NEXT_PUBLIC_BASE_PATH=""
# npm ci installs versions already selected by the lockfile without checking their age.
RUN node /usr/local/bin/verify-npm-release-age.mjs && \
    npm ci --registry=https://registry.npmjs.org/ --no-audit --no-fund
RUN npx turbo run build --filter=@documenso/remix...

FROM documenso/documenso:${DOCUMENSO_VERSION}
COPY --from=build --chown=nodejs:nodejs /app/apps/remix/build /app/apps/remix/build
