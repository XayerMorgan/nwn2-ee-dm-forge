@echo off
title NWN2 EE DM Forge
cd /d "%~dp0"
echo Starting NWN2 EE DM Forge (100%% Local)...
start "" "http://127.0.0.1:8765"
python server.py
pause
