IMAGE ?= registry.internal.pudim.xyz/lerenner/pudim-map
TAG ?= $(shell git rev-parse --short HEAD)
PLATFORM ?= linux/amd64

.PHONY: data build push

data:
	python3 scripts/export-site-data.py

build: data
	docker build --platform "$(PLATFORM)" --tag "$(IMAGE):$(TAG)" .

push: build
	docker push "$(IMAGE):$(TAG)"
