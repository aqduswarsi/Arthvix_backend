const crypto = require("crypto");
const encryptBankValue = (value) => {
  if (!value) return "";

  const key = Buffer.from(process.env.BANK_ENCRYPTION_KEY, "hex");

  if (key.length !== 32) {
    throw new Error("BANK_ENCRYPTION_KEY must be a 64-character hex key");
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final()
  ]);

  const authTag = cipher.getAuthTag();

  return [
    iv.toString("hex"),
    authTag.toString("hex"),
    encrypted.toString("hex")
  ].join(":");
};


const decryptBankValue = (encryptedValue) => {
  if (!encryptedValue) return "";

  const key = Buffer.from(process.env.BANK_ENCRYPTION_KEY, "hex");

  if (key.length !== 32) {
    throw new Error("BANK_ENCRYPTION_KEY must be a 64-character hex key");
  }

  const [ivHex, authTagHex, encryptedHex] = encryptedValue.split(":");

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivHex, "hex")
  );

  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, "hex")),
    decipher.final()
  ]);

  return decrypted.toString("utf8");
};
module.exports = { encryptBankValue, decryptBankValue };
