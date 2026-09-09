import { supabase } from '../api/supabase';

export const adminService = {
  /**
   * Fetch all users from the profiles table
   */
  async fetchUsers() {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching users:', error);
      throw error;
    }
    return data;
  },

  /**
   * Update a user's role
   * @param {string} userId
   * @param {string} role 'user' or 'admin'
   */
  async updateUserRole(userId, role) {
    const { data, error } = await supabase
      .from('profiles')
      .update({ role })
      .eq('id', userId)
      .select();

    if (error) {
      console.error('Error updating user role:', error);
      throw error;
    }
    return data;
  }
};
