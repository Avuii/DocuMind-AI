@echo off
setlocal
title DocuMind AI
cd /d "%~dp0" || goto failed

where /q docker.exe || (
    echo Zainstaluj Docker Desktop, aby uruchomic DocuMind AI.
    goto failed
)
where /q npm.cmd || (
    echo Zainstaluj Node.js 22 z npm, aby uruchomic DocuMind AI.
    goto failed
)

docker info >nul 2>&1
if errorlevel 1 (
    if not exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" (
        echo Otworz Docker Desktop i ponownie uruchom ten plik.
        goto failed
    )
    echo Uruchamianie Docker Desktop...
    powershell.exe -NoProfile -Command "Start-Process -FilePath (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe') -WindowStyle Hidden"
    set /a attempts=60
    call :waitForDocker || goto failed
)

echo Uruchamianie bazy danych, API i OCR. Pierwszy start moze potrwac kilka minut.
docker compose up -d --build --wait --wait-timeout 300 || goto failed
curl.exe --fail --silent --max-time 5 --retry 45 --retry-all-errors --retry-delay 2 --retry-max-time 90 http://127.0.0.1:5000/health/ready >nul
if errorlevel 1 (
    echo API lub OCR nie osiagnelo gotowosci.
    goto failed
)

cd frontend || goto failed
if not exist "node_modules\.bin\vite.cmd" (
    echo Instalowanie zaleznosci aplikacji...
    call npm.cmd ci || goto failed
)

set "BROWSER=chrome.exe"
set "BROWSER_ARGS="
echo DocuMind AI otworzy sie w Google Chrome. Zostaw to okno otwarte na czas pracy.
call npm.cmd run dev -- --host localhost --strictPort --open
if errorlevel 1 goto failed
exit /b 0

:waitForDocker
docker info >nul 2>&1 && exit /b 0
set /a attempts-=1
if %attempts% leq 0 (
    echo Docker Desktop nie jest jeszcze gotowy. Sprawdz jego stan i sprobuj ponownie.
    exit /b 1
)
ping -n 3 127.0.0.1 >nul
goto waitForDocker

:failed
echo.
echo Nie udalo sie uruchomic DocuMind AI. Szczegoly znajduja sie powyzej.
pause
exit /b 1
