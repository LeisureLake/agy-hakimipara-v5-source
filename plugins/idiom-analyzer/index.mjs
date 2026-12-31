function help({triggerKeywords, dictionaryCount}) {
  const keys = Array.isArray(triggerKeywords) ? triggerKeywords : [];
  const unique = [...new Set(keys.map(s => String(s ?? '').trim()).filter(Boolean))].slice(0, 30);
  const examples = unique.length ? unique : ['查成语', '成语解析', '这个成语是什么意思'];
  const count = Number.isSafeInteger(dictionaryCount) && dictionaryCount >= 0 ? dictionaryCount : 30895;
  return [
    '📖 成语解析使用说明',
    '• 斜杠命令：/成语 自作多情',
    '• 白名单管理（主人）：/成语加白 @某人 或 QQ号、/成语移白 @某人 或 QQ号、/成语白名单',
    '• 自然语言触发词：' + examples.join(' / '),
    '• 离线词典：已内置 ' + count.toLocaleString('en-US') + ' 条成语',
    '• 白名单用户与主人默认走大模型输出口语化释义与现代样句（缺失时联网核实）；其余用户走 0-Token 本地词典 + 汉典补充秒回。',
  ].join('\n');
}

function plan({payload}) {
  if (!payload.word && payload.mode === 'slash') return {kind:'help', text:help(payload)};
  if (typeof payload.word !== 'string' || !payload.word.trim()) throw new Error('缺少成语');
  if (payload.useLlm === true) return {kind:'llm'};
  return {
    kind:'local',
    online:payload.enableOnlineLookup === true,
    forward:payload.packAsForward === true ? 'force' : 'never',
  };
}

function format({config, payload}) {
  const {word, entry, showDerivation = true, prefix = ''} = payload;
  if (typeof word !== 'string' || !word.trim()) throw new Error('缺少成语');
  const heading = String(prefix ?? '').trim();
  const lines = heading ? [heading] : [];
  if (entry == null) {
    lines.push('📖 未查到「' + word + '」的解析（本地词典与汉典在线均未收录）。');
  } else {
    if (entry.word !== word) throw new Error('词条与查询不一致');
    lines.push('📖 ' + word + (entry.pinyin ? '（' + entry.pinyin + '）' : ''));
    if (config.compact !== true) lines.push('', '【释义】');
    lines.push(entry.explanation || '暂无释义');
    if (config.compact !== true) {
      if (showDerivation && entry.derivation) lines.push('【出处】', entry.derivation);
      const example = entry.example
        ? String(entry.example).trim().replace(/[～~]/g, word).replace(/\s*[★◎]\s*/g, ' —— ')
        : '暂无例句';
      lines.push('【样句】', example);
    }
  }
  return {text:lines.join('\n')};
}

export default {
  id: 'idiom-analyzer',
  name: '成语解析',
  version: '1.0.0',
  api: 1,
  module: 'daily',
  capabilities: [],
  hostAccess: ['policy'],
  settings: [
    {key:'compact', type:'boolean', label:'简洁释义（词典回复仅显示标题与释义）', default:false},
  ],
  actions: {
    plan: {label:'查询方案', hidden:true, run:plan},
    format: {label:'词条排版', hidden:true, run:format},
  },
};
