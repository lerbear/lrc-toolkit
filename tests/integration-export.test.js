// integration-export.test.js - T14.5 SRT 导出集成测试
// 导出 SRT → 未翻译条目批量翻译 → 组装 SRT → 下载
import { setupChromeMock, createMockSubtitles, assert, printSummary } from './test-helper.js';
import { translateForExport } from '../src/modules/translate-batch.js';
import { createTranslateState } from '../src/modules/translate-state.js';
import { millisecondsToSRT } from '../src/modules/subtitle-export.js';

const chromeMock = setupChromeMock();

console.log('\n=== T14.5: SRT 导出集成测试 ===');

// 1. 导出前翻译未翻译条目
{
    chromeMock.resetCallCount();
    const subtitles = createMockSubtitles(50);
    const state = createTranslateState();
    for (let i = 0; i < 30; i++) {
        state.markTranslated(subtitles[i].timestamp);
        subtitles[i].translation = `已有译文-${i}`;
    }

    const result = await translateForExport({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
    });

    assert(result.translated === 20, `导出前翻译 20 条未翻译 (实际: ${result.translated})`);
    assert(subtitles[0].translation === '已有译文-0', '已有译文保留');
    assert(subtitles[30].translation === '[译]line-30', '未翻译条目已翻译');
    assert(subtitles[49].translation === '[译]line-49', '最后一条已翻译');
}

// 2. 导出后全部条目有译文
{
    const subtitles = createMockSubtitles(30);
    const state = createTranslateState();

    await translateForExport({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
    });

    const allHaveTranslation = subtitles.every(line => line.translation !== '');
    assert(allHaveTranslation, '导出后全部条目有译文');
}

// 3. SRT 格式组装正确
{
    const subtitles = createMockSubtitles(3);
    subtitles[0].translation = '你好';
    subtitles[1].translation = '世界';
    subtitles[2].translation = '测试';

    let srtContent = '';
    subtitles.forEach((line, index) => {
        const nextTs = (index < subtitles.length - 1) ? subtitles[index + 1].timestamp : (line.timestamp + 2000);
        srtContent += `${index + 1}\n`;
        srtContent += `${millisecondsToSRT(line.timestamp)} --> ${millisecondsToSRT(nextTs)}\n`;
        srtContent += `${line.text}\n${line.translation}\n\n`;
    });

    assert(srtContent.includes('1\n'), 'SRT 序号 1');
    assert(srtContent.includes('2\n'), 'SRT 序号 2');
    assert(srtContent.includes('3\n'), 'SRT 序号 3');
    assert(srtContent.includes('你好'), 'SRT 包含译文 1');
    assert(srtContent.includes('世界'), 'SRT 包含译文 2');
    assert(srtContent.includes('测试'), 'SRT 包含译文 3');
    assert(srtContent.includes('00:00:00,000'), 'SRT 时间戳格式正确');
}

// 4. 导出翻译不覆盖已有译文
{
    const subtitles = createMockSubtitles(10);
    const state = createTranslateState();
    subtitles[5].translation = '保留的译文';
    state.markTranslated(subtitles[5].timestamp);

    await translateForExport({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
    });

    assert(subtitles[5].translation === '保留的译文', '导出翻译不覆盖已有译文');
}

// 5. 导出翻译与按需翻译共享状态机
{
    const subtitles = createMockSubtitles(20);
    const state = createTranslateState();
    for (let i = 0; i < 5; i++) state.markTranslating(subtitles[i].timestamp);

    const result = await translateForExport({
        subtitlesData: subtitles,
        state,
        settings: { sourceLang: 'en', targetLang: 'zh-CN', provider: 'google' },
    });

    assert(result.translated === 15, `跳过按需翻译中的 5 条，翻译 15 条 (实际: ${result.translated})`);
}

const ok = printSummary('T14.5 SRT 导出');
process.exit(ok ? 0 : 1);