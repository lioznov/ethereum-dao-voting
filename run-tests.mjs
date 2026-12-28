import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const host = "127.0.0.1";
const probe = createServer().listen(0, host);
await once(probe, "listening");
const { port } = probe.address();
await new Promise(resolve => probe.close(resolve));
const url = `http://${host}:${port}`;
const node = spawn("geth", ["--dev", "--http", "--http.addr", host, "--http.port", String(port),
    "--ipcdisable", "--verbosity", "2"], { stdio: "inherit" });
let error;
node.on("error", err => { error = err; });
let test;
function stop() {
    test?.kill();
    node.kill();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
        if (error) throw new Error("Cannot start geth. Check geth version and PATH.", { cause: error });
        if (node.exitCode !== null || node.signalCode) throw new Error("Geth stopped before the tests");
        try {
            const response = await fetch(url, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
                signal: AbortSignal.timeout(1000)
            });
            ready = (await response.json()).result === "0x539";
        } catch { /* Wait for the HTTP endpoint to start. */ }
        if (ready) break;
        await delay(150);
    }
    if (!ready) throw new Error("Geth dev did not start on chain 1337");
    test = spawn(process.execPath, ["--test", "dao.test.mjs"], {
        stdio: "inherit", env: { ...process.env, RPC_URL: url, CHAIN_ID: "1337", KEY_FILE: "" }
    });
    const [code] = await once(test, "exit");
    process.exitCode = code ?? 1;
} finally {
    node.kill();
}
