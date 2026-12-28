import assert from "node:assert/strict";
import { before, test } from "node:test";
import { artifacts, chainId, deploy, deployed, rpc, send, units, write } from "./lab.mjs";

let contract, founders, newcomer, another;
const signer = index => founders[index];
const change = (method, account = signer(0)) => write(contract.options.address, method, account);
const results = id => contract.methods.results(id).call();
const rejectsWith = (action, reason) => assert.rejects(action, error => (error.cause?.message ?? error.message).includes("execution reverted: " + reason));
const deadline = async (seconds = 600) => (await rpc.eth.getBlock("latest")).timestamp + BigInt(seconds);

before(async () => {
    assert.notEqual(await chainId(), 11155111n, "Run the automated suite on a local chain");
    founders = Array.from({ length: 3 }, () => rpc.eth.accounts.create());
    newcomer = rpc.eth.accounts.create();
    another = rpc.eth.accounts.create();
    for (const { address } of [...founders, newcomer]) await send({ to: address, value: units("2") });
    const artifact = artifacts().LabDAO;
    const receipt = await deploy(artifact, [founders.map(account => account.address), [50, 30, 20]]);
    contract = deployed(artifact, receipt.contractAddress);
    console.log("DAO " + receipt.contractAddress + " | deploy block " + receipt.blockNumber);
});

test("initial weights, one ballot per founder, weighted tally and early closing", async () => {
    assert.deepEqual(await Promise.all(founders.map(account => contract.methods.weight(account.address).call())), [50n, 30n, 20n]);
    assert.equal(await contract.methods.totalWeight().call(), 100n);
    await change(contract.methods.createPoll(["A", "B", "C"], await deadline()));
    await rejectsWith(change(contract.methods.vote(1, 4)), "Invalid option");
    await rejectsWith(change(contract.methods.vote(1, 0), newcomer), "Ineligible or already voted");
    await change(contract.methods.vote(1, 0));
    await rejectsWith(change(contract.methods.vote(1, 1)), "Ineligible or already voted");
    assert.equal((await results(1)).closed, false);
    await change(contract.methods.vote(1, 1), signer(1));
    await change(contract.methods.vote(1, 1), signer(2));
    const result = await results(1);
    assert.equal(result.closed, true);
    assert.deepEqual(result.tally, [50n, 50n, 0n]);
    assert.equal(result.castWeight, 100n);
    assert.equal(result.eligibleWeight, 100n);
    console.log("Poll #1 closed after 3 ballots | A=50, B=50, C=0");
});

test("deadline closes voting and exposes the share of votes cast", async () => {
    // Start the deadline from wall time because Geth dev blocks are produced on demand.
    const expiry = Math.max(Number(await deadline(0)), Math.floor(Date.now() / 1000)) + 3;
    await change(contract.methods.createPoll(["A", "B"], expiry));
    await change(contract.methods.vote(2, 0));
    await new Promise(resolve => setTimeout(resolve, 1000 * Math.max(0, expiry + 1 - Date.now() / 1000)));
    await send({ to: newcomer.address, value: 1n }); // Advance the chain timestamp.
    const result = await results(2);
    assert.equal(result.closed, true);
    assert.deepEqual(result.tally, [50n, 0n]);
    assert.equal(result.castWeight, 50n);
    await rejectsWith(change(contract.methods.vote(2, 1), signer(1)), "Poll closed");
    console.log("Poll #2 closed at deadline | 50 of 100 eligible votes cast");
});

test("exactly half of total weight cannot authorize a transfer", async () => {
    await change(contract.methods.proposeTransfer(newcomer.address, 20, await deadline()));
    for (const [index, account] of founders.entries()) {
        await change(contract.methods.vote(3, index === 0 ? 0 : 1), account);
    }
    await rejectsWith(change(contract.methods.executeTransfer(3)), "No strict majority");
    assert.equal(await contract.methods.weight(newcomer.address).call(), 0n);
});

test("majority approves partial and full transfers while existing polls keep their snapshots", async () => {
    await change(contract.methods.createPoll(["A", "B"], await deadline()));
    await change(contract.methods.proposeTransfer(newcomer.address, 20, await deadline()));
    await rejectsWith(change(contract.methods.executeTransfer(5)), "Transfer unavailable");
    for (const account of founders) await change(contract.methods.vote(5, 0), account);
    await change(contract.methods.executeTransfer(5));
    await rejectsWith(change(contract.methods.executeTransfer(5)), "Transfer unavailable");
    assert.equal(await contract.methods.weight(signer(0).address).call(), 30n);
    assert.equal(await contract.methods.weight(newcomer.address).call(), 20n);
    const old = await contract.methods.ballotInfo(4, signer(0).address).call();
    assert.equal(old.votingWeight, 50n);
    assert.equal((await contract.methods.ballotInfo(4, newcomer.address).call()).votingWeight, 0n);
    assert.equal((await contract.methods.ballotInfo(5, newcomer.address).call()).executed, true);
    assert.equal((await contract.methods.members().call()).length, 4);
    await change(contract.methods.vote(4, 0));
    await rejectsWith(change(contract.methods.vote(4, 0), newcomer), "Ineligible or already voted");
    assert.deepEqual((await results(4)).tally, [50n, 0n]);

    await change(contract.methods.proposeTransfer(another.address, 30, await deadline()));
    assert.equal((await contract.methods.ballotInfo(6, newcomer.address).call()).votingWeight, 20n);
    assert.equal((await contract.methods.ballotInfo(6, signer(0).address).call()).votingWeight, 30n);
    for (const account of [...founders, newcomer]) await change(contract.methods.vote(6, 0), account);
    await change(contract.methods.executeTransfer(6));
    assert.equal(await contract.methods.weight(signer(0).address).call(), 0n);
    assert.equal(await contract.methods.weight(another.address).call(), 30n);
    await rejectsWith(change(contract.methods.createPoll(["A", "B"], await deadline())), "Invalid proposer or deadline");
    const members = await contract.methods.members().call();
    assert.equal(members.length, 4);
    assert.ok(!members.includes(signer(0).address));
    assert.ok(members.includes(another.address));
    await change(contract.methods.createPoll(["A", "B"], await deadline()), signer(1));
    for (const account of [signer(1), signer(2), newcomer]) await change(contract.methods.vote(7, 0), account);
    assert.equal((await results(7)).closed, false);
    console.log("Transfers: 20 votes, then remaining 30 | snapshots retained");
});
