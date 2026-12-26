// Ordered, editable PRD logic text. Indentation creates its three visible levels.
globalThis.parseLogicRules = function parseLogicRules(text) {
  const groups = [];
  let currentGroup = null;
  let currentRule = null;

  for (const source of text.split(/\r?\n/)) {
    const line = source.trim();
    if (!line) continue;
    const group = line.match(
      /^(?:[一二三四五六七八九十]+、|第[一二三四五六七八九十]+[章节部分])\s*(.*)$/u,
    );
    const rule = line.match(/^(\d+)\s*[、.．]\s*(.*)$/u);
    const detail = line.match(/^(\d+)\.(\d+)\s*[、.．]?\s*(.*)$/u);
    if (group) {
      currentGroup = { title: group[1], rules: [] };
      groups.push(currentGroup);
      currentRule = null;
    } else if (detail && currentGroup) {
      currentRule?.details.push(detail[3]);
    } else if (rule && currentGroup) {
      currentRule = { text: rule[2], details: [] };
      currentGroup.rules.push(currentRule);
    } else {
      currentGroup ??= { title: '', rules: [] };
      if (groups.length === 0) groups.push(currentGroup);
      if (currentRule) currentRule.details.push(line);
      else currentGroup.rules.push({ text: line, details: [] });
    }
  }
  return groups;
};
