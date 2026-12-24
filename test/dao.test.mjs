import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { Web3 } from 'web3';

const devRPC = process.env.DAO_TEST_RPC;
if (!devRPC) throw new Error('Запустите тесты через файл «Запустить тесты.cmd» или задайте DAO_TEST_RPC.');

function artifact(name) {
  if (name !== 'ClassroomDAO') throw new Error('Неизвестный контракт');
  return JSON.parse(readFileSync(new URL('./ClassroomDAO.json', import.meta.url), 'utf8'));
}

async function assertNetwork(client, expected) {
  if (await client.eth.getChainId() !== expected) throw new Error('Ожидалась локальная тестовая сеть Geth.');
}

// Geth can briefly return -32000 while indexing a newly mined receipt.
class LocalProvider extends Web3.providers.HttpProvider {
  async request(payload, ...args) {
    for (let attempt = 0; ; attempt++) {
      const response = await super.request(payload, ...args);
      if (payload.method !== 'eth_getTransactionReceipt' || attempt >= 25 ||
          response.error?.message !== 'transaction indexing is in progress') return response;
      await sleep(200);
    }
  }
}

const web3 = new Web3(new LocalProvider(devRPC));
web3.eth.transactionReceiptPollingInterval = 180;
let faucet;
let first;
let second;
let third;
let newcomer;
let outsider;

before(async () => {
  await assertNetwork(web3, 1337n);
  [faucet] = await web3.eth.getAccounts();
  [first, second, third, newcomer, outsider] = Array.from({ length: 5 }, () => {
    const account = web3.eth.accounts.create();
    web3.eth.accounts.wallet.add(account);
    return account.address;
  });
  for (const address of [first, second, third, newcomer, outsider]) {
    await web3.eth.sendTransaction({ from: faucet, to: address, value: web3.utils.toWei('1', 'ether') });
  }
});

async function deploy(name, args = []) {
  const { abi, bytecode } = artifact(name);
  const contract = new web3.eth.Contract(abi);
  const tx = contract.deploy({ data: bytecode, arguments: args });
  const gas = await tx.estimateGas({ from: first });
  return tx.send({ from: first, gas: gas * 12n / 10n });
}

async function action(method, from) {
  const gas = await method.estimateGas({ from });
  return method.send({ from, gas: gas * 12n / 10n });
}

async function deadline(seconds = 90) {
  return (await web3.eth.getBlock('latest')).timestamp + BigInt(seconds);
}

test('Голосование: участники, повторный голос и подсчёт', async () => {
  const dao = await deploy('ClassroomDAO', [[first, second, third], [50, 30, 20]]);
  assert.equal(await dao.methods.weightOf(first).call(), 50n);
  assert.equal(await dao.methods.totalWeight().call(), 100n);
  await action(dao.methods.propose('Выбор проекта', ['A', 'B', 'C'], await deadline()), first);
  await assert.rejects(dao.methods.finalize(0).estimateGas({ from: first }));
  await assert.rejects(dao.methods.vote(0, 0).estimateGas({ from: outsider }));
  await action(dao.methods.vote(0, 0), first);
  await assert.rejects(dao.methods.vote(0, 1).estimateGas({ from: first }));
  await action(dao.methods.vote(0, 1), second);
  await action(dao.methods.vote(0, 1), third);
  const p = await dao.methods.getProposal(0).call();
  assert.deepEqual(p.totals, [50n, 50n, 0n]);
  assert.equal(p.finalized, true);
  assert.equal((await dao.methods.result(0).call()).winningOptions, 3n);
});

test('Передача голосов: 50% недостаточно, больше 50% одобрено', async () => {
  const dao = await deploy('ClassroomDAO', [[first, second, third], [50, 30, 20]]);
  await action(dao.methods.propose('Снимок состава', ['A', 'B'], await deadline()), first);
  await action(dao.methods.proposeTransfer(newcomer, 15, await deadline()), first);
  await action(dao.methods.vote(1, 0), first);
  await action(dao.methods.vote(1, 1), second);
  await action(dao.methods.vote(1, 1), third);
  assert.equal(await dao.methods.weightOf(newcomer).call(), 0n);
  assert.equal((await dao.methods.getProposal(1).call()).transferred, false);
  await action(dao.methods.proposeTransfer(newcomer, 15, await deadline()), first);
  await action(dao.methods.vote(2, 0), first);
  await action(dao.methods.vote(2, 0), second);
  await action(dao.methods.vote(2, 1), third);
  assert.equal(await dao.methods.weightOf(newcomer).call(), 15n);
  assert.equal(await dao.methods.weightOf(first).call(), 35n);
  assert.equal(await dao.methods.memberCount().call(), 4n);
  await assert.rejects(dao.methods.vote(0, 0).estimateGas({ from: newcomer }));
  await action(dao.methods.vote(0, 0), first);
  assert.equal((await dao.methods.getProposal(0).call()).totals[0], 50n);
});

test('Завершение голосования по сроку', async () => {
  const dao = await deploy('ClassroomDAO', [[first, second], [50, 50]]);
  const end = await deadline(8);
  await action(dao.methods.propose('Срок голосования', ['За', 'Против'], end), first);
  await action(dao.methods.vote(0, 0), first);
  while (Math.floor(Date.now() / 1000) <= end) {
    await sleep(600);
  }
  await web3.eth.sendTransaction({ from: faucet, to: newcomer, value: 1n });
  const result = await dao.methods.result(0).call();
  assert.equal(result.ended, true);
  assert.equal(result.winningOptions, 0n);
  await assert.rejects(dao.methods.vote(0, 1).estimateGas({ from: second }));
  await action(dao.methods.finalize(0), outsider);
  assert.equal((await dao.methods.getProposal(0).call()).finalized, true);
});

test('Приём после деплоя, кворум и полная передача с сохранением прежнего веса', async () => {
  await assert.rejects(deploy('ClassroomDAO', [[first, second], [51, 49]]));
  const dao = await deploy('ClassroomDAO', [[first, second], [50, 50]]);
  const m = dao.methods;
  const end = await deadline();
  await action(m.propose('До', ['A', 'B'], end), first);
  await action(m.proposeAdmission(newcomer, end), first);
  await assert.rejects(m.proposeTransfer(outsider, 1, end).estimateGas({ from: second }));
  for (const who of [first, second]) await action(m.vote(1, 0), who);
  assert.equal(await m.weightOf(newcomer).call(), 10n);
  assert.equal(await m.weightOf(first).call(), 50n);
  assert.equal(await m.snapshotTotal(0).call(), 100n);
  assert.equal(await m.votingWeight(0, newcomer).call(), 0n);
  await assert.rejects(m.vote(0, 0).estimateGas({ from: newcomer }));
  await assert.rejects(m.proposeAdmission(newcomer, end).estimateGas({ from: first }));
  await action(m.proposeAdmission(outsider, end), newcomer);
  for (const who of [newcomer, first, second]) await action(m.vote(2, 0), who);
  assert.equal(await m.weightOf(outsider).call(), 10n);
  assert.equal(await m.totalWeight().call(), 120n);
  await action(m.proposeTransfer(third, 50, end), first);
  for (const who of [first, second, newcomer, outsider]) await action(m.vote(3, 0), who);
  assert.equal(await m.memberCount().call(), 4n);
  assert.equal(await m.weightOf(first).call(), 0n);
  assert.equal(await m.weightOf(third).call(), 50n);
  for (const who of [first, second]) await action(m.vote(0, 0), who);
  assert.equal((await m.getProposal(0).call()).totals[0], 100n);
  assert.equal((await m.result(0).call()).winningOptions, 1n);
});
