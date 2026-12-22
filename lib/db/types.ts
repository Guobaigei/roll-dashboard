import type {
  AuthClientType,
  IdentityType,
  RollUserRole,
  RollUserStatus,
} from "@/lib/auth/identifier";

export type UserIdentityRow = {
  id: string;
  user_id: string;
  type: IdentityType;
  identifier: string;
  verified_at: string | null;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
};

export type UserRecruiterBindingRow = {
  id: string;
  user_id: string;
  platform: string;
  username: string;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
};

export type RollUserAccount = {
  id: string;
  display_name: string;
  status: RollUserStatus;
  role: RollUserRole;
  password_hash: string | null;
  created_at: string;
  updated_at: string;
  identities: UserIdentityRow[];
  recruiter_bindings: UserRecruiterBindingRow[];
  /** Convenience projections derived from identities / bindings for existing operator paths. */
  phone: string | null;
  email: string | null;
  boss_platform: string | null;
  boss_username: string | null;
};

/** Backwards-compatible alias for existing operator modules. */
export type OperatorUserRow = RollUserAccount;

export type SafeRollUser = {
  id: string;
  displayName: string;
  role: RollUserRole;
  status: RollUserStatus;
  phone: string | null;
  maskedPhone: string | null;
  email: string | null;
  maskedEmail: string | null;
  bossPlatform: string | null;
  bossUsername: string | null;
  createdAt: string;
};

export type OperatorUserClientTokenRow = {
  id: string;
  user_id: string;
  client_token_ciphertext: string;
  client_token_fingerprint: string;
  client_token_label: string | null;
  created_at: string;
  updated_at: string;
};

export type AuthSessionRow = {
  id: string;
  user_id: string;
  family_id: string;
  client_type: AuthClientType;
  client_id: string;
  device_name: string | null;
  last_used_at: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
};

export type InvitationSummary = {
  id: string;
  codePrefix: string;
  role: RollUserRole;
  boundPhone: string | null;
  boundEmail: string | null;
  note: string | null;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
};
