import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.REACT_APP_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.REACT_APP_SUPABASE_ANON_KEY;

// Guard: validate env vars before creating client
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('[Supabase] Missing required environment variables:', {
    hasUrl: !!SUPABASE_URL,
    hasKey: !!SUPABASE_ANON_KEY,
    urlPrefix: SUPABASE_URL?.slice(0, 30) || 'undefined',
    keyPrefix: SUPABASE_ANON_KEY?.slice(0, 10) || 'undefined',
    nodeEnv: process.env.NODE_ENV,
    reactAppEnv: process.env.REACT_APP ? 'present' : 'missing'
  });
}

const createDummyClient = () => ({
  auth: {
    onAuthStateChange: () => ({
      data: { subscription: { unsubscribe: () => {} } }
    }),
    getSession: () => Promise.resolve({ data: { session: null }, error: new Error('Supabase not configured: missing REACT_APP_SUPABASE_URL or REACT_APP_SUPABASE_ANON_KEY') }),
    getUser: () => Promise.resolve({ data: { user: null }, error: new Error('Supabase not configured: missing REACT_APP_SUPABASE_URL or REACT_APP_SUPABASE_ANON_KEY') }),
    signInWithPassword: () => Promise.resolve({ data: null, error: new Error('Supabase not configured') }),
    signUp: () => Promise.resolve({ data: null, error: new Error('Supabase not configured') }),
    signOut: () => Promise.resolve({ error: new Error('Supabase not configured') }),
    resetPasswordForEmail: () => Promise.resolve({ data: null, error: new Error('Supabase not configured') }),
    updateUser: () => Promise.resolve({ data: null, error: new Error('Supabase not configured') }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } })
  },
  from: () => ({
    select: () => Promise.reject(new Error('Supabase not configured: missing REACT_APP_SUPABASE_URL or REACT_APP_SUPABASE_ANON_KEY')),
    insert: () => Promise.reject(new Error('Supabase not configured')),
    update: () => Promise.reject(new Error('Supabase not configured')),
    delete: () => Promise.reject(new Error('Supabase not configured')),
    upsert: () => Promise.reject(new Error('Supabase not configured'))
  }),
  rpc: () => Promise.reject(new Error('Supabase not configured')),
  storage: {
    from: () => ({
      upload: () => Promise.reject(new Error('Supabase not configured')),
      download: () => Promise.reject(new Error('Supabase not configured')),
      remove: () => Promise.reject(new Error('Supabase not configured')),
      list: () => Promise.reject(new Error('Supabase not configured')),
      getPublicUrl: () => ({ data: { publicUrl: '' } })
    })
  }
});

const supabase = (SUPABASE_URL && SUPABASE_ANON_KEY)
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true
      }
    })
  : createDummyClient();

// Export URL and key for edge function calls
export const supabaseUrl = SUPABASE_URL;
export const supabaseKey = SUPABASE_ANON_KEY;
export { supabase };
export default supabase;