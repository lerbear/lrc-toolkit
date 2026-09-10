@echo off
REM ============================================================
REM start-edge-debug.bat — 启动 Edge 远程调试实例（overlay 字幕测试用）
REM ============================================================
REM 用法：双击或命令行执行此脚本，然后运行 node tests/overlay-bili-sub-fix/overlay-bili-sub-fix.spec.cjs
REM 前置：关闭所有已运行的 Edge 窗口（避免共享 profile）
REM ============================================================

setlocal

REM Edge 可执行路径（按常见位置查找）
set "EDGE_EXE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE_EXE%" set "EDGE_EXE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE_EXE%" (
    echo [ERROR] 未找到 Edge 可执行文件，请修改 EDGE_EXE 变量
    exit /b 1
)

REM 扩展路径（相对于此脚本的 lrc-toolkit-extension 根目录）
set "EXT_DIR=%~dp0..\.."

REM 独立 user-data-dir（与默认 profile 隔离）
set "USER_DATA_DIR=%~dp0tmp-edge-debug-profile"

echo [INFO] Edge 路径: %EDGE_EXE%
echo [INFO] 扩展路径: %EXT_DIR%
echo [INFO] User Data Dir: %USER_DATA_DIR%
echo [INFO] 启动 Edge 远程调试端口 9222...

start "" "%EDGE_EXE%" ^
    --remote-debugging-port=9222 ^
    --user-data-dir="%USER_DATA_DIR%" ^
    --load-extension="%EXT_DIR%" ^
    --no-first-run ^
    --no-default-browser-check

echo [INFO] Edge 已启动，等待 3 秒让调试端口就绪...
timeout /t 3 /nobreak >nul

echo [INFO] 验证调试端口...
powershell -Command "try { $r = Invoke-WebRequest -Uri http://localhost:9222/json/version -UseBasicParsing -TimeoutSec 5; Write-Output '[OK] 调试端口就绪'; Write-Output $r.Content } catch { Write-Output '[ERROR] 调试端口未就绪，请检查 Edge 是否已启动' }"

echo.
echo [INFO] 现在可以运行测试: node tests/overlay-bili-sub-fix/overlay-bili-sub-fix.spec.cjs
echo [INFO] 完成后关闭 Edge 并删除 %USER_DATA_DIR%

endlocal