import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.service.js';

type ApiModel = { id: string; baseUrl: string; model: string; apiKey: string };
export type ModelInput = Partial<Record<keyof ApiModel | 'reuseKeyFrom', unknown>>;

function invalid(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode });
}

function normalizeBaseUrl(input: unknown) {
  if (typeof input !== 'string' || input.length > 2048 || !/^https?:\/\//i.test(input.trim())
    || /[?#\\\s]/.test(input.trim())) {
    invalid('Nhập Base URL của API, không kèm tham số hay khóa.');
  }
  let url: URL;
  try { url = new URL(input.trim()); }
  catch { return invalid('Base URL không hợp lệ.'); }
  if (url.username || url.password) invalid('Không đặt thông tin đăng nhập trong Base URL.');
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    invalid('Hãy dùng HTTPS. HTTP chỉ dùng được cho API trên máy này.');
  }
  const base = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '').replace(/\/+$/, '');
  return url.origin + base;
}

function publicModel({ id, baseUrl, model }: ApiModel) {
  return { id, backend: 'api', baseUrl, model, label: model + ' · ' + new URL(baseUrl).host };
}

export class ApiModelStore {
  private readonly file: string;
  constructor(dir = config.dataDir) {
    // The workspace editor, preview and Git already exclude .env.* files.
    this.file = path.join(dir, '.env.api-models.json');
  }

  private read(): ApiModel[] {
    if (!fs.existsSync(this.file)) return [];
    try {
      const entries: ApiModel[] = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(entries) && entries.every(item =>
        typeof item.id === 'string' && item.id.startsWith('api:') &&
        normalizeBaseUrl(item.baseUrl) === item.baseUrl &&
        typeof item.model === 'string' && !!item.model && typeof item.apiKey === 'string' && !!item.apiKey
      )) return entries;
    } catch { /* A parser error may contain part of a key. */ }
    return invalid('Không đọc được cấu hình API. Dữ liệu cũ vẫn được giữ.', 500);
  }

  private write(entries: ApiModel[]) {
    const next = this.file + '.' + randomUUID() + '.tmp';
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(next, JSON.stringify(entries), { flag: 'wx', mode: 0o600 });
      fs.renameSync(next, this.file);
    } catch {
      fs.rmSync(next, { force: true });
      invalid('Không lưu được cấu hình API trên máy.', 500);
    }
  }

  list() { return this.read().map(publicModel); }

  get(id: string) {
    return this.read().find(item => item.id === id);
  }

  save(input: ModelInput) {
    const baseUrl = normalizeBaseUrl(input?.baseUrl);
    const model = typeof input.model === 'string' ? input.model.trim() : '';
    if (!model || model.length > 256 || /[\s\u0000-\u001f\u007f]/.test(model)) {
      invalid('Nhập mã model của nhà cung cấp, không có khoảng trắng.');
    }
    const entries = this.read();
    const previous = entries.find(item => item.id === input.id);
    if (input.id !== undefined && !previous) invalid('Cấu hình API đã thay đổi hoặc bị xóa.', 404);
    if (entries.some(item => item !== previous && item.baseUrl === baseUrl && item.model === model)) {
      invalid('Model này đã có ở Base URL trên. Chọn Sửa để đổi khóa.', 409);
    }
    const supplied = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
    // Resolve saved credentials only on the server, scoped to the exact normalized endpoint.
    const sameBase = previous?.baseUrl === baseUrl;
    let source = previous;
    if (input.reuseKeyFrom !== undefined) {
      if (previous || supplied) invalid('Chỉ chọn một nguồn API Key.');
      source = entries.find(item => item.id === input.reuseKeyFrom);
      if (!source) invalid('Model chứa khóa đã thay đổi hoặc bị xóa. Hãy chọn lại.', 404);
    }
    if (!supplied && source && source.baseUrl !== baseUrl) {
      invalid('Khóa cũ vẫn được lưu. Hãy nhập khóa cho Base URL mới.');
    }
    const apiKey = supplied || source?.apiKey;
    if (!apiKey || apiKey.length > 8192 || !/^[!-~]+$/.test(apiKey)) invalid('Hãy nhập API Key hợp lệ.');
    // A different destination must not inherit other conversations' provider selection.
    const id = previous && sameBase && previous.model === model ? previous.id : 'api:' + randomUUID();
    const item = { id, baseUrl, model, apiKey };
    if (previous) entries[entries.indexOf(previous)] = item;
    else entries.push(item);
    this.write(entries);
    return publicModel(item);
  }

  remove(id: unknown) {
    const entries = this.read();
    const remaining = entries.filter(item => item.id !== id);
    if (remaining.length === entries.length) invalid('Cấu hình API đã bị xóa hoặc không tồn tại.', 404);
    this.write(remaining);
    return { ok: true };
  }
}

function failure(statusCode: number, message: string) {
  return { statusCode, json: () => ({ error: { code: 'api_model_error', message } }) };
}

// Send only the message roles and text. Keep local headers and provider error bodies private.
export async function completeViaApi(
  entry: ApiModel, messages: { role: string; content: string }[], signal: AbortSignal
) {
  try {
    const response = await fetch(entry.baseUrl + '/chat/completions', {
      method: 'POST', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + entry.apiKey },
      body: JSON.stringify({
        model: entry.model, stream: false,
        messages: messages.map(({ role, content }) => ({ role, content }))
      })
    });
    if (!response.ok) {
      await response.body?.cancel();
      const status = response.status;
      if ([401, 403].includes(status)) return failure(status, 'API từ chối truy cập. Kiểm tra API Key và quyền dùng model.');
      if (status === 529) return failure(503, 'Nhà cung cấp đang quá tải (HTTP 529). Khóa API vẫn được lưu. Hãy thử lại sau ít phút.');
      if (status === 429) return failure(status, 'API đã đạt giới hạn. Kiểm tra hạn mức hoặc thử lại sau.');
      return failure(502, 'Nhà cung cấp trả lỗi HTTP ' + status + '. Kiểm tra Base URL và tên model.');
    }
    const data = await response.json().catch(() => null) as {choices?: {message?: {content?: unknown}}[]} | null;
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) {
      return failure(502, 'API không trả về nội dung. Kiểm tra xem model có hỗ trợ OpenAI Chat Completions không.');
    }
    const content = entry.apiKey.length >= 8 ? text.replaceAll(entry.apiKey, '[đã ẩn khóa]') : text;
    return { statusCode: 200, json: () => ({ choices: [{ message: { content } }] }) };
  } catch {
    if (signal.aborted) return failure(504, 'Yêu cầu đến API đã dừng hoặc quá thời gian chờ.');
    return failure(502, 'Không kết nối được API. Kiểm tra Base URL và kết nối mạng.');
  }
}
