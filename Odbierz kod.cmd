@echo off
setlocal
title DocuMind AI - kod resetowania
echo Najpierw popros o kod w formularzu resetowania hasla w DocuMind AI.
echo.
powershell.exe -NoProfile -Command "$email = (Read-Host 'Adres e-mail konta').Trim().Normalize().ToUpperInvariant(); $hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($email))).Replace('-', ''); $code = docker.exe exec documind-backend find /run/documind-codes -name $hash -mmin -15 -exec cat '{}' ';'; if ($LASTEXITCODE -ne 0) { Write-Host 'Sprawdz, czy Docker i DocuMind AI sa uruchomione.'; exit 1 }; if ($code -cmatch '^[0-9A-F]{16}$') { Write-Host ('Kod resetowania: ' + $code) -ForegroundColor Green; Write-Host 'Wpisz kod i nowe haslo w aplikacji. Nie udostepniaj kodu.' } else { Write-Host 'Brak aktywnego kodu. Sprawdz adres e-mail i popros o kod w aplikacji.'; exit 1 }"
echo.
pause
