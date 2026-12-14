lint:
	ruff check src/backend
	npm --prefix src/frontend run lint

test:
	PYTHONPATH=src/backend pytest src/backend
	npm --prefix src/frontend test
