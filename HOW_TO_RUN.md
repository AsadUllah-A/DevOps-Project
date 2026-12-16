# How to Run PakCut Locally (Docker)


## 1. Start the Application

docker compose build -d

Open in browser: http://localhost:8081

## 2. Stop the Application

docker compose down

## 3. Build Frontend & Backend

docker compose build --progress=plain backend

docker compose build --progress=plain frontend
