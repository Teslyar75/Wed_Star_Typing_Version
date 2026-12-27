import { t } from "../i18n";

const NAMES: Record<string, string> = { en: "English", de: "Deutsch", es: "Español", fr: "Français", it: "Italiano" };
const SPEECH: Record<string, string> = { ru: "ru-RU", uk: "uk-UA", en: "en-US", de: "de-DE", es: "es-ES", fr: "fr-FR", it: "it-IT" };

export const roomName = (slug: string) =>
  NAMES[slug] ?? (slug === "general" ? t("Общий чат") : slug === "help" ? t("Вопросы и помощь") : slug);

/** В языковой комнате люди практикуются: перевод там только по кнопке. */
export const isLanguageRoom = (slug: string) => slug in NAMES;

export const speechOf = (slug: string, ui: string) => SPEECH[slug] ?? SPEECH[ui] ?? "ru-RU";
