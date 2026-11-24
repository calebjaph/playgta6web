# syntax=docker/dockerfile:1

FROM golang:1.27.4-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /out/server ./cmd/server && \
    CGO_ENABLED=0 go build -o /out/ps5ctl ./cmd/ps5ctl

FROM ubuntu:22.04
RUN useradd --uid 65532 --no-create-home --shell /usr/sbin/nologin app
COPY --from=build /out/server /out/ps5ctl /usr/local/bin/
USER 65532:65532
EXPOSE 8080/tcp
EXPOSE 40200-40400/udp
ENTRYPOINT ["server"]
