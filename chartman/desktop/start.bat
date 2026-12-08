@echo off
rem CHARTMAN op Windows: dubbelklik op dit bestand.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 server.py & goto :eof)
where python >nul 2>nul && (python server.py & goto :eof)
echo Python ontbreekt. Installeer het gratis via https://www.python.org/downloads/ (vink "Add python.exe to PATH" aan) en start daarna opnieuw.
start https://www.python.org/downloads/
pause
