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

  const fetchEntitlement = async (checkMounted) => {
    try {
      const { data, error } = await authService.getMyEntitlement();
      if (!error && data && checkMounted()) {
        setEntitlement(data);
      }
    } catch (e) {
      console.error("Error fetching entitlement:", e);
    }
  };

  const loadUserData = async (userId, checkMounted) => {
    try {
      const { supabase } = await import('../api/supabase');
      const { data: profileData } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();
      if (checkMounted()) {
        setProfile(profileData);
      }
      await fetchEntitlement(checkMounted);
    } catch (e) {
      console.error("Error fetching profile:", e);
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
        await loadUserData(data.session.user.id, () => isMounted);
      }

      if (isMounted) {
        setLoading(false);
      }
    });

    // Subscribe to auth state changes without awaiting Supabase queries inside the lock callback
    const { data: listener } = authService.onAuthStateChange((event, newSession) => {
      if (!isMounted) return;
      setSession(newSession);
      setUser(newSession?.user || null);

      if (!newSession?.user) {
        setProfile(null);
        setEntitlement(null);
        return;
      }

      if (event !== 'INITIAL_SESSION') {
        setTimeout(() => {
          if (isMounted) {
            loadUserData(newSession.user.id, () => isMounted);
          }
        }, 0);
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
