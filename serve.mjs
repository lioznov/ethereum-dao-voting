import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const routes = new Map([
    ["/", ["dao.html", "text/html; charset=utf-8"]],
    ["/wallet.js", ["wallet.js", "text/javascript; charset=utf-8"]],
    ["/web3.js", ["node_modules/web3/dist/web3.min.js", "text/javascript; charset=utf-8"]],
    ["/LabDAO.sol", ["contracts/LabDAO.sol", "text/plain; charset=utf-8"]],
    ["/dao.json", ["build/LabDAO.json", "application/json"]]
]);

createServer(async (request, response) => {
    const route = routes.get(new URL(request.url, "http://localhost").pathname);
    if (request.method !== "GET" || !route) {
        response.writeHead(404).end();
        return;
    }
    try {
        const body = await readFile(new URL(route[0], import.meta.url));
        response.writeHead(200, { "Content-Type": route[1], "X-Content-Type-Options": "nosniff", "Cache-Control":"no-store", "X-Frame-Options":"DENY" });
        response.end(body);
    } catch {
        response.writeHead(404).end("Run npm ci and node lab.mjs compile first.");
    }
}).listen(8080, "127.0.0.1", () => console.log("http://127.0.0.1:8080/"));
