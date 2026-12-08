# Edge servisi: Go build stage + Docker Hub dışı runtime imajı.
FROM golang:1.19-alpine AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -o /out/edge ./cmd/edge

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/edge /edge
ENTRYPOINT ["/edge"]
