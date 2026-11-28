FROM golang:1.27.4-bookworm@sha256:ce59b41415e2524ae99926fe1f37ce48ba8c194dcbd2a56a65436cdcefa2bd34 AS build
WORKDIR /src
COPY main.go .
COPY site/ site/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/pudim-map main.go

FROM scratch
COPY --from=build /out/pudim-map /pudim-map
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/pudim-map"]
