import { useEffect, useState } from 'react';
import { authService } from '../services/authService';

/**
 * Custom hook for authentication state management
 * @returns {{session: Object|null, user: Object|null, loading: boolean}}
 */
export function useAuth() {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    // Get initial session
    authService.getSession().then(async ({ data }) => {
      if (!isMounted) return;
      setSession(data.session || null);
      setUser(data.session?.user || null);
      
      if (data.session?.user) {
        try {
          const { supabase } = await import('../api/supabase');
          const { data: profileData } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', data.session.user.id)
            .single();
          setProfile(profileData);
        } catch (e) {
          console.error("Error fetching profile:", e);
        }
      }
      
      setLoading(false);
    });

    // Subscribe to auth state changes
    const { data: listener } = authService.onAuthStateChange(async (_, newSession) => {
      setSession(newSession);
      setUser(newSession?.user || null);
      
      if (newSession?.user) {
        try {
          const { supabase } = await import('../api/supabase');
          const { data: profileData } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', newSession.user.id)
            .single();
          setProfile(profileData);
        } catch (e) {
          console.error("Error fetching profile:", e);
        }
      } else {
        setProfile(null);
      }
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  return { session, user, profile, loading };
}

export default useAuth;
