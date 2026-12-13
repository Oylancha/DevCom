export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

export function slugify(text: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
    ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ş: 's', ü: 'u',
    ä: 'a', Ӏ: 'i',
  };
  return String(text || '')
    .toLowerCase()
    .split('')
    .map((ch) => map[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

type YamlPrimitive = string | number | boolean | null;
export type YamlValue = YamlPrimitive | YamlValue[] | { [key: string]: YamlValue };

function parseScalar(raw: string): YamlPrimitive {
  const val = raw.trim();
  if (val === '' || val === 'null' || val === '~') return null;
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (/^-?\d+$/.test(val)) return parseInt(val, 10);
  if (/^-?\d+\.\d+$/.test(val)) return parseFloat(val);
  if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
    try {
      return JSON.parse(val);
    } catch {
      return val.slice(1, -1);
    }
  }
  if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
    return val.slice(1, -1).replace(/''/g, "'");
  }
  return val;
}

function getIndent(line: string): number {
  let count = 0;
  while (count < line.length && line[count] === ' ') count += 1;
  return count;
}

function splitKeyValue(text: string): [string, string] | null {
  const idx = text.indexOf(':');
  if (idx <= 0) return null;
  const key = text.slice(0, idx).trim();
  const rest = text.slice(idx + 1).trim();
  return [key, rest];
}

export function parseSimpleYaml(source: string): Record<string, YamlValue> {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  let cursor = 0;

  function skipEmpty() {
    while (cursor < lines.length) {
      const trimmed = lines[cursor].trim();
      if (trimmed === '' || trimmed.startsWith('#')) {
        cursor += 1;
      } else {
        break;
      }
    }
  }

  function readBlockScalar(baseIndent: number, folded: boolean): string {
    const parts: string[] = [];
    let blockIndent = -1;
    while (cursor < lines.length) {
      const line = lines[cursor];
      if (line.trim() === '') {
        parts.push('');
        cursor += 1;
        continue;
      }
      const indent = getIndent(line);
      if (indent <= baseIndent) break;
      if (blockIndent === -1) blockIndent = indent;
      parts.push(line.slice(Math.min(indent, blockIndent)));
      cursor += 1;
    }
    while (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
    if (!folded) return parts.join('\n');
    return parts
      .reduce<string[]>((acc, line) => {
        if (line === '') {
          acc.push('\n');
        } else if (acc.length === 0 || acc[acc.length - 1] === '\n') {
          acc.push(line);
        } else {
          acc[acc.length - 1] = `${acc[acc.length - 1]} ${line}`;
        }
        return acc;
      }, [])
      .join('')
      .trim();
  }

  function parseBlock(minIndent: number): YamlValue {
    skipEmpty();
    if (cursor >= lines.length) return {};
    const firstIndent = getIndent(lines[cursor]);
    if (firstIndent < minIndent) return {};

    if (lines[cursor].trim().startsWith('- ') || lines[cursor].trim() === '-') {
      return parseArray(firstIndent);
    }
    return parseObject(firstIndent);
  }

  function parseArray(arrIndent: number): YamlValue[] {
    const arr: YamlValue[] = [];
    while (cursor < lines.length) {
      skipEmpty();
      if (cursor >= lines.length) break;
      const line = lines[cursor];
      const indent = getIndent(line);
      const trimmed = line.trim();
      if (indent < arrIndent || !trimmed.startsWith('-')) break;
      if (indent > arrIndent) break;

      const afterDash = trimmed.slice(1).trim();
      cursor += 1;

      if (afterDash === '') {
        arr.push(parseBlock(arrIndent + 1));
        continue;
      }

      if (afterDash === '>-' || afterDash === '>' || afterDash === '|-' || afterDash === '|') {
        arr.push(readBlockScalar(arrIndent, afterDash.startsWith('>')));
        continue;
      }

      const kv = splitKeyValue(afterDash);
      if (kv) {
        const obj: Record<string, YamlValue> = {};
        const [k, v] = kv;
        if (v === '') {
          obj[k] = parseBlock(arrIndent + 2);
        } else if (v === '>-' || v === '>' || v === '|-' || v === '|') {
          obj[k] = readBlockScalar(arrIndent + 1, v.startsWith('>'));
        } else if (v === '[]') {
          obj[k] = [];
        } else if (v === '{}') {
          obj[k] = {};
        } else {
          obj[k] = parseScalar(v);
        }
        // Read remaining properties of this object item at indent >= arrIndent + 2
        skipEmpty();
        if (cursor < lines.length) {
          const nextIndent = getIndent(lines[cursor]);
          const nextTrimmed = lines[cursor].trim();
          if (nextIndent > arrIndent && !nextTrimmed.startsWith('-')) {
            Object.assign(obj, parseObject(nextIndent));
          }
        }
        arr.push(obj);
      } else {
        arr.push(parseScalar(afterDash));
      }
    }
    return arr;
  }

  function parseObject(objIndent: number): Record<string, YamlValue> {
    const obj: Record<string, YamlValue> = {};
    while (cursor < lines.length) {
      skipEmpty();
      if (cursor >= lines.length) break;
      const line = lines[cursor];
      const indent = getIndent(line);
      const trimmed = line.trim();
      if (indent < objIndent || trimmed.startsWith('-')) break;
      if (indent > objIndent) break;

      const kv = splitKeyValue(trimmed);
      if (!kv) {
        cursor += 1;
        continue;
      }
      const [key, rest] = kv;
      cursor += 1;

      if (rest === '[]') {
        obj[key] = [];
      } else if (rest === '{}') {
        obj[key] = {};
      } else if (rest === '>-' || rest === '>' || rest === '|-' || rest === '|') {
        obj[key] = readBlockScalar(objIndent, rest.startsWith('>'));
      } else if (rest === '') {
        skipEmpty();
        if (cursor < lines.length && getIndent(lines[cursor]) > objIndent) {
          obj[key] = parseBlock(getIndent(lines[cursor]));
        } else {
          obj[key] = null;
        }
      } else {
        obj[key] = parseScalar(rest);
      }
    }
    return obj;
  }

  const parsed = parseBlock(0);
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, YamlValue>)
    : {};
}

function formatYamlScalar(val: YamlPrimitive, indent: number, dateUnquoted = false): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  const str = String(val);
  if (dateUnquoted && /^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (str.includes('\n')) {
    const pad = ' '.repeat(indent + 2);
    return `|-\n${str
      .split('\n')
      .map((l) => `${pad}${l}`)
      .join('\n')}`;
  }
  return JSON.stringify(str);
}

const DATE_KEYS = new Set(['publishedAt', 'updatedAt']);

export function serializeSimpleYaml(
  obj: Record<string, YamlValue | undefined>,
  indent = 0
): string {
  const pad = ' '.repeat(indent);
  const out: string[] = [];

  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      out.push(`${pad}${key}:`);
      for (const item of value) {
        if (item === undefined || item === null) continue;
        if (typeof item === 'object' && !Array.isArray(item)) {
          const entries = Object.entries(item).filter(
            ([, v]) => v !== undefined && v !== null && v !== ''
          );
          if (entries.length === 0) continue;
          const [firstKey, firstVal] = entries[0];
          out.push(
            `${pad}  - ${firstKey}: ${formatYamlScalar(firstVal as YamlPrimitive, indent + 4)}`
          );
          for (const [restKey, restVal] of entries.slice(1)) {
            out.push(
              `${pad}    ${restKey}: ${formatYamlScalar(restVal as YamlPrimitive, indent + 4)}`
            );
          }
        } else {
          out.push(
            `${pad}  - ${formatYamlScalar(item as YamlPrimitive, indent + 2)}`
          );
        }
      }
    } else if (typeof value === 'object') {
      const nested = serializeSimpleYaml(value as Record<string, YamlValue | undefined>, indent + 2);
      if (nested.trim() === '') continue;
      out.push(`${pad}${key}:`);
      out.push(nested);
    } else {
      out.push(
        `${pad}${key}: ${formatYamlScalar(value, indent, DATE_KEYS.has(key))}`
      );
    }
  }

  return out.join('\n');
}

export function parseMarkdownDocument(raw: string): {
  data: Record<string, YamlValue>;
  body: string;
} {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { data: {}, body: normalized.trim() };
  }
  const endIdx = normalized.indexOf('\n---\n', 4);
  const endAltIdx = endIdx === -1 ? normalized.indexOf('\n---', 4) : endIdx;
  if (endAltIdx === -1) {
    return { data: {}, body: normalized.trim() };
  }
  const fmSource = normalized.slice(4, endAltIdx);
  const afterFence = endAltIdx + 4;
  const body = normalized.slice(afterFence).replace(/^\n+/, '').trimEnd();
  return {
    data: parseSimpleYaml(fmSource),
    body,
  };
}

export function serializeMarkdownDocument(
  data: Record<string, YamlValue | undefined>,
  body: string
): string {
  const fm = serializeSimpleYaml(data);
  const cleanBody = body.trim();
  return cleanBody ? `---\n${fm}\n---\n\n${cleanBody}\n` : `---\n${fm}\n---\n`;
}
