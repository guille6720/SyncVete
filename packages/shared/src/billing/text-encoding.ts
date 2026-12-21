/**
 * Repairs text that was stored as UTF-8 bytes but read back as Latin-1 / Windows-1252
 * ("historia clÃ­nica" → "historia clínica"). Leaves correct text untouched.
 */

// Windows-1252 code points 0x80–0x9F that differ from Latin-1.
const CP1252_TO_BYTE: Record<string, number> = {
  '€': 0x80,
  '‚': 0x82,
  ƒ: 0x83,
  '„': 0x84,
  '…': 0x85,
  '†': 0x86,
  '‡': 0x87,
  ˆ: 0x88,
  '‰': 0x89,
  Š: 0x8a,
  '‹': 0x8b,
  Œ: 0x8c,
  Ž: 0x8e,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '˜': 0x98,
  '™': 0x99,
  š: 0x9a,
  '›': 0x9b,
  œ: 0x9c,
  ž: 0x9e,
  Ÿ: 0x9f,
};

const MOJIBAKE_HINT = /[ÃÂâ][\u0080-\u00BF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;

export function looksLikeMojibake(value: string): boolean {
  return MOJIBAKE_HINT.test(value);
}

export function repairMojibake(value: string): string {
  if (!value || !looksLikeMojibake(value)) return value;
  const bytes: number[] = [];
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (code <= 0xff) {
      bytes.push(code);
    } else if (char in CP1252_TO_BYTE) {
      bytes.push(CP1252_TO_BYTE[char]!);
    } else {
      return value;
    }
  }
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
    return decoded;
  } catch {
    return value;
  }
}

export function repairMojibakeOrNull(value: string | null | undefined): string | null {
  return typeof value === 'string' ? repairMojibake(value) : (value ?? null);
}
