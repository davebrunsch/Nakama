export type UserRole = 'PARENT' | 'CHILD';

export interface SafeUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  avatarColor: string;
}

export type TabId = 'library' | 'scanner' | 'loans' | 'shopping' | 'family';
