// 直接按入口页声明的顺序内联资源，离线版与源码共用同一份实现。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const html = read('index.html')
  .replace(/<link rel="stylesheet" href="(css\/[\w.-]+)">/g,
    (_, path) => '<style>\n' + read(path) + '</style>')
  .replace(/<script defer src="(js\/[\w.-]+)"><\/script>/g, (_, path) => {
    const code = read(path);
    if (/<\/script/i.test(code)) throw Error('脚本中包含未转义的闭合标记 ' + path);
    return '<script>\n' + code + '</script>';
  });
if (/<script[^>]* src=|<link rel="stylesheet"/.test(html)) throw Error('有未内联的资源');
mkdirSync(new URL('dist/', root), { recursive: true });
writeFileSync(new URL('dist/FINANCE_OS_V5_0.html', root), html);
console.log('已生成 dist/FINANCE_OS_V5_0.html');
