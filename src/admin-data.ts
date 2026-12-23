import type { User } from './model';

export type AdminOverview = {
  users: number;
  decks: number;
  groups: number;
  learners: number;
  workouts: number;
  remainingMs: number;
};

export type AdminUser = User & {
  id: string;
  self: boolean;
  registeredAt: number | null;
  provider: 'password' | 'google';
  verified: boolean;
  decks: number;
  sessions: number;
};

export type AdminUsers = { users: AdminUser[]; hasMore: boolean };
