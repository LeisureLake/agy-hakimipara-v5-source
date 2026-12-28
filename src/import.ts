import { snapshot } from './snapshot.js';
const source = process.argv[2];
if (!source) throw Error('请指定已停服的 4.9.10 数据目录');
console.log(snapshot(source, '.data/preview'));
