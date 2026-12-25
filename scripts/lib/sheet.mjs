/** labelled pictures on one sheet, drawn by the browser that is open anyway. `browser` = Playwright browser */
import fs from 'node:fs';
export async function sheetOf(browser, file, pics, { cols, width = 1500, head = '', headH = 0, title = '' } = {}) {
  const n = cols ?? Math.min(8, Math.max(3, pics.length > 12 ? 8 : 6)), page = await browser.newPage(), src = (p) => `data:image/${p.jpg ? 'jpeg' : 'png'};base64,${(p.jpg ?? p.png).toString('base64')}`;
  try { await page.setViewportSize({ width, height: 800 }); await page.setContent(`<body style="margin:0;background:#0f1720;color:#fff;font:600 17px sans-serif">${title ? `<div style="padding:14px 18px;font-size:24px">${title}</div>` : ''}${head ? `<div style="height:${headH}px">${head}</div>` : ''}<div style="display:grid;grid-template-columns:repeat(${n},1fr);gap:8px;padding:8px">${pics.map((p) => `<div><img src="${src(p)}" style="width:100%;display:block"><div style="padding:5px 2px">${p.label ?? ''}</div></div>`).join('')}</div></body>`, { waitUntil: 'load' });
    fs.writeFileSync(file, await page.screenshot({ fullPage: true, type: /\.png$/i.test(file) ? 'png' : 'jpeg', ...(/\.png$/i.test(file) ? {} : { quality: 86 }) })); } finally { await page.close(); }
}
