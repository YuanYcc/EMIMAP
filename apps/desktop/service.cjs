// Dedicated Node-mode child. Never start outside a running desktop session.
if (
  !process.connected ||
  process.env.EMIMAP_DESKTOP !== "1" ||
  !process.env.EMIMAP_DESKTOP_TOKEN
)
  process.exit(64);
let exiting = false;
function stop() {
  if (exiting) return;
  exiting = true;
  setTimeout(() => process.exit(0), 2500).unref();
  process.emit("SIGTERM", "SIGTERM");
}
process.on("disconnect", stop);
process.on("message", (msg) => {
  if (msg === "stop") stop();
});
require("./runtime/start.cjs");
