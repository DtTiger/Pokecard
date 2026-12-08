function detectUiLanguage(supported){
  try {
    const saved = localStorage.getItem('archive-lang');
    if (supported(saved)) return saved;
  } catch {}
  const locales = [...(navigator.languages || []), navigator.language, Intl.DateTimeFormat().resolvedOptions().locale];
  for (const locale of locales){
    if (!locale) continue;
    const [base, ...subtags] = locale.toLowerCase().split(/[-_]/);
    const code = base === 'zh' && !subtags.includes('hans') &&
      subtags.some(tag => ['hant', 'tw', 'hk', 'mo'].includes(tag)) ? 'zh-Hant' : base;
    if (supported(code)) return code;
  }
  return 'en';
}
