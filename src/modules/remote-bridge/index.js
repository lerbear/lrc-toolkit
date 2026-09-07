/**
 * @fileoverview Remote Source Bridge 统一导出
 *
 * 契约层（TM-1）统一出口。后续 TM-2~TM-6 的 Runtime/归一化/承载协调/
 * 权限降级模块在各自阶段交付后于此 re-export。
 *
 * 归层：src/modules/remote-bridge/（shared），符合 skill 01.2 规则 3
 * （契约层天然共享 + 多入口消费）。
 */

export { CONTRACT_VERSION, CONTRACT_ACTIONS, CONTRACT_EVENTS, validateContractImplementation } from './contract/media-runtime-contract.js';
export { RuntimeRegistry } from './contract/runtime-registry.js';

// TM-2~TM-6 交付后在此 re-export：
// export { YouTubeRuntime } from './runtimes/youtube-runtime.js';
// export { BilibiliRuntime } from './runtimes/bilibili-runtime.js';
// export { SubtitleNormalizer } from './normalize/subtitle-normalizer.js';
// export { HostingContainer } from './hosting/hosting-container.js';
// export { RemoteBridgeCoordinator } from './hosting/remote-bridge-coordinator.js';
// export { RemoteMediaEngineAdapter } from './hosting/remote-media-engine-adapter.js';
// export { SubtitleAcquisitionStrategy } from './permission/subtitle-acquisition-strategy.js';
// export { PermissionGateway } from './permission/permission-gateway.js';
// export { DegradationHandler } from './permission/degradation-handler.js';