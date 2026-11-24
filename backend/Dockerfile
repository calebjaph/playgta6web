# syntax=docker/dockerfile:1

FROM golang:1.27.4-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential cmake ninja-build pkg-config git python3 python3-protobuf protobuf-compiler \
        libopus-dev libssl-dev libcurl4-openssl-dev libjson-c-dev libminiupnpc-dev libevent-dev \
    && rm -rf /var/lib/apt/lists/*
ARG CHIAKI_REV=43728af2e639fecb8a7af1cd68c29820a40de973
RUN git clone https://github.com/streetpea/chiaki-ng.git /tmp/chiaki \
    && git -C /tmp/chiaki checkout ${CHIAKI_REV} \
    && git -C /tmp/chiaki submodule update --init third-party/nanopb third-party/jerasure third-party/gf-complete third-party/curl
# The library target is chiaki-lib. The installable target named chiaki is the Qt GUI, which this image does not build.
RUN cmake -G Ninja -S /tmp/chiaki -B /tmp/chiaki/build \
        -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_INSTALL_PREFIX=/usr/local \
        -DCHIAKI_ENABLE_TESTS=OFF \
        -DCHIAKI_ENABLE_CLI=OFF \
        -DCHIAKI_ENABLE_GUI=OFF \
        -DCHIAKI_ENABLE_FFMPEG_DECODER=OFF \
        -DCHIAKI_ENABLE_PI_DECODER=OFF \
        -DCHIAKI_ENABLE_SETSU=OFF \
        -DCHIAKI_ENABLE_STEAMDECK_NATIVE=OFF \
        -DCHIAKI_ENABLE_SPEEX=OFF \
        -DCHIAKI_ENABLE_STEAM_SHORTCUT=OFF \
        -DCHIAKI_USE_SYSTEM_CURL=OFF \
        -DBUILD_SHARED_LIBS=ON \
        -DCMAKE_POSITION_INDEPENDENT_CODE=ON \
    && cmake --build /tmp/chiaki/build --target chiaki-lib \
    && mkdir -p /usr/local/lib /usr/local/include/chiaki \
    && cp -a /tmp/chiaki/build/lib/libchiaki.so* /usr/local/lib/ \
    && cp -a /tmp/chiaki/lib/include/chiaki/. /usr/local/include/chiaki/ \
    && cp /tmp/chiaki/build/lib/include/chiaki/config.h /usr/local/include/chiaki/config.h \
    && ldconfig
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=1 go build -tags chiaki -o /out/server ./cmd/server && \
    CGO_ENABLED=1 go build -tags chiaki -o /out/ps5ctl ./cmd/ps5ctl

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates libopus0 libssl3 zlib1g libjson-c5 libminiupnpc17 libevent-2.1-7 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 65532 --no-create-home --shell /usr/sbin/nologin app
COPY --from=build /usr/local/lib/libchiaki.so* /usr/local/lib/
COPY --from=build /out/server /out/ps5ctl /usr/local/bin/
RUN ldconfig
USER 65532:65532
EXPOSE 8080/tcp
EXPOSE 40200-40400/udp
ENTRYPOINT ["server"]
