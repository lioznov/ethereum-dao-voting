import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import solc from 'solc';

const require = createRequire(import.meta.url);
const input = {
  language: 'Solidity',
  sources: { 'ClassroomDAO.sol': { content: readFileSync(new URL('../ClassroomDAO.sol', import.meta.url), 'utf8') } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'cancun',
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } }
  }
};
const result = JSON.parse(solc.compile(JSON.stringify(input), {
  import(path) {
    try { return { contents: readFileSync(require.resolve(path), 'utf8') }; }
    catch (error) { return { error: error.message }; }
  }
}));
for (const error of result.errors ?? []) console.error(error.formattedMessage);
if (result.errors?.some(error => error.severity === 'error')) process.exit(1);
const contract = result.contracts['ClassroomDAO.sol'].ClassroomDAO;
writeFileSync(new URL('../test/ClassroomDAO.json', import.meta.url), JSON.stringify({
  abi: contract.abi,
  bytecode: '0x' + contract.evm.bytecode.object,
  deployedBytecode: '0x' + contract.evm.deployedBytecode.object
}, null, 2) + '\n');
console.log('Контракт скомпилирован для локальных тестов.');
