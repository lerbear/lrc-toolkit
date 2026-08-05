export function formatTime(seconds) {
  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const sec = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function renderMarkdown(text) {
    if (!text) return '';
    let html = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    const codeBlockRegex = /```([\s\S]*?)```/g;
    const codeBlocks = [];
    html = html.replace(codeBlockRegex, (match, code) => {
        codeBlocks.push(code);
        return `__CODE_BLOCK_${codeBlocks.length - 1}__`;
    });

    const inlineCodeRegex = /`([^`]+)`/g;
    const inlineCodes = [];
    html = html.replace(inlineCodeRegex, (match, code) => {
        inlineCodes.push(code);
        return `__INLINE_CODE_${inlineCodes.length - 1}__`;
    });

    html = html.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');
    html = html.replace(/==(.*?)==/g, '<mark>$1</mark>');
    html = html.replace(/__(.*?)__/g, '<u>$1</u>');
    html = html.replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/gi, '<u>$1</u>');

    html = html.replace(/__INLINE_CODE_(\d+)__/g, (match, index) => {
        return `<code>${inlineCodes[index]}</code>`;
    });
    html = html.replace(/__CODE_BLOCK_(\d+)__/g, (match, index) => {
        return `<pre><code>${codeBlocks[index]}</code></pre>`;
    });

    html = html.replace(/\n/g, '<br>');
    return html;
}

export function insertMarkdownSyntax(textarea, prefix, suffix) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const before = text.substring(0, start);
    const selected = text.substring(start, end);
    const after = text.substring(end);
    textarea.value = before + prefix + selected + suffix + after;
    textarea.selectionStart = start + prefix.length;
    textarea.selectionEnd = end + prefix.length;
    textarea.focus();
}

export function simpleMarkdown(text) {
    if (!text) return "";
    let html = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    html = html.replace(/`(.*?)`/g, '<span class="md-code">$1</span>');
    html = html.replace(/==(.*?)==/g, '<span class="md-highlight">$1</span>');
    html = html.replace(/\*\*(.*?)\*\*/g, '<span class="md-bold">$1</span>');
    html = html.replace(/\*(.*?)\*/g, '<span class="md-italic">$1</span>');
    html = html.replace(/__(.*?)__/g, '<u>$1</u>');
    return html;
}

export function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function debounce(fn, ms) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), ms);
    };
}