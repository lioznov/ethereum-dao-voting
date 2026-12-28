import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import solc from "solc";
import { TransactionNotFound, Web3 } from "web3";

const names = ["LabDAO"];

export function compile() {
    const sources = Object.fromEntries(names.map(name => [
        name + ".sol", { content: readFileSync(new URL("contracts/" + name + ".sol", import.meta.url), "utf8") }
    ]));
    const input = { language: "Solidity", sources, settings: {
        evmVersion: "cancun", optimizer: { enabled: true, runs: 200 },
        outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } }
    }};
    const output = JSON.parse(solc.compile(JSON.stringify(input)));
    const errors = (output.errors ?? []).filter(item => item.severity === "error");
    if (errors.length) throw new Error(errors.map(item => item.formattedMessage).join("\n"));
    return Object.fromEntries(names.map(name => {
        const contract = output.contracts[name + ".sol"][name];
        return [name, { abi: contract.abi, bytecode: "0x" + contract.evm.bytecode.object }];
    }));
}

export const rpc = new Web3(process.env.RPC_URL ?? "http://127.0.0.1:8545");
export const jsonify = object => JSON.stringify(object, (_, value) => typeof value === "bigint" ? value.toString() : value, 2);
export const units = amount => BigInt(rpc.utils.toWei(amount, "ether"));
export const artifacts = () => Object.fromEntries(names.map(name => [
    name, JSON.parse(readFileSync(new URL("build/" + name + ".json", import.meta.url), "utf8"))
]));

export async function chainId() {
    const chain = await rpc.eth.getChainId();
    const expected = BigInt(process.env.CHAIN_ID ?? 1337);
    if (![1337n, 31337n, 11155111n].includes(chain) || chain !== expected) {
        throw new Error(`Expected test chain ${expected}, received ${chain}`);
    }
    return chain;
}

export async function send(tx, account) {
    const chain = await chainId();
    const from = account?.address ?? (await rpc.eth.getAccounts())[0];
    if (!from) throw new Error("Set KEY_FILE to a dedicated test key.");
    const request = { ...tx, from };
    const gas = (await rpc.eth.estimateGas(request)) * 120n / 100n;
    let hash;
    if (account) {
        const [gasPrice, nonce] = await Promise.all([
            rpc.eth.getGasPrice(), rpc.eth.getTransactionCount(from, "pending")
        ]);
        const signed = await account.signTransaction({ ...request, gas, gasPrice, nonce, chainId: chain });
        hash = await rpc.requestManager.send({ method: "eth_sendRawTransaction", params: [signed.rawTransaction] });
    } else {
        const transaction = Object.fromEntries(Object.entries({ ...request, gas }).map(([key, value]) => [
            key, typeof value === "bigint" ? rpc.utils.toHex(value) : value
        ]));
        hash = await rpc.requestManager.send({ method: "eth_sendTransaction", params: [transaction] });
    }
    const interval = chain === 11155111n ? 1000 : 200;
    const timeout = Date.now() + 120_000;
    while (Date.now() < timeout) {
        try {
            const receipt = await rpc.eth.getTransactionReceipt(hash);
            if (receipt && receipt.status !== 1n) throw new Error("Transaction reverted: " + hash);
            if (receipt) return receipt;
        } catch (error) {
            // The indexer can lag just after Geth seals a new block.
            if (!error.message.includes("transaction indexing is in progress") && !(error instanceof TransactionNotFound)) throw error;
        }
        await delay(interval);
    }
    throw new Error("Receipt timed out: " + hash);
}

export function deployed(artifact, address) {
    return new rpc.eth.Contract(artifact.abi, address);
}

export function deploy(artifact, args = [], account) {
    const payload = deployed(artifact).deploy({ data: artifact.bytecode, arguments: args });
    return send({ data: payload.encodeABI() }, account);
}

export function write(address, method, account) {
    return send({ to: address, data: method.encodeABI() }, account);
}

export async function details(hash) {
    const receipt = await rpc.eth.getTransactionReceipt(hash);
    const [tx, block] = await Promise.all([
        rpc.eth.getTransaction(hash), rpc.eth.getBlock(receipt.blockHash)
    ]);
    const result = {
        chainId: await rpc.eth.getChainId(), transaction: hash, status: receipt.status,
        from: tx.from, to: tx.to, valueWei: tx.value, contract: receipt.contractAddress,
        gasUsed: receipt.gasUsed, blockNumber: block.number, blockHash: block.hash,
        blockTime: new Date(Number(block.timestamp) * 1000).toISOString()
    };
    if (result.chainId === 11155111n) {
        const explorer = "https://sepolia.etherscan.io";
        result.explorer = {
            transaction: explorer + "/tx/" + hash,
            block: explorer + "/block/" + block.number,
            contract: receipt.contractAddress ? explorer + "/address/" + receipt.contractAddress : undefined
        };
    }
    return result;
}

async function main([cmd, ...args]) {
    if (cmd === "compile") {
        mkdirSync(new URL("build/", import.meta.url), { recursive: true });
        for (const [name, contract] of Object.entries(compile())) {
            writeFileSync(new URL("build/" + name + ".json", import.meta.url), jsonify(contract));
            console.log(`${name} compiled with solc ${solc.version()}`);
        }
        return;
    }
    if (cmd === "address") {
        const key = rpc.eth.accounts.create();
        writeFileSync(args[0], key.privateKey, { flag: "wx", mode: 0o600 });
        console.log(key.address);
        return;
    }
    if (cmd === "inspect") {
        console.log(jsonify(await details(args[0])));
        return;
    }
    const account = process.env.KEY_FILE
        ? rpc.eth.accounts.privateKeyToAccount(readFileSync(process.env.KEY_FILE, "utf8").trim())
        : undefined;
    let receipt;
    if (cmd === "transfer") {
        receipt = await send({ to: args[0], value: units(args[1]) }, account);
    } else {
        const { LabDAO } = artifacts();
        const [address, value, ...extra] = args;
        switch (cmd) {
            case "deploy-dao": receipt = await deploy(LabDAO, [address.split(","), value.split(",")], account); break;
            case "dao-poll": receipt = await write(address, deployed(LabDAO, address).methods.createPoll(extra, value), account); break;
            case "dao-vote": receipt = await write(address, deployed(LabDAO, address).methods.vote(value, extra[0]), account); break;
            case "dao-propose": receipt = await write(address, deployed(LabDAO, address).methods.proposeTransfer(value, ...extra), account); break;
            case "dao-execute": receipt = await write(address, deployed(LabDAO, address).methods.executeTransfer(value), account); break;
            case "dao-results": console.log(jsonify(await deployed(LabDAO, address).methods.results(value).call())); return;
            default: throw new Error("Use compile, address, inspect, transfer, deploy-hello, get, set, deploy-token, balance, token-transfer deploy-dao, dao-poll, dao-vote, dao-propose, dao-execute or dao-results.");
        }
    }
    console.log(jsonify(await details(receipt.transactionHash)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main(process.argv.slice(2)).catch(error => {
        console.error(basename(process.argv[1]) + ": " + error.message);
        process.exitCode = 1;
    });
}
