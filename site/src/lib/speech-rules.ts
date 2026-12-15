/**
 * Pronunciation hints for the read-aloud voice.
 *
 * The voice (Kokoro, via the read-aloud package) only expands numbers, money,
 * times and a few titles; it has no way to take a pronunciation hint inline.
 * These rules rewrite the lesson text before it is spoken. They never touch
 * what is shown on screen.
 *
 * Add a rule when a phrase in a lesson is read badly. Keep each pattern narrow:
 * the same text runs through every rule, in order.
 */

const FRACTIONS: Record<string, string> = {
  "25": "and a quarter",
  "5": "and a half",
  "50": "and a half",
  "75": "and three quarters",
};

/** "8.5" -> "8 and a half"; whole numbers and other decimals are left for the voice. */
function spokenNumber(value: string): string {
  const [whole, fraction] = value.split(".");
  if (fraction === undefined) return whole;
  const words = FRACTIONS[fraction];
  return words ? `${whole} ${words}` : value;
}

type SpeechRule = [pattern: RegExp, replacement: string | ((...groups: string[]) => string)];

const SPEECH_RULES: SpeechRule[] = [
  // 8.5" x 11" -> 8 and a half by 11 inches. A bare " is not touched: lessons quote strings like ".NET 10".
  [
    /(\d+(?:\.\d+)?)"\s*[x×]\s*(\d+(?:\.\d+)?)"/g,
    (_match, width, height) => `${spokenNumber(width)} by ${spokenNumber(height)} inches`,
  ],
  // Paper weights.
  [/(\d+)\s?lbs?\b/g, "$1 pound"],
  [/(\d+)\s?gsm\b/gi, "$1 grams per square metre"],
  // ISO paper sizes: A4 -> A four, not "a four" or "A-4".
  [/\b([AB])([0-9])\b/g, "$1 $2"],
  // A spaced slash between alternatives reads as "or": "letter / A4". Unspaced (and/or, paths) is left alone.
  [/ \/ /g, " or "],
  // The voice barely pauses at brackets; dashes give the aside a pause either side and keep a list inside it
  // together. Only a bracket after a space mid-sentence: links ](url), calls fn(x) and nested brackets are left alone.
  [/([^\s.!?:;])[ \t]+\(([^()\n]+)\)/g, "$1 — $2 —"],
  // Drop the closing dash where punctuation or the end of the line already pauses: "paper — A 4 —." -> "paper — A 4."
  [/ —(?=[.,;:!?]|[ \t]*$)/gm, ""],
  // "(Developer, QA, etc.)." -> "etc.." -> "etc."
  [/(?<!\.)\.\.(?!\.)/g, "."],
];

/** Rewrite markdown so the read-aloud voice pronounces it the way a person would. */
export function applySpeechRules(markdown: string): string {
  return SPEECH_RULES.reduce(
    (text, [pattern, replacement]) =>
      typeof replacement === "string" ? text.replace(pattern, replacement) : text.replace(pattern, replacement),
    markdown,
  );
}
