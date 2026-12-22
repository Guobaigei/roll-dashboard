import "server-only";

import {
  findRollUserById,
  findRollUserByIdentity,
  toSafeRollUser,
  updateRollUserAccount,
} from "@/lib/db/roll-users";
import type { SafeRollUser } from "@/lib/db/types";

export const findOperatorUserById = findRollUserById;

export async function findOperatorUserByPhone(phone: string) {
  return findRollUserByIdentity("phone", phone);
}

export const updateOperatorUser = updateRollUserAccount;
export const toSafeUser = toSafeRollUser;
export type SafeOperatorUser = SafeRollUser;
