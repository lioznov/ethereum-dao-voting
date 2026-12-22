const rpcURL = 'https://ethereum-sepolia-rpc.publicnode.com';
const sepoliaConfig = {
  chainId: 11155111,
  networkName: 'Sepolia',
  source: 'Публичный RPC',
  contract: '0xb1429338c26dae420d53e7da935915070127a064',
};

// ABI опубликованного контракта, полученный при компиляции ClassroomDAO.sol.
const abi = [{"inputs":[{"internalType":"address[]","name":"founders","type":"address[]"},{"internalType":"uint208[]","name":"allocations","type":"uint208[]"}],"stateMutability":"nonpayable","type":"constructor"},{"inputs":[],"name":"CheckpointUnorderedInsertion","type":"error"},{"anonymous":false,"inputs":[{"indexed":true,"internalType":"uint256","name":"id","type":"uint256"}],"name":"Finalized","type":"event"},{"anonymous":false,"inputs":[{"indexed":true,"internalType":"uint256","name":"id","type":"uint256"},{"indexed":false,"internalType":"uint64","name":"deadline","type":"uint64"},{"indexed":false,"internalType":"bool","name":"isTransfer","type":"bool"}],"name":"Opened","type":"event"},{"anonymous":false,"inputs":[{"indexed":true,"internalType":"uint256","name":"id","type":"uint256"},{"indexed":true,"internalType":"address","name":"voter","type":"address"},{"indexed":false,"internalType":"uint256","name":"option","type":"uint256"},{"indexed":false,"internalType":"uint208","name":"weight","type":"uint208"}],"name":"Voted","type":"event"},{"anonymous":false,"inputs":[{"indexed":true,"internalType":"address","name":"donor","type":"address"},{"indexed":true,"internalType":"address","name":"newcomer","type":"address"},{"indexed":false,"internalType":"uint208","name":"amount","type":"uint208"}],"name":"WeightTransferred","type":"event"},{"inputs":[{"internalType":"uint256","name":"id","type":"uint256"}],"name":"finalize","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[{"internalType":"uint256","name":"id","type":"uint256"}],"name":"getProposal","outputs":[{"components":[{"internalType":"string","name":"title","type":"string"},{"internalType":"string[]","name":"options","type":"string[]"},{"internalType":"uint208[]","name":"totals","type":"uint208[]"},{"internalType":"uint48","name":"snapshot","type":"uint48"},{"internalType":"uint64","name":"deadline","type":"uint64"},{"internalType":"uint256","name":"eligible","type":"uint256"},{"internalType":"uint256","name":"ballots","type":"uint256"},{"internalType":"address","name":"donor","type":"address"},{"internalType":"address","name":"newcomer","type":"address"},{"internalType":"uint208","name":"transferAmount","type":"uint208"},{"internalType":"bool","name":"finalized","type":"bool"},{"internalType":"bool","name":"transferred","type":"bool"}],"internalType":"struct ClassroomDAO.Proposal","name":"","type":"tuple"}],"stateMutability":"view","type":"function"},{"inputs":[],"name":"memberCount","outputs":[{"internalType":"uint256","name":"","type":"uint256"}],"stateMutability":"view","type":"function"},{"inputs":[],"name":"pendingTransfer","outputs":[{"internalType":"uint256","name":"","type":"uint256"}],"stateMutability":"view","type":"function"},{"inputs":[],"name":"proposalCount","outputs":[{"internalType":"uint256","name":"","type":"uint256"}],"stateMutability":"view","type":"function"},{"inputs":[{"internalType":"string","name":"title","type":"string"},{"internalType":"string[]","name":"options","type":"string[]"},{"internalType":"uint64","name":"deadline","type":"uint64"}],"name":"propose","outputs":[{"internalType":"uint256","name":"id","type":"uint256"}],"stateMutability":"nonpayable","type":"function"},{"inputs":[{"internalType":"address","name":"newcomer","type":"address"},{"internalType":"uint208","name":"amount","type":"uint208"},{"internalType":"uint64","name":"deadline","type":"uint64"}],"name":"proposeTransfer","outputs":[{"internalType":"uint256","name":"id","type":"uint256"}],"stateMutability":"nonpayable","type":"function"},{"inputs":[{"internalType":"uint256","name":"id","type":"uint256"}],"name":"result","outputs":[{"internalType":"bool","name":"ended","type":"bool"},{"internalType":"uint256","name":"winningOptions","type":"uint256"}],"stateMutability":"view","type":"function"},{"inputs":[],"name":"totalWeight","outputs":[{"internalType":"uint208","name":"","type":"uint208"}],"stateMutability":"view","type":"function"},{"inputs":[{"internalType":"uint256","name":"id","type":"uint256"},{"internalType":"uint256","name":"option","type":"uint256"}],"name":"vote","outputs":[],"stateMutability":"nonpayable","type":"function"},{"inputs":[{"internalType":"uint256","name":"","type":"uint256"},{"internalType":"address","name":"","type":"address"}],"name":"voted","outputs":[{"internalType":"bool","name":"","type":"bool"}],"stateMutability":"view","type":"function"},{"inputs":[{"internalType":"address","name":"member","type":"address"}],"name":"weightOf","outputs":[{"internalType":"uint208","name":"","type":"uint208"}],"stateMutability":"view","type":"function"}];

async function startServer() {
  const { createServer } = await import('node:http');
  const { readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const port = Number(process.env.ETH_DAO_PORT || 18783);
  const localURL = 'http://127.0.0.1:' + port;
  const assets = new Map([
    ['/', ['index.html', 'text/html']],
    ['/index.html', ['index.html', 'text/html']],
    ['/style.css', ['style.css', 'text/css']],
    ['/app.js', ['app.js', 'text/javascript']],
  ]);
  const readMethods = new Set([
    'eth_chainId', 'eth_blockNumber', 'eth_getCode', 'eth_call', 'eth_getBalance',
    'eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_getBlockByNumber',
  ]);

  function reply(res, status, contentType, data) {
    res.writeHead(status, { 'Content-Type': contentType + '; charset=utf-8' });
    res.end(data);
  }

  createServer(async (req, res) => {
    try {
      const path = new URL(req.url, localURL).pathname;
      if (req.method === 'POST' && path === '/rpc') {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 32_000) {
            return reply(res, 413, 'text/plain', 'RPC request too large');
          }
        }
        let payload;
        try {
          payload = JSON.parse(body);
        } catch {
          return reply(res, 400, 'text/plain', 'Invalid JSON');
        }
        if (!readMethods.has(payload?.method)) {
          return reply(res, 403, 'text/plain', 'Read-only endpoint');
        }
        const upstream = await fetch(rpcURL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15_000),
        });
        return reply(res, upstream.status, 'application/json', await upstream.text());
      }
      if (req.method === 'GET') {
        if (path === '/config') return reply(res, 200, 'application/json', JSON.stringify(sepoliaConfig));
        if (path === '/abi.json') return reply(res, 200, 'application/json', JSON.stringify({ abi }));
        const asset = assets.get(path);
        if (asset) {
          const [name, contentType] = asset;
          return reply(res, 200, contentType, await readFile(join(__dirname, name)));
        }
      }
      return reply(res, 404, 'text/plain', 'Not found');
    } catch (error) {
      return reply(res, 502, 'text/plain', error.message);
    }
  }).listen(port, '127.0.0.1', () => console.log('Голосования DAO: ' + localURL));
}

if (typeof document === 'undefined') {
  startServer().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
} else {
  const byId = id => document.getElementById(id);
  const openedAsFile = location.protocol === 'file:';
  const config = openedAsFile ? Promise.resolve(sepoliaConfig) : awaitConfig();
  const rpc = new Web3(openedAsFile ? rpcURL : location.origin + '/rpc');
  let account;
  let dao;
  let chainId;
  let daoABI;

  async function awaitConfig() {
    const response = await fetch('/config');
    if (!response.ok) throw new Error('Конфигурация недоступна');
    return response.json();
  }

  function notice(message) {
    byId('feedback').textContent = message;
  }

  async function guarded(button, task) {
    button.disabled = true;
    try {
      await task();
    } catch (error) {
      notice(error.message);
    } finally {
      button.disabled = false;
    }
  }

  function normalizeAddress(value) {
    const text = value.trim();
    if (!rpc.utils.isAddress(text) || /^0x0{40}$/i.test(text)) throw new Error('Введите корректный Ethereum-адрес.');
    return rpc.utils.toChecksumAddress(text);
  }

  async function connect() {
    if (!window.ethereum) {
      const message = openedAsFile
      throw new Error(message);
    }
    const settings = await config;
    const wanted = '0x' + settings.chainId.toString(16);
    if (await window.ethereum.request({ method: 'eth_chainId' }) !== wanted) {
      try {
        await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: wanted }] });
      } catch (error) {
        if (error.code !== 4902 || !settings.walletRPC) throw error;
        await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [{
          chainId: wanted,
          chainName: settings.networkName + ' MO41',
          nativeCurrency: { name: 'Test Ether', symbol: settings.chainId === 1337 ? 'ETH' : 'EphETH', decimals: 18 },
          rpcUrls: [settings.walletRPC]
        }] });
      }
    }
    // MetaMask показывает запрос на подключение и возвращает адрес выбранного аккаунта.
    [account] = await window.ethereum.request({ method: 'eth_requestAccounts' });
    byId('wallet').textContent = account.slice(0, 8) + '…' + account.slice(-4);
    notice('Кошелёк подключён.');
    if (dao) await refresh();
  }

  async function walletSend(fields) {
    if (!account) await connect();
    const actual = await window.ethereum.request({ method: 'eth_chainId' });
    if (BigInt(actual) !== chainId) throw new Error('Переключите MetaMask на сеть из заголовка.');
    // MetaMask запрашивает подтверждение, подписывает транзакцию и отправляет её в сеть.
    const hash = await window.ethereum.request({
      method: 'eth_sendTransaction', params: [{ from: account, ...fields }]
    });
    notice('Отправлено: ' + hash);
    for (let attempt = 0; attempt < 36; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      // По RPC проверяем квитанцию, чтобы узнать, попала ли транзакция в блок.
      const receipt = await rpc.eth.getTransactionReceipt(hash).catch(error => {
        if (/transaction not found/i.test(error.message)) return undefined;
        throw new Error('Квитанция пока недоступна. Идентификатор: ' + hash, { cause: error });
      });
      if (!receipt) continue;
      if (receipt.status !== 1n) throw new Error('Транзакция завершилась с ошибкой: ' + hash);
      return receipt;
    }
    throw new Error('Ожидание блока. Идентификатор: ' + hash);
  }

  function operationButton(label, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => guarded(button, action));
    return button;
  }

  function appendText(parent, tag, text) {
    const element = document.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  }

  // Передаём выбранное действие контракту и после подтверждения обновляем страницу.
  async function daoSend(method) {
    const receipt = await walletSend({ to: dao.options.address, data: method.encodeABI() });
    notice('Подтверждена в блоке ' + receipt.blockNumber + ': ' + receipt.transactionHash);
    await refresh();
  }

  // Читаем из контракта участников, вес адреса и результаты голосований.
  async function refresh() {
    const [count, members, weight] = await Promise.all([
      dao.methods.proposalCount().call(), dao.methods.memberCount().call(),
      account ? dao.methods.weightOf(account).call() : 0n
    ]);
    byId('dao-state').textContent = `Участников: ${members}. Голосований: ${count}.` +
      (account ? ` Ваш текущий вес: ${weight}.` : '');
    byId('add-proposal').hidden = weight === 0n;
    byId('add-transfer').hidden = weight === 0n;
    const proposals = byId('proposals');
    proposals.replaceChildren();
    if (!count) appendText(proposals, 'p', 'Голосований пока нет.');
    for (let id = count; id > 0n;) {
      id--;
      const [proposal, result, alreadyVoted] = await Promise.all([
        dao.methods.getProposal(id).call(), dao.methods.result(id).call(),
        account ? dao.methods.voted(id, account).call() : false
      ]);
      const card = document.createElement('article');
      const proposalId = id;
      appendText(card, 'h2', proposal.title);
      const date = new Date(Number(proposal.deadline) * 1000).toLocaleString('ru-RU');
      const status = result.ended ? 'Завершено' : 'Открыто до ' + date;
      appendText(card, 'p', `${status}. Проголосовали ${proposal.ballots} из ${proposal.eligible}.`);
      const list = document.createElement('ul');
      proposal.options.forEach((text, option) => {
        const row = document.createElement('li');
        appendText(row, 'span', text);
        const total = proposal.totals.reduce((sum, votes) => sum + votes, 0n);
        const share = total ? (proposal.totals[option] * 1000n / total) : 0n;
        appendText(row, 'strong', `${proposal.totals[option]} (${Number(share) / 10}%)`);
        if (result.ended && (result.winningOptions & (1n << BigInt(option)))) row.classList.add('winning');
        if (!result.ended && !alreadyVoted && weight > 0n) {
          row.append(operationButton('Голосовать', () => daoSend(dao.methods.vote(proposalId, option))));
        }
        list.append(row);
      });
      card.append(list);
      if (result.ended && !proposal.finalized && account) {
        card.append(operationButton('Зафиксировать итог', () => daoSend(dao.methods.finalize(proposalId))));
      }
      if (proposal.transferAmount) appendText(card, 'p',
        `Передача ${proposal.transferAmount} голосов. ${proposal.transferred ? 'Одобрена и выполнена.' : 'Требуется более 50% общего веса.'}`);
      proposals.append(card);
    }
  }

  function submit(formId, task) {
    const form = byId(formId);
    form.addEventListener('submit', event => {
      event.preventDefault();
      guarded(form.querySelector('button[type=submit]'), () => task(new FormData(form)));
    });
  }

  byId('wallet').addEventListener('click', event => guarded(event.currentTarget, connect));
  submit('open', async () => {
    const address = normalizeAddress(byId('address').value);
    if (await rpc.eth.getCode(address) === '0x') throw new Error('По адресу нет контракта.');
    dao = new rpc.eth.Contract(daoABI, address);
    await refresh();
  });
  const endTime = form => Math.floor(new Date(form.get('deadline')).getTime() / 1000);
  submit('propose', form => daoSend(dao.methods.propose(
    form.get('title').trim(), form.get('options').split('\n').map(option => option.trim()).filter(Boolean), endTime(form)
  )));
  submit('weights', form => daoSend(dao.methods.proposeTransfer(
    normalizeAddress(form.get('newcomer')), form.get('amount'), endTime(form)
  )));
  (async function start() {
    const settings = await config;
    chainId = await rpc.eth.getChainId();
    if (chainId !== BigInt(settings.chainId)) {
      throw new Error('Сервер RPC подключён не к выбранной тестовой сети.');
    }
    byId('network').textContent = `${settings.networkName} · ${settings.source}`;
    daoABI = openedAsFile ? abi : (await (await fetch('/abi.json')).json()).abi;
    const params = new URL(location.href).searchParams;
    const address = params.get('dao') || settings.contract;
    if (address) {
      byId('address').value = address;
      byId('open').requestSubmit();
    }
  })().catch(error => notice(error.message));
}
