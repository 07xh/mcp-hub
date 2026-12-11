const htmlEntities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decode = value => value.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code) => {
  if (!code.startsWith('#')) return htmlEntities[code] ?? whole;
  const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
});
export class CampusError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}
export const safeDecodeURIComponent = value => { try { return decodeURIComponent(value); } catch { return value; } };
export function parseJson(body, label) {
  try { return JSON.parse(body); }
  catch { throw new CampusError(label+'未返回有效 JSON。'); }
}
export const message = error => error instanceof CampusError ? error.message : '学习通连接失败或响应格式有变，请稍后重试。';
