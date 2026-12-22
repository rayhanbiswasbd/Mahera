@echo off
setlocal
cd /d "%~dp0"
echo Mahera  http://127.0.0.1:8765/
echo Admin   http://127.0.0.1:8765/admin
echo Press Ctrl+C to stop the local server.
php -d upload_max_filesize=5M -d post_max_size=8M -d display_errors=0 -S 127.0.0.1:8765 -t public public/index.php
if errorlevel 1 pause
