REGISTRY ?= registry.internal.pudim.xyz
IMAGE ?= $(REGISTRY)/lerenner/pudim-map
TAG ?= $$(git rev-parse --short HEAD)
PLATFORM ?= linux/amd64
FLIGHT_SOURCE ?= backend/flights.csv
PINS_INBOX ?= pins-inbox
GITOPS ?= ../NeuPudimnetes
KUBECTL ?= kubectl
KUBE_CONTEXT ?= default
KUBE_TIMEOUT ?= 180s
KUBE = $(KUBECTL) --context "$(KUBE_CONTEXT)" --namespace pudim-map
MANIFEST := apps/pudim-map/manifests/pudim-map.deployment.yml

export COMMIT_MESSAGE := $(value MESSAGE)

.PHONY: data import-flights prepare-pins publish-pins build push check-send send

data:
	python3 scripts/export-site-data.py
	python3 scripts/map-coverage.py > site/map-coverage.json

import-flights:
	@if [ -f "$(FLIGHT_SOURCE)" ]; then \
		printf 'Importing %s into data/flights.csv\n' "$(FLIGHT_SOURCE)"; \
		python3 scripts/import-flights.py "$(FLIGHT_SOURCE)" data/flights.csv; \
	elif [ "$(FLIGHT_SOURCE)" = backend/flights.csv ]; then \
		echo 'No local flight export found. Using data/flights.csv.'; \
	else \
		printf 'Flight source not found: %s\n' "$(FLIGHT_SOURCE)" >&2; exit 1; \
	fi

prepare-pins:
	python3 scripts/import-pins.py "$(PINS_INBOX)"

publish-pins: prepare-pins
	cp "$(PINS_INBOX)/pins.json" site/pins.json

build: data
	docker build --platform "$(PLATFORM)" --tag "$(IMAGE):$(TAG)" .

push: build
	docker push "$(IMAGE):$(TAG)"

check-send:
	@set -eu; \
	live=$$($(KUBE) get deployment pudim-map \
		-o 'jsonpath={.spec.template.spec.containers[?(@.name=="pudim-map")].image}{" "}{.spec.template.spec.containers[?(@.name=="pudim-map")].imagePullPolicy}{" "}{.spec.selector.matchLabels.app}'); \
	case "$$live" in \
		"$(IMAGE)@sha256:"*" IfNotPresent pudim-map") ;; \
		*) printf 'Unexpected PudimMap deployment configuration: %s\n' "$$live" >&2; exit 1 ;; \
	esac

send: check-send import-flights
	@set -- "$(PINS_INBOX)"/*.zip; \
	if [ -f "$$1" ]; then $(MAKE) publish-pins; fi
	$(MAKE) data
	@set -eu; \
	test "$$(git branch --show-current)" = main || { echo 'Run make send from the PudimMap main branch.' >&2; exit 1; }; \
	test "$$(git -C "$(GITOPS)" branch --show-current)" = main && \
		test -z "$$(git -C "$(GITOPS)" status --porcelain)" || \
		{ echo 'Run make send with a clean NeuPudimnetes main checkout.' >&2; exit 1; }; \
	git -C "$(GITOPS)" pull --ff-only origin main; \
	test "$$(git -C "$(GITOPS)" rev-parse HEAD)" = "$$(git -C "$(GITOPS)" rev-parse FETCH_HEAD)" || \
		{ echo 'NeuPudimnetes has unpublished commits. Resolve or push them before releasing.' >&2; exit 1; }; \
	git add --update; \
	git diff --cached --check; \
	if ! git diff --cached --quiet; then git commit -s -m "$${COMMIT_MESSAGE:-Release Pudim Map}"; fi; \
	git push origin main
	$(MAKE) push
	@set -eu; \
	digest=$$(docker buildx imagetools inspect "$(IMAGE):$(TAG)" --format '{{.Manifest.Digest}}'); \
	image="$(IMAGE)@$$digest"; \
	python3 scripts/pin-release-image.py "$(GITOPS)/$(MANIFEST)" "$(IMAGE)" "$$digest"; \
	if ! git -C "$(GITOPS)" diff --quiet -- "$(MANIFEST)"; then \
		git -C "$(GITOPS)" commit -s -m "Deploy Pudim Map $(TAG)" -- "$(MANIFEST)"; \
		git -C "$(GITOPS)" push origin main; \
	fi; \
	$(KUBECTL) --context "$(KUBE_CONTEXT)" --namespace argocd annotate application pudim-map argocd.argoproj.io/refresh=hard --overwrite; \
	$(KUBE) wait --for=jsonpath='{.spec.template.spec.containers[?(@.name=="pudim-map")].image}'="$$image" deployment/pudim-map --timeout="$(KUBE_TIMEOUT)"; \
	$(KUBE) rollout status deployment/pudim-map --timeout="$(KUBE_TIMEOUT)"
