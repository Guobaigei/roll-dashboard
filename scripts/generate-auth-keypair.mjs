#!/usr/bin/env node
import { generateKeyPairSync } from "node:crypto";

const { privateKey } = generateKeyPairSync("ed25519");
const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString().trim();
const escaped = pem.replaceAll("\n", "\\n");
const now = new Date();
const keyId = `roll-auth-${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

console.log(`AUTH_JWT_KEY_ID=${keyId}`);
console.log(`AUTH_JWT_PRIVATE_KEY_PEM="${escaped}"`);
