"use strict";
const { createApp, lanAddresses } = require("./app");
const { loadConfig } = require("./config");

async function main() {
  const config = loadConfig();
  const { app, ctx } = createApp(config);
  await ctx.ready;
  const server = app.listen(config.PORT, config.HOST, () => {
    console.log(`PharmaChain backend listening on http://${config.HOST}:${config.PORT}`);
    console.log(`  Local:   http://localhost:${config.PORT}`);
    for (const ip of lanAddresses()) console.log(`  Network: http://${ip}:${config.PORT}`);
    console.log(`  RPC: ${config.RPC_URL}   contract: ${ctx.chain.contractAddress() || "(none - run the seed script)"}`);
  });
  server.on("error", (e) => {
    console.error("Server error:", e.message);
    process.exit(1);
  });
  const timer = setInterval(() => {
    ctx.reconcile().catch((e) => console.error("[reconcile]", e.message));
  }, config.RECONCILE_INTERVAL_MS);
  timer.unref();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
