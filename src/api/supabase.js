import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

// Guard: validate env vars before creating client
if (!supabaseUrl || !supabaseAnonKey) {
  console.error('[Supabase] Missing required environment variables:', {
    hasUrl: !!supabaseUrl,
    hasKey: !!supabaseAnonKey,
    urlPrefix: supabaseUrl?.slice(0, 30) || 'undefined',
    keyPrefix: supabaseAnonKey?.slice(0, 10) || 'undefined',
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

const supabase = (supabaseUrl && supabaseAnonKey)
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true
      }
    })
  : createDummyClient();

export { supabase };
export default supabase;