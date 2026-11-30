// Adds ?v=<version> to every css/ and js/ link in an index.html so browsers
// always load the newest files after a deploy. Usage: node scripts/version-assets.js <html> <version>
const fs = require('fs');
const [file, version] = process.argv.slice(2);
if (!file || !version) { console.error('usage: version-assets.js <html> <version>'); process.exit(1); }
let html = fs.readFileSync(file, 'utf8'), n = 0;
html = html.replace(/(href|src)="((?:css|js)\/[^"?]+)"/g, (m, attr, p) => { n++; return attr + '="' + p + '?v=' + version + '"'; });
if (!n) { console.error('No css/js links found in ' + file); process.exit(1); }
fs.writeFileSync(file, html);
console.log('Versioned ' + n + ' asset links with v=' + version);
