export function utf16Units(s: string): number[] {
  const units: number[] = [];
  for (let i = 0; i < s.length; i++) units.push(s.charCodeAt(i));
  return units;
}

const wellFormed = (String.prototype as { isWellFormed?: (this: string) => boolean }).isWellFormed;
export function hasUnpairedSurrogate(s: string): boolean {
  if (wellFormed !== undefined) return !wellFormed.call(s);
  for (let i = 0; i < s.length; i++) {
    const cu = s.charCodeAt(i);
    if (cu >= 0xd800 && cu <= 0xdbff) {
      if (i + 1 < s.length) {
        const lo = s.charCodeAt(i + 1);
        if (lo >= 0xdc00 && lo <= 0xdfff) { i++; continue; }
      }
      return true;
    }
    if (cu >= 0xdc00 && cu <= 0xdfff) return true;
  }
  return false;
}

/** The program's JSON. JSON.stringify writes an unpaired surrogate as an escape, `\udXXX`, and a pair as it is: the parts
 * whose text has no such escape need no look at every string of theirs (a large program has millions), and no part but a few
 * has one. */
export function wireText(prog: any): string {
  const part = (key: string, value: any, at: (string | number)[]): string | undefined => {
    const text = JSON.stringify(value);
    return text !== undefined && text.includes("\\ud") ? JSON.stringify(key === "fields" ? wireValue(wireFields(value), at) : wireValue(value, at)) : text;
  };
  const out: string[] = [];
  for (const key of Object.keys(prog)) {
    const value = prog[key];
    const text = key === "functions" ? `[${value.map((f: any, i: number) => part(key, f, [key, i])).join(",")}]` : part(key, value, [key]);
    if (text !== undefined) out.push(`${JSON.stringify(key)}:${text}`);
  }
  return `{${out.join(",")}}`;
}

/** The plain IR tree with every string that no JSON can carry as units. Unchanged arrays and objects are not cloned. */
function wireValue(root: any, at: (string | number)[]): any {
  // (`at`: the keys on the way to the value that is looked at, for the message)
  const visit = (value: any): any => {
    if (typeof value === "string") {
      if (hasUnpairedSurrogate(value))
        throw new Error(`unpaired surrogate escaped Str16 conversion at $${at.map((k) => (typeof k === "number" ? `[${k}]` : `.${k}`)).join("")}`);
      return value;
    }
    if (!value || typeof value !== "object") return value;
    if (Array.isArray(value)) {
      let out = value;
      for (let i = 0; i < value.length; i++) {
        if (value[i] === null || (typeof value[i] !== "object" && typeof value[i] !== "string")) continue;
        at.push(i);
        const item = visit(value[i]);
        at.pop();
        if (item !== value[i]) {
          if (out === value) out = value.slice();
          out[i] = item;
        }
      }
      return out;
    }
    if (value.kind === "Str" && typeof value.value === "string" && hasUnpairedSurrogate(value.value))
      return { kind: "Str16", units: utf16Units(value.value) };
    let out = value;
    if (typeof value.propName === "string" && hasUnpairedSurrogate(value.propName)) {
      out = { ...value, propNameUnits: utf16Units(value.propName) };
      delete out.propName;
    }
    for (const key of Object.keys(out)) {
      if (out[key] === null || (typeof out[key] !== "object" && typeof out[key] !== "string")) continue;
      at.push(key);
      const item = visit(out[key]);
      at.pop();
      if (item !== out[key]) {
        if (out === value) out = { ...value };
        out[key] = item;
      }
    }
    return out;
  };
  return visit(root);
}
function wireFields(fields: any[]): any[] {
  return fields.map((field) => (typeof field.name === "string" && hasUnpairedSurrogate(field.name)
    ? { id: field.id, nameUnits: utf16Units(field.name), declaringType: field.declaringType } : field));
}
