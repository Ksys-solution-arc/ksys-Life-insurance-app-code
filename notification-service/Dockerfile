FROM rust:1-slim AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock* ./
COPY src ./src
RUN cargo build --release

FROM debian:trixie-slim
# Debian security fixes published after this base image (re-applied on every build).
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 --no-create-home app
COPY --from=build /src/target/release/notification-service /usr/local/bin/notification-service
EXPOSE 8086
USER app
CMD ["notification-service"]
