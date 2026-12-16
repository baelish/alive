# Build on the runner's own platform and cross-compile for the target, so
# multi-platform images don't compile Go under emulation. Base images are
# pinned by digest; Dependabot keeps the versions and digests up to date.
FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine3.25@sha256:5f45016684b61f62471a0fb44e9f5db16a4583df2cd2897c8e601123415c124d AS builder
ARG TARGETOS
ARG TARGETARCH
COPY ./ /workdir/
RUN apk add git
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -C /workdir -o /workdir/alive ./cmd/server

FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e

ARG BUILD_COMMIT
ARG BUILD_DATE
ARG BUILD_IMAGE
ARG BUILD_VERSION

LABEL org.label-schema.schema-version="1.0"
LABEL org.label-schema.build-date="$BUILD_DATE"
LABEL org.label-schema.name="$BUILD_IMAGE"
LABEL org.label-schema.vcs-url="https://github.com/baelish/alive"
LABEL org.label-schema.vcs-ref="$BUILD_COMMIT"
LABEL org.label-schema.version="$BUILD_VERSION"

RUN mkdir /app
WORKDIR /app
COPY --from=builder /workdir/alive .
RUN addgroup -g 9001 alive && adduser -h /data -D -u 9001 -G alive alive
USER alive:alive
ENTRYPOINT [ "./alive", "--data-path=/data", "--static-path=/data/static", "--default-static" ]
