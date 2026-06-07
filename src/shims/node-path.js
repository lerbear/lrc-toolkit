export function isAbsolute(p) { return p.startsWith('/'); }
export function join(...paths) { return paths.join('/'); }
export function dirname(p) { return p.split('/').slice(0, -1).join('/'); }
export function resolve(...paths) { return paths.join('/'); }
export const sep = '/';
