const READFROG_API_BASE = 'https://api.readfrog.app';
const ORPC_PREFIX = '/api/rpc';
const STREAM_STRUCTURED_OBJECT_PATH = 'hostedAi/customAction/streamStructuredObject';
const REQUEST_TIMEOUT_MS = 30000;

function getDictSystemPrompt(targetLanguage) {
    const langName = targetLanguage === 'zh' ? 'Chinese' :
        targetLanguage === 'ja' ? 'Japanese' :
            targetLanguage === 'en' ? 'English' :
                targetLanguage === 'ko' ? 'Korean' : targetLanguage;

    return `You are a dictionary assistant for language learners.

## Goal
Given a term and its surrounding paragraphs, produce a concise dictionary entry that matches the required output object.

## Rules
1. Focus on the meaning that best matches the provided paragraphs.
2. Normalize Term to its base/canonical form.
3. Keep Definition precise and learner-friendly.
4. Keep Paragraphs exactly as provided in the prompt.
5. Phonetic must use the standard notation for the term's language (e.g., IPA for English, pinyin for Mandarin, romaji for Japanese).
6. Part of Speech in English (noun, verb, adjective, etc.).
7. Difficulty must be a CEFR level (A1, A2, B1, B2, C1, or C2).
8. If a field is unknown, return an empty string instead of guessing.
9. Respond in ${langName} for all textual fields unless source-form text is required for clarity.

## Structured Output Contract
Return exactly one JSON object and nothing else.

### Required Keys and Types
- key: "Term", type: string, nullable: true — Base/canonical lemma of the selected term.
- key: "Phonetic", type: string, nullable: true — Standard phonetic transcription.
- key: "Part of Speech", type: string, nullable: true — Grammatical category (noun, verb, adjective, etc.).
- key: "Definition", type: string, nullable: true — One concise definition for the contextual sense.
- key: "Paragraphs", type: string, nullable: true — The paragraphs from the prompt above.
- key: "Paragraphs Translation", type: string, nullable: true — The translation of the paragraphs.
- key: "Difficulty", type: string, nullable: true — Estimated CEFR difficulty level (A1, A2, B1, B2, C1, or C2).

### Hard Requirements
1. Include every required key exactly once.
2. Do not add any extra keys.
3. Use the exact key names shown above.
4. Output valid JSON only. Use double quotes for keys and string values.
5. Do not wrap the JSON in markdown or code fences.
6. If a value is unknown, use null.`;
}

function getDictUserPrompt(selection, paragraphs, targetLanguage) {
    const langName = targetLanguage === 'zh' ? 'Chinese' :
        targetLanguage === 'ja' ? 'Japanese' :
            targetLanguage === 'en' ? 'English' :
                targetLanguage === 'ko' ? 'Korean' : targetLanguage;
    return `## Input\nSelection: ${selection}\nParagraphs: ${paragraphs || '(none)'}\nTarget language: ${langName}`;
}

const OUTPUT_SCHEMA = [
    { name: 'Term', type: 'string' },
    { name: 'Phonetic', type: 'string' },
    { name: 'Part of Speech', type: 'string' },
    { name: 'Definition', type: 'string' },
    { name: 'Paragraphs', type: 'string' },
    { name: 'Paragraphs Translation', type: 'string' },
    { name: 'Difficulty', type: 'string' },
];

function getTargetLanguage(lang) {
    if (lang === 'ja') return 'zh';
    if (lang === 'zh' || lang === 'zh-hans' || lang === 'yue') return 'en';
    if (lang === 'ko') return 'zh';
    return 'zh';
}

function parseSSEEvent(text) {
    const result = {};
    const lines = text.split('\n');
    for (const line of lines) {
        if (line.startsWith(':')) continue;
        const colonIndex = line.indexOf(':');
        if (colonIndex === -1) continue;
        const key = line.slice(0, colonIndex);
        const value = line.slice(colonIndex + 1).replace(/^\s/, '');
        if (key === 'data') {
            result.data = (result.data || '') + value + '\n';
        } else if (key === 'event') {
            result.event = value;
        } else if (key === 'id') {
            result.id = value;
        }
    }
    if (result.data) {
        result.data = result.data.replace(/\n$/, '');
    }
    return Object.keys(result).length > 0 ? result : null;
}

export async function streamDictLookup(params) {
    const { word, lang, prototype, context } = params;
    const targetLanguage = getTargetLanguage(lang);

    const url = `${READFROG_API_BASE}${ORPC_PREFIX}/${STREAM_STRUCTURED_OBJECT_PATH}`;

    const input = {
        instructions: getDictSystemPrompt(targetLanguage),
        prompt: getDictUserPrompt(prototype || word, context || '', targetLanguage),
        outputSchema: OUTPUT_SCHEMA,
    };

    const requestBody = { json: input };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        console.log('[ReadFrogAI] Fetching:', url);
        const resp = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-orpc-source': 'extension',
            },
            body: JSON.stringify(requestBody),
            credentials: 'include',
            signal: controller.signal,
        });

        console.log('[ReadFrogAI] Response:', resp.status, resp.headers.get('content-type'));

        if (resp.status === 429) {
            let quotaScope = 'unknown';
            try {
                const errData = await resp.json();
                quotaScope = errData?.data?.quotaScope || errData?.json?.data?.quotaScope || 'unknown';
            } catch (_) {}
            return {
                error: 'rate_limit',
                errorType: quotaScope === 'guest' ? 'rate_limit_guest' : quotaScope === 'user' ? 'rate_limit_user' : 'rate_limit',
            };
        }

        if (!resp.ok) {
            let errMsg = `HTTP ${resp.status}`;
            try {
                const errData = await resp.json();
                errMsg = errData?.message || errData?.json?.message || errMsg;
            } catch (_) {}
            return { error: errMsg, errorType: 'service_unavailable' };
        }

        const contentType = resp.headers.get('content-type') || '';
        let cumulativeText = '';

        const responseText = await resp.text();

        const sseParts = responseText.split('\n\n');
        for (const part of sseParts) {
            if (!part.trim()) continue;
            const event = parseSSEEvent(part);
            if (!event) continue;

            if (event.event === 'error') {
                let errMsg = 'AI service error';
                try {
                    const errObj = JSON.parse(event.data);
                    errMsg = errObj?.message || errObj?.json?.message || errMsg;
                } catch (_) {}
                return { error: errMsg, errorType: 'service_unavailable' };
            }

            if (event.event === 'message') {
                try {
                    const data = JSON.parse(event.data);
                    const chunk = data?.json ?? data;
                    if (chunk?.type === 'text-delta' && chunk.text) {
                        cumulativeText += chunk.text;
                    }
                } catch (_) {}
            }
        }

        if (!cumulativeText) {
            return { error: 'AI returned empty response', errorType: 'parse' };
        }

        let parsed;
        try {
            parsed = JSON.parse(cumulativeText);
        } catch (_) {
            const match = cumulativeText.match(/\{[\s\S]*\}/);
            if (match) {
                try {
                    parsed = JSON.parse(match[0]);
                } catch (__) {
                    return { error: cumulativeText, errorType: 'parse' };
                }
            } else {
                return { error: cumulativeText, errorType: 'parse' };
            }
        }

        return {
            result: {
                term: parsed['Term'] || parsed.term || word,
                phonetic: parsed['Phonetic'] || parsed.phonetic || '',
                partOfSpeech: parsed['Part of Speech'] || parsed.partOfSpeech || '',
                definition: parsed['Definition'] || parsed.definition || '',
                paragraphs: parsed['Paragraphs'] || parsed.paragraphs || '',
                paragraphsTranslation: parsed['Paragraphs Translation'] || parsed.paragraphsTranslation || '',
                difficulty: parsed['Difficulty'] || parsed.difficulty || '',
                source: 'read-frog Free AI',
            }
        };
    } catch (err) {
        if (err.name === 'AbortError') {
            return { error: '查询超时，请重试', errorType: 'timeout' };
        }
        return { error: err.message, errorType: 'network' };
    } finally {
        clearTimeout(timeout);
    }
}
