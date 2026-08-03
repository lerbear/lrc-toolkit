const PRESET_GLM = {
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4-flash',
};

function getDictSystemPrompt(targetLanguage) {
    const langName = targetLanguage === 'zh' ? 'Chinese' :
        targetLanguage === 'ja' ? 'Japanese' :
            targetLanguage === 'en' ? 'English' : targetLanguage;
    return `You are a dictionary assistant for language learners. Given a term and its context, return a JSON object with these exact keys:
- "Term": base/canonical form of the word
- "Phonetic": phonetic transcription (IPA/pinyin/romaji)
- "Part of Speech": grammatical category in English
- "Definition": concise definition in ${langName}
- "Difficulty": CEFR level (A1/A2/B1/B2/C1/C2)

Return valid JSON only, no markdown fences. If unknown, use empty string.`;
}

function getTargetLanguage(lang) {
    if (lang === 'ja') return 'zh';
    if (lang === 'zh' || lang === 'zh-hans' || lang === 'yue') return 'en';
    if (lang === 'ko') return 'zh';
    return 'zh';
}

export async function callThirdPartyDictAPI(params, config) {
    const { word, lang, prototype, context } = params;
    const { endpoint, apiKey, model } = config;

    if (!endpoint || !apiKey || !model) {
        return { error: '请先在选项页配置 AI 字典查词的端点、API Key 和模型', errorType: 'config_missing' };
    }

    const targetLanguage = getTargetLanguage(lang);
    const systemPrompt = getDictSystemPrompt(targetLanguage);
    const userPrompt = `Selection: ${prototype || word}\nContext: ${context || '(none)'}\nTarget language: ${targetLanguage === 'zh' ? 'Chinese' : 'English'}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
        const resp = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt },
                ],
                temperature: 0.3,
                stream: false,
            }),
            signal: controller.signal,
        });

        if (!resp.ok) {
            const text = await resp.text().catch(() => '');
            return { error: `HTTP ${resp.status}: ${text.slice(0, 200)}`, errorType: 'service_unavailable' };
        }

        const data = await resp.json();
        const content = data?.choices?.[0]?.message?.content || '';

        if (!content) {
            return { error: 'AI 返回为空', errorType: 'parse' };
        }

        let parsed;
        try {
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
        } catch (_) {
            return { error: content, errorType: 'parse' };
        }

        if (!parsed) {
            return { error: content, errorType: 'parse' };
        }

        return {
            result: {
                term: parsed['Term'] || parsed.term || word,
                phonetic: parsed['Phonetic'] || parsed.phonetic || '',
                partOfSpeech: parsed['Part of Speech'] || parsed.partOfSpeech || '',
                definition: parsed['Definition'] || parsed.definition || '',
                paragraphs: '',
                paragraphsTranslation: '',
                difficulty: parsed['Difficulty'] || parsed.difficulty || '',
                source: model,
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

export { PRESET_GLM };
