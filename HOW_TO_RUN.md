# How to Run PakCut Locally (Docker)

## 1. First-Time Local Port Setup (Windows)
If port 8080 is busy on Windows, create a local compose copy on port 8081:
```powershell
(Get-Content docker-compose.yml) -replace '""8080:8080""', '""8081:8080""' | Set-Content docker-compose.local.yml
```

## 2. Start the Application
Open Docker Desktop, then run:
```powershell
docker compose -f docker-compose.local.yml up -d
```
Open in browser: **http://localhost:8081**

## 3. Check Status & Logs
```powershell
docker compose -f docker-compose.local.yml ps
docker compose -f docker-compose.local.yml logs -f backend
```

## 4. Rebuild After Code Changes
```powershell
docker compose -f docker-compose.local.yml up -d --build
```

## 5. Stop the Application
```powershell
docker compose -f docker-compose.local.yml down
```

## 6. Full Reset (Deletes Database & Uploaded Videos)
```powershell
docker compose -f docker-compose.local.yml down -v
```
