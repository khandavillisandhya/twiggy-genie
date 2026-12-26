export function searchParamsToObject(params: URLSearchParams) {
  const out: Record<string, string | boolean> = {}
  for (const [k, v] of params) {
    if (v === '') continue
    out[k] = v === 'true' ? true : v === 'false' ? false : v
  }
  return out
}
