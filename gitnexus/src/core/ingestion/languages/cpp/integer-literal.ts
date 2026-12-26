const INTEGER_DIGIT_FORMS = [/^0x[0-9a-f]+$/i, /^0b[01]+$/i, /^0[0-7]*$/, /^[1-9]\d*$/];
const INTEGER_SUFFIXES = new Set(
  ['', 'l', 'L', 'll', 'LL', 'z', 'Z'].flatMap((length) => [
    length,
    'u' + length,
    'U' + length,
    length + 'u',
    length + 'U',
  ]),
);

/**
 * No digit form contains u, l or the C++23 size suffix z.
 */
export function splitIntegerLiteral(text: string): { digits: string; suffix: string } | undefined {
  const cut = text.search(/[ulz]/i);
  const digits = cut === -1 ? text : text.slice(0, cut);
  const suffix = cut === -1 ? '' : text.slice(cut);
  if (!INTEGER_DIGIT_FORMS.some((form) => form.test(digits)) || !INTEGER_SUFFIXES.has(suffix)) {
    return undefined;
  }
  return { digits, suffix };
}

/** The sign is a unary operator. Keep it on the expression while parsing
 * the literal itself, including digit separators and the type suffix. */
export function splitIntegerArgument(text: string) {
  if (!/^[+-]?\d/.test(text)) return;
  // A separator must occur strictly between digits, including in hex.
  if (text.includes("'") && /(?:^[+-]?0b'|[^\da-f]'|'(?![\da-f]))/i.test(text)) return;
  return splitIntegerLiteral(text.replace(/^[+-]/, '').replaceAll("'", ''));
}

export function integerLiteralValue(digits: string): bigint | undefined {
  // Bound bigint work by significant digits. Keep the radix prefix and at least one digit.
  if (digits.length > 66) digits = digits.replace(/^(0[xb]?)0+(?=.)/i, '$1');
  if (digits.length > 66) return undefined;
  return BigInt(/^0[0-7]+$/.test(digits) ? `0o${digits.slice(1)}` : digits);
}

// Ordinary numeric escapes in the non-negative range of every char.
// Other characters depend on the execution encoding or signedness.
export function characterId(text: string, deduced: boolean): string | undefined {
  const escape = /^'\\(?:x([\da-fA-F]+)|([0-7]{1,3}))'$/.exec(text);
  if (!escape) return;
  const value = escape[1] ? Number.parseInt(escape[1], 16) : Number.parseInt(escape[2], 8);
  if (value > 127) return;
  return deduced ? String.raw`'\x${value.toString(16)}'` : String(value);
}

// [lex.icon] Both LP64 and LLP64 select unsigned int for an unsuffixed
// non-decimal literal in this range, before trying signed long.
function implicitUnsignedInt(digits: string, value: bigint) {
  return digits.startsWith('0') && value > 0x7fffffffn && value <= 0xffffffffn;
}

// A long can still have different widths. Preserve the radix category
// if the type or the result of unary minus depends on that choice.
function mayWrapBeforeConversion(digits: string, suffix: string, value: bigint) {
  if (!digits.startsWith('0')) return false;
  if (suffix === 'l' || suffix === 'z') return value > 0x7fffffffn;
  return value > 0x7f_ff_ff_ff_ff_ff_ff_ffn;
}

// Keep the literal type for a deduced parameter. Large literals without
// an unsigned suffix can deduce different types in different radices.
export function integerId(
  text: string,
  deduced: boolean,
  literal = splitIntegerArgument(text),
): string {
  if (!literal) return nonIntegerId(text, deduced);
  const value = integerLiteralValue(literal.digits);
  if (value === undefined) return text;
  let suffix = literal.suffix.toLowerCase().replace(/^(l{1,2}|z)u$/, 'u$1');
  if (!suffix && implicitUnsignedInt(literal.digits, value)) suffix = 'u';
  const unsigned = suffix.startsWith('u');
  const negative = value !== 0n && text.startsWith('-');
  // Non-decimal forms share the same candidate types. Keep them distinct
  // from decimal, but ignore digit separators, case and leading zeroes.
  if (
    !unsigned &&
    (negative || deduced) &&
    mayWrapBeforeConversion(literal.digits, suffix, value)
  ) {
    return (negative ? '-0x' : '0x') + value.toString(16) + suffix;
  }
  // Unary minus wraps at the width of the unsigned operand. Preserve
  // that width instead of assuming a particular data model.
  return (negative ? '-' : '') + value + (deduced || (negative && unsigned) ? suffix : '');
}

function nonIntegerId(text: string, deduced: boolean) {
  if (!deduced && text === 'true') return '1';
  if (!deduced && text === 'false') return '0';
  return characterId(text, deduced) ?? text;
}

/** Equivalent literal extents denote one array type in declarations and calls. */
export function canonicalArrayExtent(text: string): string {
  if (text === 'true') return '1';
  if (text.startsWith("'")) return characterId(text, false) ?? text;
  if (text.startsWith('-')) return text;
  const literal = splitIntegerArgument(text);
  return (literal && integerLiteralValue(literal.digits)?.toString()) ?? text;
}
