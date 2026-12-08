/** Langues de l'interface. Le français reste la langue par défaut. */
export const LANGUAGES = ["fr", "es"] as const;

export type Language = (typeof LANGUAGES)[number];
