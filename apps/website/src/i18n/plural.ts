export interface Plural {
  one: string;
  other: string;
  zero?: string;
  two?: string;
  few?: string;
  many?: string;
}

export const p = (one: string, other: string): Plural => ({ one, other });
