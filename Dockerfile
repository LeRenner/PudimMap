FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS frontend
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY scripts/build-map.mjs scripts/
RUN node scripts/build-map.mjs
ADD --checksum=sha256:57e40e8c512bd8042d0a3a251f19d0d1c8523ad963c666c3c6643bada4dc92d0 https://codeload.github.com/protomaps/basemaps-assets/tar.gz/028c18f713baecad011301ff7a69acc39bcc2ae7 /tmp/map-assets.tgz
RUN mkdir -p site/map-assets/sprites site/licenses \
    && tar --extract --gzip --file=/tmp/map-assets.tgz --directory=site/map-assets --strip-components=1 --wildcards '*/fonts/*' \
    && tar --extract --gzip --file=/tmp/map-assets.tgz --directory=site/map-assets/sprites --strip-components=3 --wildcards '*/sprites/v4/dark*' \
    && cp node_modules/maplibre-gl/LICENSE.txt site/licenses/maplibre.txt \
    && cp site/map-assets/fonts/OFL.txt site/licenses/noto-sans.txt

FROM golang:1.27.4-bookworm@sha256:ce59b41415e2524ae99926fe1f37ce48ba8c194dcbd2a56a65436cdcefa2bd34 AS build
WORKDIR /src
COPY main.go .
COPY site/ site/
COPY --from=frontend /src/site/ site/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/pudim-map main.go

FROM scratch
COPY --from=build /out/pudim-map /pudim-map
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/pudim-map"]
