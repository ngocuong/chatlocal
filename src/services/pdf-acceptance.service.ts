export function minimumPdfPages(specification: string): number | null {
  const text = specification.normalize('NFC');
  const patterns = [
    /(?:tối\s+thiểu|ít\s+nhất)\s*(\d{1,4})\s*trang/giu,
    /(?:at\s+least|minimum(?:\s+of)?)\s*(\d{1,4})\s*pages?/giu,
    /(\d{1,4})\s*(?:trang|pages?)\s*(?:trở\s+lên|or\s+more|minimum)/giu,
    /(?:viết|soạn|tạo|dài|pdf|khoảng|write|create)\s+(\d{1,4})\s*(?:trang|pages?)/giu,
    /(\d{1,4})\s*trang\s+(?:file\s+)?pdf/giu,
  ];
  let latest: { index: number; count: number } | null = null;
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const count = Number(match[1]);
      if (count >= 1 && count <= 1000 && (!latest || match.index! > latest.index)) latest = { index: match.index!, count };
    }
  }
  return latest?.count ?? null;
}
export async function pdfPageCount(buffer: Buffer): Promise<number> {
  return (await measurePdf(buffer, '')).total;
}

export async function measurePdf(buffer: Buffer, request: string) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, isEvalSupported: false }).promise;
  try {
    const total = pdf.numPages;
    const bodyOnly = /(?:không (?:tính|kể)|loại trừ|excluding|exclude).{0,100}(?:tham khảo|trang trắng|references|blank pages)|trang nội dung/i.test(request.normalize('NFC'));
    if (!bodyOnly) return {total, pages: total, bodyOnly};
    let pages = 0;
    for (let i = 1; i <= total; i++) {
      const page = await pdf.getPage(i);
      const height = page.getViewport({scale: 1}).height;
      const lines = new Map<number, string[]>();
      for (const item of (await page.getTextContent()).items) {
        if (!('str' in item)) continue;
        const y = Math.round(item.transform[5]);
        // Both local renderers reserve these margins for running titles and folios.
        if (y < 50 || y > height - 50) continue;
        const row = lines.get(y) ?? [];
        row.push(item.str);
        lines.set(y, row);
      }
      page.cleanup();
      let hasBody = false;
      for (const [, row] of [...lines].sort(([a],[b]) => b-a)) {
        const line = row.join(' ').normalize('NFC').replace(/\s+/g,' ').trim();
        if (/^(?:[\d.IVX]+[.)]?\s+)?(?:danh mục )?(?:tài liệu tham khảo|references|bibliography)(?:$|\s*[:(–—-])/i.test(line)) {
          return {total, pages: pages + Number(hasBody), bodyOnly};
        }
        if (/\p{L}/u.test(line)) hasBody = true;
      }
      if (hasBody) pages++;
    }
    return {total, pages, bodyOnly};
  } finally { await pdf.destroy(); }
}
