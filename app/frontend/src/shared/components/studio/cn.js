/**
 * Tiny classNames joiner (no tailwind-merge/clsx dependency): accepts strings,
 * falsy values and arrays, filters out the falsy ones and joins what's left.
 */
export function cn(...parts) {
  return parts
    .flat(Infinity)
    .filter(Boolean)
    .join(' ');
}
