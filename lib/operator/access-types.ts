import type { Tenant } from "@/lib/reply-authority/types";

export type SavedClientToken = {
  id: string;
  clientTokenLabel: string | null;
  fingerprint: string;
  createdAt: string;
};

export type ClientTokenInfo = SavedClientToken & {
  status: "valid" | "invalid" | "unavailable";
  clientId: string | null;
  scopes: string[];
  tenants: Pick<Tenant, "tenantId" | "displayName">[];
  message: string | null;
};

export type TokenSource = {
  tokenId: string;
  label: string | null;
  fingerprint: string;
};

export type TokenWarning = TokenSource & { message: string };

export type AccessibleTenant = Tenant & {
  source: TokenSource;
  access: {
    canWrite: boolean;
    canReadBrandSync: boolean;
    canReadReplyPolicy: boolean;
    canWriteReplyPolicy: boolean;
    canValidateReplyPolicy: boolean;
  };
};

export type TenantListResponse = {
  tenants: AccessibleTenant[];
  warnings: TokenWarning[];
  tokenCount: number;
};
