/** Minimum password length for every account (01_ARCHITECTURE.md §8). */
export const MIN_PASSWORD_LENGTH = 12;

/** Maximum length: bounds the hashing work an attacker can make the server do with one request. */
export const MAX_PASSWORD_LENGTH = 256;

/** The French message shown when a password is refused, or null when it is acceptable. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Le mot de passe ne peut pas dépasser ${MAX_PASSWORD_LENGTH} caractères.`;
  }
  return null;
}
