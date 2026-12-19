// 供会生成本机资料或导出文件的入口复用。只作静态检查，不探测链接。
const credentialKey =
  /^(api[-_]?key|(?:access|refresh|id|auth)[-_]?token|password|passwd|token|secret|signature|x-amz-signature|x-goog-signature)$/i;
export function portableLink(raw: string) {
  if (!/^https?:\/\//i.test(raw) || /[\s\\<>\p{Cc}\p{Bidi_Control}]/u.test(raw))
    return false;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return false;
    const fragment = url.hash.slice(1);
    for (const params of [
      url.searchParams,
      new URLSearchParams(fragment.slice(fragment.indexOf("?") + 1)),
    ])
      for (const key of params.keys())
        if (credentialKey.test(key)) return false;
    return true;
  } catch {
    return false;
  }
}
