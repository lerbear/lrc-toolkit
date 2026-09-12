const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', '..', 'src', 'modules', 'ui-components');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
const emojiRegex = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}]/u;
let found = false;
for (const f of files) {
    const content = fs.readFileSync(path.join(dir, f), 'utf-8');
    const lines = content.split('\n');
    lines.forEach((line, i) => {
        if (emojiRegex.test(line)) {
            found = true;
            console.log(`${f}:${i + 1} ${line.trim().slice(0, 100)}`);
        }
    });
}
if (!found) console.log('未在 shared UI 组件中检测到 emoji 字符');