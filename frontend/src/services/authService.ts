import { apiClient } from './apiClient';
import type { AuthResponse, User } from '@/types';

export const authService = {
  async register(full_name: string, email: string, password: string): Promise<AuthResponse> {
    const { data } = await apiClient.post<AuthResponse>('/api/auth/register', { full_name, email, password });
    return data;
  },

  async login(email: string, password: string): Promise<AuthResponse> {
    const { data } = await apiClient.post<AuthResponse>('/api/auth/login', { email, password });
    return data;
  },

  async logout(): Promise<void> {
    await apiClient.post('/api/auth/logout');
  },

  async me(): Promise<User> {
    const { data } = await apiClient.get<User>('/api/auth/me');
    return data;
  },

  async updateProfile(full_name: string): Promise<User> {
    const { data } = await apiClient.put<User>('/api/auth/profile', { full_name });
    return data;
  },

  async changePassword(current_password: string, new_password: string): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>('/api/auth/change-password', {
      current_password,
      new_password,
    });
    return data;
  },

  async forgotPassword(email: string): Promise<{ message: string; dev_reset_token?: string | null }> {
    const { data } = await apiClient.post<{ message: string; dev_reset_token?: string | null }>(
      '/api/auth/forgot-password',
      { email }
    );
    return data;
  },

  async resetPassword(token: string, new_password: string): Promise<{ message: string }> {
    const { data } = await apiClient.post<{ message: string }>('/api/auth/reset-password', {
      token,
      new_password,
    });
    return data;
  },
};
