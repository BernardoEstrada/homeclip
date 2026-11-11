/** Minimal XML property-list serializer (the subset configuration profiles use). */
export type PlistValue = string | number | boolean | Buffer | PlistValue[] | { [key: string]: PlistValue | undefined };

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function encode(value: PlistValue, indent: string): string {
  const next = `${indent}\t`;
  if (typeof value === 'string') return `${indent}<string>${escape(value)}</string>`;
  if (typeof value === 'boolean') return `${indent}<${value}/>`;
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) return `${indent}<real>${value}</real>`;
    return `${indent}<integer>${value}</integer>`;
  }
  if (Buffer.isBuffer(value)) {
    const b64 = value.toString('base64').replace(/(.{76})/g, `$1\n${indent}`);
    return `${indent}<data>\n${indent}${b64}\n${indent}</data>`;
  }
  if (Array.isArray(value)) {
    if (!value.length) return `${indent}<array/>`;
    return `${indent}<array>\n${value.map((v) => encode(v, next)).join('\n')}\n${indent}</array>`;
  }
  const entries = Object.entries(value).filter((e): e is [string, PlistValue] => e[1] !== undefined);
  if (!entries.length) return `${indent}<dict/>`;
  return `${indent}<dict>\n${entries.map(([k, v]) => `${next}<key>${escape(k)}</key>\n${encode(v, next)}`).join('\n')}\n${indent}</dict>`;
}

export function toPlist(root: PlistValue): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    encode(root, ''),
    '</plist>',
    '',
  ].join('\n');
}
