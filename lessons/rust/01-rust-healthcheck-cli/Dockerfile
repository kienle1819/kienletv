# Build trong rust:alpine (musl → binary tĩnh), chạy trong image rỗng FROM scratch.
FROM rust:alpine AS build
WORKDIR /src
COPY Cargo.toml ./
COPY src ./src
RUN cargo build --release

FROM scratch
COPY --from=build /src/target/release/linkngan-check /linkngan-check
ENTRYPOINT ["/linkngan-check"]
