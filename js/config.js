// App configuration. Fill these after creating the Supabase project (Settings > API).
// The anon key is meant to be public; data is protected by row-level security.
// Leave SUPABASE_URL empty to run in DEMO mode (data kept in this browser only).

export const SUPABASE_URL = 'https://ttjluprxeoxssgispjlm.supabase.co';        // e.g. 'https://abcd1234.supabase.co'
export const SUPABASE_ANON_KEY = 'sb_publishable_6u6wHLw5o0Mo0RaOjMk3zw_DrqolX2A';   // the "anon public" key
export const VAPID_PUBLIC_KEY = '';    // from `npx web-push generate-vapid-keys` (public key only)

// There is no sign-up in the app. Accounts are created in the Supabase dashboard (Authentication > Users > Add user),
// and "Allow new users to sign up" stays off in Authentication > Sign In / Providers.

export const DEMO = !SUPABASE_URL;
export const APP_VERSION = '0.2.11';
