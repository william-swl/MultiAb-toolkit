import { createInstance } from 'i18next';
import type { SequenceNumberingIssue } from './sequence-request';

const en = {
  language: 'Language / 语言',
  editorLanguage: 'Language',
  moleculeName: 'Molecule name',
  moleculeNamePlaceholder: 'Optional name',
  title: 'Start from sequences',
  instructions: 'Enter one row per chain copy. All chains form one molecule.',
  useExample: 'Use Faricimab example',
  useExampleHint: 'Replace the chain list with the four Faricimab reference chains',
  upload: 'Upload FASTA',
  uploadHint: 'Replaces the chain list with the file’s records.',
  uploadError: 'Could not read the FASTA file.',
  moleculeChains: 'Molecule chains',
  chainName: 'Chain {{number}} name',
  sequence: 'Amino-acid sequence',
  chainSequence: 'Chain {{number}} sequence',
  sequencePlaceholder: 'Paste a protein sequence',
  remove: 'Remove',
  removeChain: 'Remove chain {{number}}',
  keepChain: 'Keep at least one chain',
  removeHint: 'Remove chain {{number}} from this import',
  addChain: 'Add chain',
  addHint: 'Add a row for another chain copy',
  limit: 'This import supports up to {{number}} chains',
  service: 'Sequence service ({{endpoint}})',
  serviceUrl: 'Sequence service URL',
  serviceHint: 'Annotate sends these sequences to the service above. If the request succeeds, the editor uses this service for numbering refreshes.',
  preview: 'Annotation preview',
  heading: 'Review the inferred format',
  count: 'Each input row represents one chain copy.',
  numberingDamagedDomain: 'Some domain numbering is unavailable. Damaged domain record: ID {{id}}.',
  numberingConflictingDomain: 'Some domain numbering is unavailable. Conflicting records: ID {{id}}.',
  numberingDamagedEntry: 'Some domain numbering is unavailable. Damaged record at position {{position}}.',
  numberingUnreadableList: 'The sequence service returned unreadable domain annotations.',
  symmetric: 'One unpaired Fc chain was detected. If this is a symmetric half-molecule, duplicate all input chains.',
  heterodimer: 'This Fc chain has a heterodimerization signature. Add the complementary Fc chain and annotate again.',
  assemble: 'Assemble symmetric Fc ({{input}} → {{output}} chains)',
  assemblyMismatch_one: 'The sequence service returned {{count}} chain. Expected {{expected}} chains after assembly.',
  assemblyMismatch_other: 'The sequence service returned {{count}} chains. Expected {{expected}} chains after assembly.',
  inferredFormat: 'Inferred antibody format',
  cancel: 'Cancel',
  cancelHint: 'Close the import without changing the canvas',
  annotate: 'Annotate sequences',
  working: 'Working…',
  annotateHint: 'Send the entered chains to the sequence service',
  load: 'Load into Editor',
  loadHint: 'Load the reviewed result into the canvas',
  invalidAbml: 'The sequence service returned invalid AbML. The Editor has not changed.',
  timeout: 'The sequence service timed out. Try again.',
  unreachable: 'Could not reach the sequence service. Check that it is running and allows this site.',
  annotationError: 'Sequence annotation failed.',
};

const zh = {
  language: 'Language / 语言',
  editorLanguage: '语言',
  moleculeName: '分子名称',
  moleculeNamePlaceholder: '可选名称',
  title: '从序列开始',
  instructions: '每行输入一个链副本。所有输入链组成一个分子。',
  useExample: '使用 Faricimab 示例',
  useExampleHint: '用 Faricimab 的四条参考链替换当前链列表',
  upload: '上传 FASTA',
  uploadHint: '用文件中的记录替换链列表。',
  uploadError: '无法读取 FASTA 文件。',
  moleculeChains: '分子链列表',
  chainName: '第 {{number}} 条链的名称',
  sequence: '氨基酸序列',
  chainSequence: '第 {{number}} 条链的序列',
  sequencePlaceholder: '粘贴蛋白质序列',
  remove: '移除',
  removeChain: '移除第 {{number}} 条链',
  keepChain: '至少保留一条链',
  removeHint: '从本次导入中移除第 {{number}} 条链',
  addChain: '添加链',
  addHint: '添加一行以输入另一个链副本',
  limit: '每次最多可导入 {{number}} 条链',
  service: '序列服务（{{endpoint}}）',
  serviceUrl: '序列服务地址',
  serviceHint: '注释会将这些序列发送到上方所示的服务。请求成功后，编辑器将使用该服务刷新编号。',
  preview: '注释预览',
  heading: '复核推断构型',
  count: '每行输入代表一个链副本。',
  numberingDamagedDomain: '部分域编号不可用。域记录损坏（ID {{id}}）。',
  numberingConflictingDomain: '部分域编号不可用。域记录冲突（ID {{id}}）。',
  numberingDamagedEntry: '部分域编号不可用。第 {{position}} 条记录损坏。',
  numberingUnreadableList: '无法读取序列服务返回的域编号列表。',
  symmetric: '检测到一条未配对的 Fc 链。若输入是对称半分子，可将所有输入链复制一份。',
  heterodimer: '这条 Fc 链具有异源二聚化特征。请补充互补 Fc 链后重新注释。',
  assemble: '组装对称 Fc（{{input}} → {{output}} 条链）',
  assemblyMismatch_one: '序列服务返回了 {{count}} 条链。组装后应有 {{expected}} 条链。',
  assemblyMismatch_other: '序列服务返回了 {{count}} 条链。组装后应有 {{expected}} 条链。',
  inferredFormat: '推断的抗体构型',
  cancel: '取消',
  cancelHint: '关闭导入弹窗并保留当前画布',
  annotate: '注释序列',
  working: '处理中…',
  annotateHint: '将输入的链发送到序列服务',
  load: '载入编辑器',
  loadHint: '将复核后的结果载入画布',
  invalidAbml: '序列服务返回了无效的 AbML，当前画布保持原样。',
  timeout: '序列服务请求超时，请重试。',
  unreachable: '无法连接序列服务。请检查服务是否正在运行并允许本站访问。',
  annotationError: '序列注释失败。',
} satisfies Record<keyof typeof en, string>;

const resources = { en: { translation: en }, zh: { translation: zh } };
const i18n = createInstance();
void i18n.init({ lng: 'en', fallbackLng: 'en', resources, initAsync: false, interpolation: { escapeValue: false } });

export type SequenceImportLanguage = keyof typeof resources;
export interface LanguagePreference {
  language: SequenceImportLanguage;
  onLanguageChange: (language: SequenceImportLanguage) => void;
}
const languageKey = 'multiab.sequence-import-language.v1';

export function loadSequenceImportLanguage(): SequenceImportLanguage {
  try { return localStorage.getItem(languageKey) === 'zh' ? 'zh' : 'en'; }
  catch { return 'en'; }
}

export function rememberSequenceImportLanguage(language: SequenceImportLanguage): void {
  try { localStorage.setItem(languageKey, language); }
  catch { console.warn('Could not save the sequence import language.'); }
}

export function sequenceImportText(language: SequenceImportLanguage) {
  const t = i18n.getFixedT(language);
  return (key: keyof typeof en | 'assemblyMismatch', options: Record<string, string | number> = {}) => t(key, options);
}

export function domainNumberingMessages(language: SequenceImportLanguage, issues: readonly SequenceNumberingIssue[] = []): string[] {
  const t = sequenceImportText(language);
  return issues.map(issue => {
    switch (issue.kind) {
      case 'damaged-domain': return t('numberingDamagedDomain', { id: issue.id });
      case 'conflicting-domain': return t('numberingConflictingDomain', { id: issue.id });
      case 'damaged-entry': return t('numberingDamagedEntry', { position: issue.position });
      case 'unreadable-list': return t('numberingUnreadableList');
    }
  });
}
