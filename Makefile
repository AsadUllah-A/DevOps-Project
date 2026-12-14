lint:
	ruff check src/backend --config src/backend/pyproject.toml
	npm --prefix src/frontend run lint

test:
	pytest -c src/backend/pyproject.toml src/backend
	npm --prefix src/frontend test
