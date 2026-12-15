.PHONY: test test-unit test-integration test-e2e coverage mutation load profile

test:
	npm test

test-unit:
	npm run test:unit

test-integration:
	npm run test:integration

test-e2e:
	npm run test:e2e

coverage:
	npm run test:coverage

mutation:
	npm run test:mutation

load:
	npm run load

profile:
	npm run profile
