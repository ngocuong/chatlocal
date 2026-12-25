import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync('web/index.html','utf8');
assert.doesNotMatch(html,/imageModelShortcuts|local-image-status|mediaDialog|createLocalImage|directImageRequest/);
assert.match(html,/id="filePicker".*?\.pdf,\.docx,\.xlsx,\.pptx/);
for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(script);
