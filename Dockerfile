FROM rust:1-bookworm AS build
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY rust/ rust/
COPY src/data/songkhla-land-index.json src/data/
COPY src/lib/line-recovery/menu.json src/lib/line-recovery/
RUN cargo build --release --locked --bin chantakorn

FROM debian:bookworm-slim
WORKDIR /app
RUN install -d -o 10001 -g 10001 -m 0700 /data
COPY --from=build /build/target/release/chantakorn /usr/local/bin/chantakorn
COPY public/ public/
COPY rust/fonts/ rust/fonts/
COPY src/lib/line-recovery/original-rich-menu.jpg src/lib/line-recovery/
USER 10001:10001
ENV BIND=0.0.0.0:3000 SITE_ORIGIN=http://localhost:3000 DATABASE_PATH=/data/chantakorn.sqlite3
EXPOSE 3000
VOLUME ["/data"]
ENTRYPOINT ["chantakorn"]
