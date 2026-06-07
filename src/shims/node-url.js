export function pathToFileURL(p) { return new URL('file:///' + p); }
export function fileURLToPath(u) { return u.replace('file:///', ''); }
