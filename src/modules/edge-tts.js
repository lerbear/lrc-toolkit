// ============================================================
// edge-tts.js - Edge TTS 合成模块（原生 JS 版本）
// ============================================================
// 合并自 read-frog 的 constants/signature/endpoint/ssml/synthesize/errors
// 走 background service worker 调用，避免 CORS 限制
// ============================================================

// ---- 常量 ----
const EDGE_TTS_DEFAULT_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_TTS_DEFAULT_SIGNATURE_SECRET_BASE64 =
    'oik6PdDdMnOXemTbwvMn9de/h9lFnfBaCWbGMMZqqoSaQaqUOqjVGm5NqsmjcBI1x+sS9ugjB55HEJWRiFXYFw==';
const EDGE_TTS_SIGNATURE_APP_ID = 'MSTranslatorAndroidApp';
const EDGE_TTS_ENDPOINT_URL =
    'https://dev.microsofttranslator.com/apps/endpoint?api-version=1.0';
const EDGE_TTS_OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
const EDGE_TTS_TOKEN_REFRESH_BEFORE_EXPIRY_MS = 3 * 60 * 1000;
const EDGE_TTS_DEFAULT_TOKEN_TTL_MS = 10 * 60 * 1000;
const EDGE_TTS_RETRY_BASE_DELAY_MS = 500;
const EDGE_TTS_MAX_RETRIES = 2;
const EDGE_TTS_CLIENT_VERSION = '4.0.530a 5fe1dc6c';
const EDGE_TTS_USER_ID = '0f04d16a175c411e';
const EDGE_TTS_HOME_REGION = 'zh-Hans-CN';
const EDGE_TTS_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36 Edg/127.0.0.0';

// ---- EdgeTTSError ----
export class EdgeTTSError extends Error {
    constructor(code, message, options = {}) {
        super(message);
        this.name = 'EdgeTTSError';
        this.code = code;
        this.retryable = options.retryable ?? false;
        this.status = options.status;
        if (options.cause) this.cause = options.cause;
    }
}

// ---- 签名 ----
const GMT_SUFFIX_PATTERN = /GMT/;
const HYPHEN_PATTERN = /-/g;

function base64ToBytes(base64) {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
}

function bytesToBase64(bytes) {
    let binaryString = '';
    for (let i = 0; i < bytes.length; i++) {
        binaryString += String.fromCharCode(bytes[i]);
    }
    return btoa(binaryString);
}

async function hmacSha256(key, data) {
    const keyBuffer = new ArrayBuffer(key.byteLength);
    new Uint8Array(keyBuffer).set(key);
    const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyBuffer,
        { name: 'HMAC', hash: { name: 'SHA-256' } },
        false,
        ['sign']
    );
    const signatureBuffer = await crypto.subtle.sign(
        'HMAC',
        cryptoKey,
        new TextEncoder().encode(data)
    );
    return new Uint8Array(signatureBuffer);
}

function buildSignatureDate(date = new Date()) {
    return `${date.toUTCString().replace(GMT_SUFFIX_PATTERN, '').trim().toLowerCase()} GMT`;
}

async function generateTranslatorSignature(url = EDGE_TTS_ENDPOINT_URL, now = new Date()) {
    try {
        const encodedUrl = encodeURIComponent(url.split('://')[1] ?? '');
        const requestId = crypto.randomUUID().replace(HYPHEN_PATTERN, '');
        const formattedDate = buildSignatureDate(now);
        const payload =
            `${EDGE_TTS_SIGNATURE_APP_ID}${encodedUrl}${formattedDate}${requestId}`.toLowerCase();
        const key = base64ToBytes(EDGE_TTS_DEFAULT_SIGNATURE_SECRET_BASE64);
        const signature = await hmacSha256(key, payload);
        return `${EDGE_TTS_SIGNATURE_APP_ID}::${bytesToBase64(signature)}::${formattedDate}::${requestId}`;
    } catch (error) {
        throw new EdgeTTSError('SIGNATURE_GENERATION_FAILED', 'Failed to generate translator signature', {
            cause: error,
        });
    }
}

// ---- SSML ----
const AMPERSAND_PATTERN = /&/g;
const LESS_THAN_PATTERN = /</g;
const GREATER_THAN_PATTERN = />/g;
const DOUBLE_QUOTE_PATTERN = /"/g;
const SINGLE_QUOTE_PATTERN = /'/g;

function escapeXml(text) {
    return text
        .replace(AMPERSAND_PATTERN, '&amp;')
        .replace(LESS_THAN_PATTERN, '&lt;')
        .replace(GREATER_THAN_PATTERN, '&gt;')
        .replace(DOUBLE_QUOTE_PATTERN, '&quot;')
        .replace(SINGLE_QUOTE_PATTERN, '&apos;');
}

function sanitizeInputText(text) {
    const chars = Array.from(text);
    for (let index = 0; index < chars.length; index++) {
        const codePoint = chars[index]?.codePointAt(0) ?? 0;
        if (
            (codePoint >= 0 && codePoint <= 8) ||
            (codePoint >= 11 && codePoint <= 12) ||
            (codePoint >= 14 && codePoint <= 31)
        ) {
            chars[index] = ' ';
        }
    }
    return chars.join('');
}

function buildSSMLRequest(params) {
    const cleanText = sanitizeInputText(params.text).trim();
    if (!cleanText) {
        throw new EdgeTTSError('INVALID_TEXT', 'Text to speech input is empty');
    }
    const locale = (params.voice || '').split('-').slice(0, 2).join('-') || 'zh-CN';
    const rate = params.rate ?? '+0%';
    const pitch = params.pitch ?? '+0Hz';
    const volume = params.volume ?? '+0%';
    return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${escapeXml(locale)}"><voice name="${escapeXml(params.voice)}"><prosody rate="${escapeXml(rate)}" pitch="${escapeXml(pitch)}" volume="${escapeXml(volume)}">${escapeXml(cleanText)}</prosody></voice></speak>`;
}

// ---- token ----
let tokenInfo = null;

function decodeJwtExpiryMs(token) {
    const parts = token.split('.');
    const payloadBase64 = parts[1] || '';
    if (!payloadBase64) return null;
    try {
        const normalized = payloadBase64.replace(/-/g, '+').replace(/_/g, '/');
        const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
        const payload = JSON.parse(atob(padded));
        if (typeof payload.exp !== 'number') return null;
        return payload.exp * 1000;
    } catch {
        return null;
    }
}

function hasValidCachedToken(now = Date.now()) {
    if (!tokenInfo) return false;
    return now < tokenInfo.expiredAt - EDGE_TTS_TOKEN_REFRESH_BEFORE_EXPIRY_MS;
}

function hasUnexpiredCachedToken(now = Date.now()) {
    if (!tokenInfo) return false;
    return now < tokenInfo.expiredAt;
}

export async function getEdgeTTSEndpointToken() {
    if (hasValidCachedToken()) return tokenInfo;

    try {
        const signature = await generateTranslatorSignature(EDGE_TTS_ENDPOINT_URL);
        const traceId = crypto.randomUUID().replace(HYPHEN_PATTERN, '');

        const response = await fetch(EDGE_TTS_ENDPOINT_URL, {
            method: 'POST',
            headers: {
                'Accept-Language': 'zh-Hans',
                'X-ClientVersion': EDGE_TTS_CLIENT_VERSION,
                'X-UserId': EDGE_TTS_USER_ID,
                'X-HomeGeographicRegion': EDGE_TTS_HOME_REGION,
                'X-ClientTraceId': traceId,
                'X-MT-Signature': signature,
                'User-Agent': EDGE_TTS_USER_AGENT,
                'Content-Type': 'application/json; charset=utf-8',
            },
            body: '',
        });

        if (!response.ok) {
            throw new EdgeTTSError('TOKEN_FETCH_FAILED', `Failed to fetch endpoint token: ${response.status}`, {
                status: response.status,
                retryable: response.status >= 500,
            });
        }

        const data = await response.json();
        if (!data || !data.t || !data.r || typeof data.t !== 'string' || typeof data.r !== 'string') {
            throw new EdgeTTSError('TOKEN_FETCH_FAILED', 'Endpoint response is missing token or region');
        }

        const expiry = decodeJwtExpiryMs(data.t) ?? Date.now() + EDGE_TTS_DEFAULT_TOKEN_TTL_MS;
        tokenInfo = {
            endpoint: data,
            token: data.t,
            expiredAt: expiry,
        };
        return tokenInfo;
    } catch (error) {
        if (hasUnexpiredCachedToken() && tokenInfo) return tokenInfo;
        if (error instanceof EdgeTTSError) throw error;
        throw new EdgeTTSError('TOKEN_FETCH_FAILED', 'Failed to fetch Edge TTS endpoint token', {
            cause: error,
            retryable: true,
        });
    }
}

export function clearEdgeTTSTokenCache() {
    tokenInfo = null;
}

// ---- 合成 ----
function toRetryDelay(attempt) {
    const base = EDGE_TTS_RETRY_BASE_DELAY_MS * (attempt + 1);
    const jitter = Math.floor(Math.random() * 200);
    return base + jitter;
}

function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(error) {
    if (error instanceof EdgeTTSError) return error.retryable;
    return error instanceof TypeError;
}

async function synthesizeChunk(request) {
    const endpointInfo = await getEdgeTTSEndpointToken();
    const url = `https://${endpointInfo.endpoint.r}.tts.speech.microsoft.com/cognitiveservices/v1`;

    const response = await fetch(url, {
        method: 'POST',
        headers: {
            Authorization: endpointInfo.endpoint.t,
            'Content-Type': 'application/ssml+xml',
            'User-Agent': EDGE_TTS_USER_AGENT,
            'X-Microsoft-OutputFormat': request.outputFormat || EDGE_TTS_OUTPUT_FORMAT,
        },
        body: buildSSMLRequest(request),
    });

    if (!response.ok) {
        const errorText = await response.text().catch(() => '');

        if (response.status === 401 || response.status === 403) {
            clearEdgeTTSTokenCache();
            throw new EdgeTTSError('TOKEN_INVALID', `Edge TTS token invalid: ${response.status} ${errorText}`, {
                status: response.status,
                retryable: true,
            });
        }

        if (response.status === 429) {
            throw new EdgeTTSError('SYNTH_RATE_LIMITED', `Edge TTS rate limited: ${errorText}`, {
                status: response.status,
                retryable: true,
            });
        }

        if (response.status >= 500) {
            throw new EdgeTTSError('SYNTH_SERVER_ERROR', `Edge TTS server error: ${response.status} ${errorText}`, {
                status: response.status,
                retryable: true,
            });
        }

        throw new EdgeTTSError('SYNTH_REQUEST_FAILED', `Edge TTS request failed: ${response.status} ${errorText}`, {
            status: response.status,
        });
    }

    return {
        audio: await response.arrayBuffer(),
        contentType: response.headers.get('content-type') || 'audio/mpeg',
    };
}

export async function synthesizeEdgeTTSChunkWithRetry(request) {
    let lastError;
    for (let attempt = 0; attempt <= EDGE_TTS_MAX_RETRIES; attempt++) {
        try {
            return await synthesizeChunk(request);
        } catch (error) {
            lastError = error;
            if (attempt >= EDGE_TTS_MAX_RETRIES || !isRetryableError(error)) break;
            await wait(toRetryDelay(attempt));
        }
    }

    if (lastError instanceof EdgeTTSError) {
        throw new EdgeTTSError(lastError.code, lastError.message, {
            cause: lastError,
            retryable: lastError.retryable,
            status: lastError.status,
        });
    }
    if (lastError instanceof TypeError) {
        throw new EdgeTTSError('NETWORK_ERROR', `Network error while requesting Edge TTS: ${lastError.message}`, {
            cause: lastError,
            retryable: true,
        });
    }
    throw new EdgeTTSError('UNKNOWN_ERROR', 'Unknown Edge TTS synthesis error', { cause: lastError });
}

/**
 * 高层 API：合成文本为音频 ArrayBuffer
 * @param {string} text - 要朗读的文本
 * @param {string} voice - voice name，如 'ja-JP-NanamiNeural'
 * @param {Object} options - 可选：{ rate, pitch, volume, outputFormat }
 * @returns {Promise<{ audio: ArrayBuffer, contentType: string }>}
 */
export async function synthesizeEdgeTTS(text, voice, options = {}) {
    return synthesizeEdgeTTSChunkWithRetry({
        text,
        voice,
        rate: options.rate,
        pitch: options.pitch,
        volume: options.volume,
        outputFormat: options.outputFormat,
    });
}

// 语言代码到 Edge voice name 的映射
export const EDGE_TTS_VOICE_MAP = {
    ja: 'ja-JP-NanamiNeural',
    en: 'en-US-AriaNeural',
    'zh-hans': 'zh-CN-XiaoxiaoNeural',
    'zh-Hant': 'zh-HK-HiuMaanNeural',
    yue: 'zh-HK-HiuMaanNeural',
    ko: 'ko-KR-SunHiNeural',
};

export function getVoiceForLang(lang) {
    return EDGE_TTS_VOICE_MAP[lang] || EDGE_TTS_VOICE_MAP['zh-hans'];
}
