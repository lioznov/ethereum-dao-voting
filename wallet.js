const element = id => document.getElementById(id);
const status = message => { element("status").textContent = message; };
let account;
let web3;
let artifact;
let displayedPoll;

const zero = "0x" + "0".repeat(40);
const same = (a,b) => a?.toLowerCase() === b?.toLowerCase();
const short = a => a.slice(0,7) + "…" + a.slice(-5);
const selected = () => element("contract").value.trim();
let busy = false, revision = 0;
const ensure = (ok, message) => { if (!ok) throw new Error(message); };
const request = (method, params = []) => window.ethereum.request({method, params});
function link(label, path) {
    const a = document.createElement("a");
    a.href = "https://sepolia.etherscan.io/" + path;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = label;
    return a;
}
function clearBallot() {
    revision++;
    displayedPoll = undefined;
    element("ballot").hidden = element("execute").hidden = true;
    element("proposal").textContent = "";
}
function clearDAO() {
    clearBallot();
    element("args").value = "";
    for (const id of ["members","count","explorer"]) element(id).replaceChildren();
}
async function requireNetwork() {
    ensure(window.ethereum, "Откройте страницу в браузере с MetaMask.");
    ensure(BigInt(await request("eth_chainId")) === 11155111n, "Выберите Sepolia в MetaMask.");
}
async function signedAccount() {
    await requireNetwork();
    ensure(account && (await request("eth_accounts")).some(a => same(a,account)), "Подключите аккаунт MetaMask.");
    return account;
}
async function connect(method = "eth_requestAccounts") {
    ensure(window.ethereum, "Установите MetaMask и обновите страницу.");
    if (method === "eth_requestAccounts" && BigInt(await request("eth_chainId")) !== 11155111n)
        await request("wallet_switchEthereumChain", [{chainId:"0xaa36a7"}]);
    await requireNetwork();
    const accounts = await request(method);
    web3 = new Web3(window.ethereum);
    element("signer").replaceChildren(...accounts.map(a => new Option(a,a)));
    element("addresses").replaceChildren(...accounts.map(a => new Option(a,a)));
    account = accounts[0];
    clearDAO();
    ensure(account, "Подключите MetaMask.");
    await balances();
    if (selected()) await loadDAO();
    status("Кошелёк подключён. Проверьте адрес подписанта перед подтверждением.");
}
async function balances() {
    const rows = await Promise.all([...element("signer").options].map(async ({value:a}) => {
        const wei = await web3.eth.getBalance(a);
        const row = document.createElement("div");
        row.append(link(short(a),"address/"+a), " · ", web3.utils.fromWei(wei,"ether"), " Sepolia ETH", wei === 0n ? " — нет средств на газ" : "");
        return row;
    }));
    element("balances").replaceChildren(...rows);
    element("connection").textContent = "Подписывает: " + account;
}
async function getArtifact() {
    if (!artifact) {
        const response = await fetch("/dao.json");
        ensure(response.ok,"Сначала скомпилируйте контракт.");
        artifact = await response.json();
    }
    return artifact;
}
function address(a) {
    ensure(web3.utils.isAddress(a) && !same(a,zero), "Проверьте адрес: " + a);
    return a;
}
async function contract() {
    await requireNetwork();
    web3 ??= new Web3(window.ethereum);
    return new web3.eth.Contract((await getArtifact()).abi, address(selected()));
}
async function loadDAO(latest = false) {
    clearDAO();
    const version = revision;
    const dao = await contract();
    const addr = dao.options.address;
    const [members,count] = await Promise.all([dao.methods.members().call(),dao.methods.pollCount().call()]);
    const rows = await Promise.all(members.map(async a => {
        const row = document.createElement("div");
        row.append(link(a,"address/"+a), " · вес " + await dao.methods.weight(a).call(),same(a,account) ? " · вы" : "");
        return row;
    }));
    if (version !== revision) return;
    element("args").value = localStorage.getItem("lab8.args."+addr.toLowerCase()) || "";
    element("members").replaceChildren(...rows);
    element("explorer").replaceChildren(link("Контракт и операции ↗","address/"+addr+"#transactions")," · ",link("События ↗","address/"+addr+"#events"));
    element("count").textContent = "Всего голосований: " + count;
    element("setup").open = false;
    localStorage.setItem("lab8.sepolia",addr);
    if (count > 0n) {
        if (latest || BigInt(element("poll").value || 0) > count) element("poll").value = String(count);
        await showResults();
    }
}
function pollNumber() {
    const id = element("poll").value;
    if (!/^\d+$/.test(id) || BigInt(id) < 1n) throw new Error("Введите номер голосования.");
    return id;
}

async function showResults() {
    clearBallot();
    const dao = await contract();
    const id = pollNumber();
    const version = revision;
    const voter = account || zero;
    const [result, info, voted] = await Promise.all([dao.methods.results(id).call(), dao.methods.ballotInfo(id,voter).call(), dao.methods.hasVoted(id,voter).call()]);
    if (version !== revision || !same(selected(),dao.options.address) || pollNumber() !== id) return;
    const transfer = !same(info.source,zero);
    if (transfer) {
        const passed = result.tally[0] * 2n > result.eligibleWeight;
        const state = info.executed ? "Исполнено" : !result.closed ? "Идёт голосование" : passed ? "Одобрено" : "Отклонено";
        element("proposal").textContent = "Передача " + info.amount + " голосов · " + state + "\nОт: " + info.source + "\nКому: " + info.recipient;
        element("execute").hidden = !result.closed || !passed || info.executed;
    }
    const blocked = result.closed || voted || !info.votingWeight;
    const { options, tally, castWeight, eligibleWeight, closed, deadline } = result;
    const end = new Date(Number(deadline) * 1000).toLocaleString("ru-RU");
    element("summary").textContent = `${closed ? "Завершено" : "Открыто"} · ${castWeight} из ${eligibleWeight} голосов · до ${end}`;
    const now = account ? await dao.methods.weight(voter).call() : 0n;
    if (version !== revision) return;
    element("summary").textContent += " · Участие: " + Number(castWeight*10000n/eligibleWeight)/100 + "%";
    element("snapshot").textContent = account ? "Ваш вес при открытии: " + info.votingWeight + " · Сейчас: " + now + (voted ? " · Вы уже проголосовали" : !info.votingWeight ? " · Вас не было в составе при открытии" : "") : "Подключите кошелёк";
    element("options").replaceChildren(...options.map((option, index) => {
        const row = document.createElement("label");
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "option";
        radio.value = index;
        radio.disabled = blocked;
        if (transfer) option = index === 0 ? "За" : "Против";
        const share = castWeight ? Number(tally[index] * 10000n / castWeight) / 100 : 0;
        row.append(radio, document.createTextNode(`${option} · ${tally[index]} · ${share}%`));
        return row;
    }));
    displayedPoll = { address: dao.options.address, id, blocked };
    element("vote").disabled = blocked;
    element("ballot").hidden = false;
}

function historyRows() {
    return JSON.parse(localStorage.getItem("lab8.operations") || "[]");
}
function historyView() {
    element("history").replaceChildren(...historyRows().map(({label,hash,from,state}) => {
        const row = document.createElement("p");
        row.append(label + " · " + short(from) + " · " + state + " ",link(short(hash)+" ↗","tx/"+hash));
        return row;
    }));
}
function record(item) {
    const rows = historyRows().filter(r => r.hash !== item.hash);
    localStorage.setItem("lab8.operations",JSON.stringify([item,...rows].slice(0,100)));
    historyView();
}
async function send(label,tx) {
    const from = await signedAccount();
    ensure(same(from,tx.from),"Аккаунт изменился. Повторите действие.");
    ensure(await web3.eth.getBalance(from) > 0n,"Нет Sepolia ETH на газ.");
    await request("eth_estimateGas",[tx]);
    ensure(same(from,await signedAccount()),"Сменился аккаунт. Повторите действие.");
    await requireNetwork();
    status("Проверьте адрес и подтвердите операцию в MetaMask.");
    const hash = await request("eth_sendTransaction",[tx]);
    const item = {label,hash,from,state:"Отправлена"};
    record(item);
    element("status").replaceChildren("Ожидание блока · ", link("Открыть в Etherscan","tx/"+hash));
    for (let i=0;i<100;i++) {
        await requireNetwork();
        const receipt = await request("eth_getTransactionReceipt",[hash]);
        if (receipt) {
            const ok = BigInt(receipt.status) === 1n;
            item.state = ok ? "Блок " + BigInt(receipt.blockNumber) : "Отклонена";
            record(item);
            ensure(ok,"Транзакция отклонена. Подробности в журнале.");
            element("status").replaceChildren(label+" · подтверждено · ",link("Etherscan ↗","tx/"+hash));
            return receipt;
        }
        await new Promise(resolve => setTimeout(resolve,2400));
    }
    throw new Error("Ещё нет подтверждения. Проверьте Etherscan перед повтором.");
}
async function write(label,make,created = false) {
    const from = await signedAccount();
    const dao = await contract();
    const to = dao.options.address;
    const receipt = await send(label,{from,to,data:make(dao.methods).encodeABI()});
    if (created) {
        const sig = web3.utils.keccak256("PollCreated(uint256)");
        const event = receipt.logs.find(l => same(l.address,to) && l.topics[0] === sig);
        if (event) element("poll").value = String(BigInt(event.topics[1]));
    }
    if (same(selected(),to)) await loadDAO();
    await balances();
}
function handle(id,event,action) {
    element(id).addEventListener(event,async trigger => {
        trigger.preventDefault();
        if (busy) return;
        busy = true;
        const controls = [...document.querySelectorAll("button,input,textarea,select")].filter(c=>!c.disabled);
        status("Проверка данных…");
        const form = element(id);
        const data = form.tagName === "FORM" ? new FormData(form) : null;
        controls.forEach(c=>c.disabled=true);
        try {
            await action(data);
            if (element("status").textContent === "Проверка данных…") status("");
        } catch (error) {
            status(error.code === 4001 ? "Отменено в MetaMask." : error.shortMessage ?? error.message);
        } finally {
            controls.forEach(c=>c.disabled=false);
            element("vote").disabled = !displayedPoll || displayedPoll.blocked;
            busy = false;
        }
    });
}
function founderRow(a="",w=10) {
    const row = document.createElement("div");
    row.className = "founder";
    row.innerHTML = '<input aria-label="Адрес учредителя" list="addresses" placeholder="0x…"><input type="number" aria-label="Вес" min="1"><button title="Удалить учредителя">×</button>';
    row.children[0].value = a;
    row.children[1].value = w;
    row.lastChild.onclick = () => row.remove();
    element("founders").append(row);
}
function weight(value) {
    ensure(/^[1-9]\d*$/.test(value),"Вес должен быть целым положительным числом.");
    return BigInt(value);
}
function deadline(id) {
    const t = Math.floor(new Date(element(id).value).getTime()/1000);
    ensure(t > Date.now()/1000,"Выберите время в будущем.");
    return t;
}
handle("connect","click",()=>connect());
handle("choose","click",async()=>{
    ensure(window.ethereum,"Установите MetaMask.");
    await request("wallet_requestPermissions",[{eth_accounts:{}}]);
    await connect();
});
handle("signer","change",async()=>{
    account = element("signer").value;
    clearDAO();
    await balances();
    if (selected()) await loadDAO();
});
handle("add","click",()=>founderRow());
handle("fill","click",()=>{
    const list = [...element("signer").options];
    ensure(list.length>=2,"Выберите не менее двух аккаунтов в MetaMask.");
    const previous = [...element("founders").children].map(r=>r.children[1].value);
    element("founders").replaceChildren();
    list.forEach((o,i)=>founderRow(o.value,previous[i] ?? 10));
});
handle("deploy","click",async()=>{
    const from = await signedAccount();
    const rows = [...element("founders").children];
    const addresses = rows.map(r=>address(r.children[0].value.trim()));
    ensure(rows.length>=2 && new Set(addresses.map(a=>a.toLowerCase())).size===rows.length,"Нужны минимум два разных адреса без повторов.");
    const weights = rows.map(r=>weight(r.children[1].value));
    const {abi,bytecode} = await getArtifact();
    const data = new web3.eth.Contract(abi).deploy({data:bytecode,arguments:[addresses,weights]}).encodeABI();
    const receipt = await send("Создание DAO",{from,data});
    element("contract").value = address(receipt.contractAddress);
    localStorage.setItem("lab8.args."+receipt.contractAddress.toLowerCase(),data.slice(bytecode.length));
    element("poll").value = "1";
    await loadDAO();
    await balances();
});
handle("load","click",()=>loadDAO(true));
handle("refresh","click",()=>loadDAO());
function currentPoll() {
    ensure(displayedPoll && same(displayedPoll.address,selected()) && displayedPoll.id === pollNumber(),"Обновите результаты.");
    return displayedPoll.id;
}
handle("ballot","submit",async data=>{
    const option = data.get("option");
    const id = currentPoll();
    ensure(option!==null && !displayedPoll.blocked,"Выберите доступный вариант.");
    await write("Голосование №"+id+" · вариант "+(Number(option)+1),m=>m.vote(id,option));
});
handle("create","submit",async()=>{
    const choices = element("choices").value.split("\n").map(x=>x.trim()).filter(Boolean);
    ensure(choices.length>=2,"Нужны минимум два варианта.");
    await write("Создание голосования",m=>m.createPoll(choices,deadline("deadline")),true);
});
handle("propose","submit",async()=>{
    const from = await signedAccount();
    const to = address(element("target").value.trim());
    const amount = weight(element("weight").value);
    const dao = await contract();
    ensure(await dao.methods.weight(to).call() === 0n,"Получатель уже состоит в DAO.");
    ensure(await dao.methods.weight(from).call() >= amount,"Недостаточно голосов для передачи.");
    await write("Предложение о передаче",m=>m.proposeTransfer(to,amount,deadline("until")),true);
});
handle("execute","click",async()=>{
    const id = currentPoll();
    await write("Передача по решению №"+id,m=>m.executeTransfer(id));
});
handle("transfer","submit",async()=>{
    const from = await signedAccount();
    const to = address(element("recipient").value.trim());
    const value = BigInt(web3.utils.toWei(element("amount").value,"ether"));
    ensure(value>0n,"Введите положительную сумму.");
    await send("Перевод Sepolia ETH",{from,to,value:web3.utils.toHex(value)});
    await balances();
});
element("contract").addEventListener("input",clearDAO);
element("poll").addEventListener("input",clearBallot);
element("contract").value = localStorage.getItem("lab8.sepolia") || "";
[50,30,20].forEach(w=>founderRow("",w));
for (const id of ["deadline","until"]) {
    const end = new Date(Date.now()+3600000);
    element(id).value = new Date(end.getTime()-end.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
historyView();
if (window.ethereum?.on) {
    window.ethereum.on("accountsChanged",()=>{
        clearDAO();
        if (!busy) {
            account = undefined;
            element("connection").textContent = "";
            element("balances").replaceChildren();
            connect("eth_accounts").catch(e=>status(e.message));
        }
        else status("Аккаунты изменились. После подтверждения переподключите MetaMask.");
    });
    window.ethereum.on("chainChanged",()=>{
        clearDAO();
        account = undefined;
        element("signer").replaceChildren();
        element("balances").replaceChildren();
        element("connection").textContent = "";
        status("Сеть изменилась. Подключите MetaMask.");
    });
}
