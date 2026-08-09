/**
 * Clean up empty lines and empty comment blocks in app.js
 */
const fs = require('fs');
const path = require('path');

const APP_JS = path.join(__dirname, '..', 'src', 'sidepanel', 'app.js');
const buf = fs.readFileSync(APP_JS);

// Parse lines using Buffer (handle CRLF)
const lines = [];
let lineStart = 0;
for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 10) {
        let line = '';
        for (let j = lineStart; j < i; j++) {
            if (buf[j] !== 13) line += String.fromCharCode(buf[j]);
        }
        lines.push(line);
        lineStart = i + 1;
    }
}
// Last line
let lastLine = '';
for (let j = lineStart; j < buf.length; j++) {
    if (buf[j] !== 13) lastLine += String.fromCharCode(buf[j]);
}
if (lastLine.length > 0) lines.push(lastLine);

console.log('Original lines:', lines.length);

// Clean up: reduce consecutive empty lines to max 1
const cleaned = [];
let prevEmpty = false;
for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const isEmpty = trimmed === '';
    
    if (isEmpty) {
        if (!prevEmpty) {
            cleaned.push(lines[i]);
        }
        prevEmpty = true;
    } else {
        // Check for empty comment blocks (just separators with no content)
        const isSeparator = /^\/\/\s*={3,}/.test(trimmed) || /^\/\/\s*-{3,}/.test(trimmed);
        const prevWasSeparator = cleaned.length > 0 && /^\/\/\s*={3,}/.test(cleaned[cleaned.length - 1].trim());
        
        if (isSeparator && prevWasSeparator) {
            // Skip duplicate separators
            continue;
        }
        
        // Check if this is a comment block with just a title and the next non-empty line is also a separator
        if (isSeparator && i + 1 < lines.length) {
            let nextNonEmpty = i + 1;
            while (nextNonEmpty < lines.length && lines[nextNonEmpty].trim() === '') nextNonEmpty++;
            if (nextNonEmpty < lines.length && /^\/\/\s*={3,}/.test(lines[nextNonEmpty].trim())) {
                // This is an empty section: // === ... // === with nothing between
                // Skip this separator and the title line
                i = nextNonEmpty; // Skip to the closing separator
                continue;
            }
        }
        
        cleaned.push(lines[i]);
        prevEmpty = false;
    }
}

console.log('Cleaned lines:', cleaned.length);
console.log('Removed:', lines.length - cleaned.length, 'lines');

// Write back
const output = cleaned.join('\r\n') + '\r\n';
fs.writeFileSync(APP_JS, output, 'latin1');
console.log('Written:', output.length, 'bytes');