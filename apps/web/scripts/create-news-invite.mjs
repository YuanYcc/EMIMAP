import { randomBytes, createHash } from "node:crypto";
const code = randomBytes(32).toString("base64url");
console.log("仅私下发给获邀用户的新闻授权码");
console.log(code);
console.log("加入服务器 NEWS_AI_ALLOWLIST 的 SHA-256 值（多个以逗号分隔）");
console.log(createHash("sha256").update(code).digest("hex"));
