# overlay bilibili 字幕修复 — Playwright E2E 测试

## 前置条件

1. **Edge 浏览器**：本机需安装 Microsoft Edge
2. **bilibili 登录 cookies**：需有效的 SESSDATA 和 bili_jct
3. **扩展已构建**：`npm run build` 生成 dist/

## 快速开始

### 1. 配置 cookies

```bash
cp tests/overlay-bili-sub-fix/test-config.example.json tests/overlay-bili-sub-fix/test-config.json
```

编辑 `test-config.json`，填入：
- `targetVideoUrl`：有 12 条空 URL 字幕轨道的 bilibili 视频地址
- `bilibiliCookies`：从浏览器 DevTools → Application → Cookies 获取 SESSDATA 和 bili_jct

### 2. 启动 Edge 远程调试

```bash
tests/overlay-bili-sub-fix/start-edge-debug.bat
```

此脚本会：
- 启动 Edge 监听 `--remote-debugging-port=9222`
- 使用独立 `tmp-edge-debug-profile/`（不污染生产 profile）
- 加载扩展 `--load-extension=<lrc-toolkit-extension>`
- 验证 9222 端口就绪

### 3. 运行测试

```bash
node tests/overlay-bili-sub-fix/overlay-bili-sub-fix.spec.mjs
```

## 测试用例

| TC | 场景 | 验收条款 |
|----|------|---------|
| 01 | 空轨道场景复现（12 条 URL 全空 → overlay 字幕 ≥ 1） | spec §5.1.1.1a |
| 02 | overlay/sidepanel 字幕行数对照 | spec §5.1.1.3a |
| 03 | BG SW 降级路径覆盖（MAIN world CORS 失败 → BILIBILI_FETCH） | spec §5.1.1.2a |
| 04 | bilibili-json 格式转换验证 | spec §5.2.1.2a |
| 05 | 域名白名单拦截（evil.com → DOMAIN_NOT_ALLOWED） | spec §4.3.1 |
| 06 | 轨道全链失败错误码（OVERLAY_TRACK_FETCH_ALL_FAILED） | spec §5.1.3.1 |
| 07 | cookies 失效提前退出 | spec §5.3.3.1 |

## 注意事项

- **headless 不支持**：扩展加载需要 `headless: false`，此测试通过 CDP 连接已启动的 Edge 实例
- **MV3 service worker**：后台用 `context.serviceWorkers()` 访问，非 `backgroundPages()`
- **cookies 注入后须 nav 刷新**：`addCookies` 后 `page.reload()` 让 `__INITIAL_STATE__` 带新 cookies 重新生成
- **更新 content script**：改完注入代码后须 reload 扩展 + 关标签页重开
- **test-config.json 已 gitignore**：不会提交真实 cookies

## 清理

测试完成后：
1. 关闭 Edge 远程调试实例
2. 删除 `tmp-edge-debug-profile/` 目录