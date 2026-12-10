# Stage 1: Build
FROM registry.access.redhat.com/ubi10/nodejs-22:10.2-1788329676@sha256:b0c5f09854f6d56eb8651290723f0a9cc088c00ce52d3597ad52eced0e50cda5 AS builder

USER 0
WORKDIR /pdf-gen

# Install build tools for native npm modules (node-gyp)
RUN mkdir -p bin \
 && dnf install -y python3 make gcc-c++ git \
 && dnf clean all

# Install npm dependencies from lockfile — separate layer so code changes don't bust npm cache
COPY package*.json ./
RUN PUPPETEER_SKIP_DOWNLOAD=true npm ci

# Copy source after dependency install
COPY . .

# Download pinned chrome-headless-shell, validate build, produce production bundle
ENV NODE_ENV=production
RUN npx @puppeteer/browsers install chrome-headless-shell@156.0.8078.47 --path /opt/app-root/src/.cache/puppeteer \
 && node circular.js \
 && npm run build \
 && npm prune --omit=dev

# Stage 2: Runtime
FROM registry.access.redhat.com/ubi10/nodejs-22-minimal:10.2-1788245048@sha256:dd2ef4164a4d155a002c431d185847bfe2c508d34afb1384c56be023bae3037e

USER 0
WORKDIR /pdf-gen

# Install Chrome runtime dependencies and strip base-image npm/nodemon
# (not needed at runtime; their vulnerable transitive deps trigger grype)
RUN microdnf update -y \
 && microdnf install -y bzip2 fontconfig pango \
  libXcomposite libXcursor libXdamage \
  libXext libXi libXtst cups-libs \
  libXrandr alsa-lib \
  atk gtk3 libdrm mesa-libgbm libxshmfence \
  nss && microdnf clean all \
 && rm -rf /usr/lib/node_modules /usr/lib/node_modules_22 /usr/bin/npm /usr/bin/npx /usr/bin/nodemon

# Noto Sans CJK 2.004 for Japanese, Korean and Chinese: the same files as Fedora's
# google-noto-sans-cjk-fonts, which UBI 10 does not ship.
ARG NOTO=https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004
ADD --checksum=sha256:b76b0433203017ca80401b2ee0dd69350349871c4b19d504c34dbdd80541690a $NOTO/Sans/OTC/NotoSansCJK-Regular.ttc /usr/share/fonts/noto-sans-cjk/
ADD --checksum=sha256:faa5f3656a78b2e2d450d27fe8382c778bc2b6bb5ea29c986664a6a435056ceb $NOTO/Sans/OTC/NotoSansCJK-Bold.ttc /usr/share/fonts/noto-sans-cjk/
ADD --checksum=sha256:6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2 $NOTO/LICENSE /usr/share/fonts/noto-sans-cjk/
COPY config/fontconfig/65-noto-sans-cjk.conf /etc/fonts/conf.d/
RUN chmod -R a+rX /usr/share/fonts/noto-sans-cjk && fc-cache -f

# Copy application artifacts from builder
COPY --chown=1001:0 --from=builder /pdf-gen/dist ./dist
COPY --chown=1001:0 --from=builder /pdf-gen/node_modules ./node_modules
COPY --chown=1001:0 --from=builder /pdf-gen/package.json ./package.json
COPY --chown=1001:0 --from=builder /pdf-gen/public ./public
COPY --chown=1001:0 --from=builder /pdf-gen/docs/openapi.json ./docs/openapi.json
COPY --chown=1001:0 scripts/chrome-smoke.mjs ./scripts/chrome-smoke.mjs
COPY --chown=1001:0 src/common/browserClusterOptions.js ./src/common/browserClusterOptions.js
COPY --chown=1001:0 src/common/chromiumExecutablePath.js ./src/common/chromiumExecutablePath.js

# Copy chrome-headless-shell binary
COPY --chown=1001:0 --from=builder /opt/app-root/src/.cache/puppeteer /opt/app-root/src/.cache/puppeteer

ENV HOME=/opt/app-root/src
ENV XDG_CONFIG_HOME="/tmp/.chromium"
ENV XDG_CACHE_HOME="/tmp/.chromium"
ENV NODE_ENV=production
ENV DEBUG=puppeteer-cluster:*

# Drop to non-root user for runtime (OpenShift restricted-SCC compatible)
RUN chown -R 1001:0 /pdf-gen && chmod -R g=u /pdf-gen && \
    chmod -R g=u /opt/app-root/src/.cache/puppeteer
USER 1001

# Fails the build if the runtime user cannot render every console language.
RUN --mount=type=bind,source=scripts/check-i18n-runtime.sh,target=/tmp/check-i18n-runtime.sh \
    sh /tmp/check-i18n-runtime.sh

EXPOSE 8000
CMD ["node", "./dist/server.js"]
