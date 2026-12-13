/**
 * Chuẩn hóa địa chỉ gốc của API (`/v1`) từ biến môi trường hoặc tham số cấu hình.
 * - `""` / `undefined` -> `'http://localhost:4000/v1'`
 * - `"/v1"` / `"/v1/"` -> `"/v1"`
 * - `"https://host"` -> `"https://host/v1"`
 * - `"https://host/v1/"` -> `"https://host/v1"`
 */
export function resolveApiBaseUrl(raw?: string): string {
  const candidate = (raw ?? '').trim().replace(/\/+$/, '');
  if (!candidate) {
    return 'http://localhost:4000/v1';
  }
  if (candidate === '/v1' || candidate.endsWith('/v1')) {
    return candidate;
  }
  return `${candidate}/v1`;
}
