export function sourceFileName(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
  } catch {
    return value.split(/[\\/]/).pop() || value;
  }
}

export function mediaDuplicateKey(value) {
  const name = sourceFileName(value)
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/\s*-\s*[\p{L}\p{N}._+~@-]{2,64}$/u, '');
  const resolution = name.match(/(?:^|[ ._-])(\d{3,4}p|4k|8k|uhd)(?=$|[ ._()[\]-])/i);
  const identity = resolution ? name.slice(0, resolution.index + resolution[0].length) : name;
  return identity.toLowerCase().normalize('NFKC').replace(/[^a-z0-9]+/g, '');
}
