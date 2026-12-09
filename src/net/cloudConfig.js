/**
 * Global Echo Bot Leaderboard — Supabase Configuration.
 *
 * To enable the shared Global Leaderboard on GitHub Pages:
 * 1. Create a free project at https://supabase.com
 * 2. Run supabase_setup.sql in Supabase -> SQL Editor
 * 3. Copy your Project URL and Publishable (anon) Key from Project Settings -> API
 * 4. Paste them below and push to GitHub!
 *
 * (Note: The Supabase anon/publishable key is designed to be public in browser apps
 *  and is protected by the Row-Level Security policies in supabase_setup.sql.)
 */
export const CLOUD_CONFIG = {
  SUPABASE_URL: '',      // e.g. 'https://xxxxxxxxxxxx.supabase.co'
  SUPABASE_ANON_KEY: '', // e.g. 'sb_publishable_...' or 'eyJhbGci...'
  TABLE: 'echo_bots',
};
