// Only expose the public version to client code. Keep server configuration
// and release file validation in their own modules.
import { version } from "../../package.json";

export const releaseLine = version.split(".").slice(0, 2).join(".");
export const versionLabel =
  releaseLine + (version.includes("-") ? " · DEV" : "");
export const sourceAgent =
  "EMIMAP/" + releaseLine + " (+https://github.com/YuanYcc/EMIMAP)";
