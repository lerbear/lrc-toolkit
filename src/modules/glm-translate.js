// ============================================================
// glm-translate.js - GLM-4 翻译/AI 解释模块
// ============================================================
// 智谱 GLM-4 API 封装，支持翻译和单词 AI 解释
// API 文档：https://open.bigmodel.cn/dev/api
// ============================================================

const GLM_API_ENDPOINT = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
const GLM_DEFAULT_MODEL = 'glm-4-flash';
const GLM_REQUEST_TIMEOUT_MS = 30000;

const LANG_LABELS = {
    ja: '日语',
    en: '英语',
    'zh-hans': '简体中文',
    'zh-Hant': '繁体中文',
    yue: '粤语',
    ko: '韩语',
    'zh-CN': '简体中文',
    'zh-TW': '繁体中文',
    'en-US': '英语',
    'ja-JP': '日语',
};

function getLangLabel(lang) {
    return LANG_LABELS[lang] || lang || '原文';
}

async function callGLM(apiKey, model, systemPrompt, userContent, signal) {
    if (!apiKey) {
        throw new Error('GLM API Key 未配置');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GLM_REQUEST_TIMEOUT_MS);
    const onExternalAbort = () => controller.abort();
    if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

    try {
        const response = await fetch(GLM_API_ENDPOINT, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: model || GLM_DEFAULT_MODEL,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userContent },
                ],
                temperature: 0.3,
                stream: false,
            }),
            signal: controller.signal,
        });

        if (!response.ok) {
            const errorText = await response.text().catch(() => '');
            let errMsg = `GLM API HTTP ${response.status}`;
            try {
                const errJson = JSON.parse(errorText);
                if (errJson?.error?.message) errMsg = errJson.error.message;
            } catch {
                if (errorText) errMsg += `: ${errorText.slice(0, 200)}`;
            }
            throw new Error(errMsg);
        }

        const data = await response.json();
        const content = data?.choices?.[0]?.message?.content;
        if (!content) {
            throw new Error('GLM API 返回内容为空');
        }
        return content;
    } finally {
        clearTimeout(timeout);
        if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
}

/**
 * 用 GLM 翻译文本数组
 * @param {string[]} texts - 要翻译的文本数组
 * @param {string} sourceLang - 源语言代码（'ja'/'en'/'zh-hans'/'auto' 等）
 * @param {string} targetLang - 目标语言代码
 * @param {string} apiKey - GLM API Key
 * @param {string} model - 模型名（默认 glm-4-flash）
 * @returns {Promise<string[]>} 译文数组（与 texts 一一对应）
 */
export async function translateWithGLM(texts, sourceLang, targetLang, apiKey, model, signal) {
    if (!texts || texts.length === 0) return [];

    const sl = getLangLabel(sourceLang === 'auto' ? '原文' : sourceLang);
    const tl = getLangLabel(targetLang);

    const systemPrompt = `你是专业的翻译引擎。将用户给出的${sl}文本翻译为${tl}。
规则：
1. 用户会给出多行文本，每行一条，请按相同顺序输出译文
2. 只输出译文，不要任何解释、注释或附加内容
3. 保持每行对应一条原文的译文，不要合并或拆分
4. 如果某行原文无法翻译（如纯标点或空白），输出空白行`;

    const userContent = texts.map((t, i) => `${i + 1}. ${t}`).join('\n');
    const reply = await callGLM(apiKey, model, systemPrompt, userContent, signal);

    // GLM 可能用 "1. 译文" 格式或纯行格式返回，需要解析
    const lines = reply.split('\n').map(l => l.trim()).filter(l => l.length > 0);

    // 尝试解析 "N. 译文" 格式
    const numberedPattern = /^\d+\.\s*(.+)$/;
    const translated = [];
    let usedNumbered = false;

    for (const line of lines) {
        const match = line.match(numberedPattern);
        if (match) {
            translated.push(match[1].trim());
            usedNumbered = true;
        } else if (!usedNumbered) {
            // 没有数字前缀，按行直接对应
            translated.push(line);
        }
    }

    // 如果解析出的数量与原文不匹配，回退到按行分割
    if (translated.length !== texts.length) {
        const fallback = reply.split('\n').map(l => l.replace(numberedPattern, '$1').trim());
        while (fallback.length < texts.length) fallback.push('');
        return fallback.slice(0, texts.length);
    }

    return translated;
}

/**
 * 用 GLM 解释单词（AI 兜底查字典）
 * @param {string} word - 要解释的词
 * @param {string} lang - 语言代码
 * @param {string} apiKey - GLM API Key
 * @param {string} model - 模型名
 * @returns {Promise<{meaning: string, pos: string, reading: string, example: string}>}
 */
export async function explainWordWithGLM(word, lang, apiKey, model) {
    const langLabel = getLangLabel(lang);

    const systemPrompt = `你是专业的${langLabel}词典。解释用户给出的${langLabel}单词或短语。
要求：
1. 用简体中文回答
2. 必须返回严格的 JSON 格式（不要 markdown 代码块）
3. JSON 字段：meaning（释义，可含多条）、pos（词性）、reading（读音/假名/拼音/罗马音）、example（一个例句含原文和中文翻译）

输出示例：
{"meaning":"1. xxx 2. xxx","pos":"动词","reading":"xxx","example":"原文 — 中文翻译"}`;

    const userContent = `请解释${langLabel}词语：${word}`;
    const reply = await callGLM(apiKey, model, systemPrompt, userContent);

    // 尝试解析 JSON
    let jsonStr = reply.trim();
    // 去掉可能的 markdown 代码块标记
    const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]+?)```/);
    if (codeBlockMatch) {
        jsonStr = codeBlockMatch[1].trim();
    }
    // 尝试提取 JSON 对象
    const jsonObjMatch = jsonStr.match(/\{[\s\S]+\}/);
    if (jsonObjMatch) {
        jsonStr = jsonObjMatch[0];
    }

    try {
        const parsed = JSON.parse(jsonStr);
        return {
            meaning: parsed.meaning || parsed.definition || '',
            pos: parsed.pos || '',
            reading: parsed.reading || parsed.pronunciation || '',
            example: parsed.example || '',
        };
    } catch {
        // JSON 解析失败，返回纯文本
        return {
            meaning: reply,
            pos: '',
            reading: '',
            example: '',
        };
    }
}
