#!/usr/bin/env node
/**
 * Generate fresh Vercel Environment Variables for Goon Shooter's hardened Admin & Session auth.
 * Usage: node scripts/generate-admin-secrets.js "YourStrongNewPassword" [adminUsername]
 * (Run locally; never commit the printed output!)
 */
"use strict";

const crypto = require("crypto");

const password = process.argv[2] || "";
const username = (process.argv[3] || "admin").trim();

if (password.length < 10) {
  console.error("Usage: node scripts/generate-admin-secrets.js \"<min-10-char-password>\" [adminUsername]");
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString("hex");
const hash = crypto.pbkdf2Sync(password, Buffer.from(salt, "hex"), 100000, 32, "sha256").toString("hex");
const sessionSecret = crypto.randomBytes(32).toString("hex");
const adminSessionSecret = crypto.randomBytes(32).toString("hex");

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const raw = crypto.randomBytes(20);
let bits = 0, value = 0, totpSecret = "";
for (let i = 0; i < raw.length; i++) {
  value = (value << 8) | raw[i];
  bits += 8;
  while (bits >= 5) {
    totpSecret += BASE32[(value >>> (bits - 5)) & 31];
    bits -= 5;
  }
}
if (bits > 0) totpSecret += BASE32[(value << (5 - bits)) & 31];

const uri = `otpauth://totp/${encodeURIComponent("Goon Shooter Admin:" + username)}?secret=${totpSecret}&issuer=${encodeURIComponent("Goon Shooter Admin")}&digits=6&period=30`;

console.log("\n=== Paste these into Vercel Project Settings -> Environment Variables ===\n");
console.log(`ADMIN_USERNAME=${username}`);
console.log(`ADMIN_PASSWORD_SALT=${salt}`);
console.log(`ADMIN_PASSWORD_HASH=${hash}`);
console.log(`ADMIN_SESSION_SECRET=${adminSessionSecret}`);
console.log(`SESSION_SECRET=${sessionSecret}`);
console.log(`\n# Optional: lock 2FA via env var (or enable it interactively inside Admin Panel -> Account)`);
console.log(`# ADMIN_TOTP_SECRET=${totpSecret}`);
console.log(`# Authenticator App URI: ${uri}\n`);
