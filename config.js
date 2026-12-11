/* Supabase connection for the optional sign-in / cross-device sync.

   `anonKey` here is the PUBLISHABLE key: it is designed to be public and is
   safe in page source, because Row Level Security on the `my_work` table
   only ever returns a signed-in user's own row. Never put the secret key
   (sb_secret_…) in this file. */
window.SC_CONFIG = {
  url: 'https://axmvpxbkwzkmxgvbiwgz.supabase.co',
  anonKey: 'sb_publishable_vvg2ChQGK1MQEU7iureIrw_a72NGegu',
};
