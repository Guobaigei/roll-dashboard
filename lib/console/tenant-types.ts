import type { ReplyAuthorityAuthScope } from "@/lib/auth/reply-authority-exchange";
import type { BrandSyncRunSlice, ReplyPolicyResponse, Tenant } from "@/lib/reply-authority/types";

export type ConsoleTenantAccessFlags = {
  canWrite: boolean;
  canSyncBrand: boolean;
  canReadBrandSync: boolean;
  canReadReplyPolicy: boolean;
  canWriteReplyPolicy: boolean;
  canValidateReplyPolicy: boolean;
};

export type ConsoleAccessibleTenant = Tenant & {
  access: ConsoleTenantAccessFlags;
};

export type ConsoleTenantListResponse = {
  tenants: ConsoleAccessibleTenant[];
  grantedTenantCount: number;
  effectiveScopes: ReplyAuthorityAuthScope[];
  missingReadScope: boolean;
  unavailableTenantIds: string[];
};

export type ConsoleTenantDetailResponse = {
  tenant: Tenant;
  access: ConsoleTenantAccessFlags;
  canWrite: boolean;
  canSyncBrand: boolean;
};

export type ConsoleBrandSyncResponse = ConsoleTenantDetailResponse & {
  run: BrandSyncRunSlice;
};

export type ConsoleTenantReplyPolicyResponse = ReplyPolicyResponse & {
  tenant: Tenant;
  access: ConsoleTenantAccessFlags;
  canWrite: boolean;
  canValidate: boolean;
};
