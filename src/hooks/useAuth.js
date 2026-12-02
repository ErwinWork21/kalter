import { useEffect, useState } from 'react';
import { authService } from '../services/authService';

/**
 * Custom hook for authentication state management
 * @returns {{session: Object|null, user: Object|null, profile: Object|null, entitlement: Object|null, loading: boolean}}
 */
export function useAuth() {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [entitlement, setEntitlement] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchEntitlement = async (userId) => {
    try {
      const { data, error } = await authService.getMyEntitlement();
      if (!error && data) {
        setEntitlement(data);
      }
    } catch (e) {
      console.error("Error fetching entitlement:", e);
    }
  };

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
          // Fetch entitlement
          await fetchEntitlement(data.session.user.id);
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
          // Fetch entitlement
          await fetchEntitlement(newSession.user.id);
        } catch (e) {
          console.error("Error fetching profile:", e);
        }
      } else {
        setProfile(null);
        setEntitlement(null);
      }
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  return { session, user, profile, entitlement, loading };
}

export default useAuth;
