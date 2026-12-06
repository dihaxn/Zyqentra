@echo off
cd /d "%~dp0"
docker compose -f deploy\docker-compose.yml logs --no-color --tail 400 gateway > docker-gateway.log 2>&1
docker compose -f deploy\docker-compose.yml logs --no-color --tail 100 console > docker-console.log 2>&1
docker compose -f deploy\docker-compose.yml ps > docker-ps.log 2>&1
echo DONE >> docker-ps.log
