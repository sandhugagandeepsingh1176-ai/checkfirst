// Supported UI languages: English + 15 Indian languages (scheduled languages of India).
// Shared by the app (i18n.ts), the build (hreflang + sitemap) and the translation generator.
export interface LangInfo { code: string; name: string; english: string; bcp47: string; rtl?: boolean }

export const LANGS: LangInfo[] = [
  { code: 'en', name: 'English', english: 'English', bcp47: 'en-IN' },
  { code: 'hi', name: 'हिन्दी', english: 'Hindi', bcp47: 'hi-IN' },
  { code: 'bn', name: 'বাংলা', english: 'Bengali', bcp47: 'bn-IN' },
  { code: 'te', name: 'తెలుగు', english: 'Telugu', bcp47: 'te-IN' },
  { code: 'mr', name: 'मराठी', english: 'Marathi', bcp47: 'mr-IN' },
  { code: 'ta', name: 'தமிழ்', english: 'Tamil', bcp47: 'ta-IN' },
  { code: 'ur', name: 'اردو', english: 'Urdu', bcp47: 'ur-IN', rtl: true },
  { code: 'gu', name: 'ગુજરાતી', english: 'Gujarati', bcp47: 'gu-IN' },
  { code: 'kn', name: 'ಕನ್ನಡ', english: 'Kannada', bcp47: 'kn-IN' },
  { code: 'ml', name: 'മലയാളം', english: 'Malayalam', bcp47: 'ml-IN' },
  { code: 'or', name: 'ଓଡ଼ିଆ', english: 'Odia', bcp47: 'or-IN' },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', english: 'Punjabi (Gurmukhi)', bcp47: 'pa-IN' },
  { code: 'as', name: 'অসমীয়া', english: 'Assamese', bcp47: 'as-IN' },
  { code: 'ne', name: 'नेपाली', english: 'Nepali', bcp47: 'ne-IN' },
  { code: 'kok', name: 'कोंकणी', english: 'Konkani (Devanagari)', bcp47: 'kok-IN' },
  { code: 'mai', name: 'मैथिली', english: 'Maithili', bcp47: 'mai-IN' },
];

export const LANG_CODES = LANGS.map((l) => l.code);
export const langInfo = (code: string) => LANGS.find((l) => l.code === code) ?? LANGS[0];
