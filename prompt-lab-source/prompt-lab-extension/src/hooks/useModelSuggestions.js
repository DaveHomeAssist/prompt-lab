import { useEffect, useState } from 'react';
import { cleanTypedTag } from '../lib/tagSuggestions.js';
import { providerConfigured, requestModelText, buildSuggestionPayload, mergeSuggestionLists, parseModelJson } from '../lib/modelAssist.js';

async function defaultCallModel(payload, options) {
  const { callModel } = await import('../api.js');
  return callModel(payload, options);
}

function ideasFromReply(kind, text) {
  const parsed = parseModelJson(text);
  const list = kind === 'title' ? parsed?.titles : parsed?.tags;
  if (!Array.isArray(list)) return [];
  if (kind === 'title') return list.map((item) => String(item || '').trim()).filter((item) => item && item.length <= 80);
  return list.map((item) => cleanTypedTag(item)).filter(Boolean);
}

/**
 * Local ideas render immediately. A configured provider can add more; a
 * failure leaves the local list in place and never applies a suggestion.
 */
export function useModelSuggestions(kind, text, localIdeas = [], { selected = [], limit = 4 } = {}) {
  const [modelIdeas, setModelIdeas] = useState([]);
  const [status, setStatus] = useState('local');
  const selectedKey = selected.join('\u0000');
  useEffect(() => {
    if (!String(text || '').trim() || !providerConfigured()) {
      setModelIdeas((current) => (current.length ? [] : current));
      setStatus((current) => (current === 'local' ? current : 'local'));
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setStatus('asking');
      requestModelText({
        payload: buildSuggestionPayload(kind, text, { selected }),
        callModel: defaultCallModel,
      }).then((result) => {
        if (cancelled) return;
        setModelIdeas(ideasFromReply(kind, result.text));
        setStatus(result.redacted ? 'redacted' : 'model');
      }).catch(() => {
        if (cancelled) return;
        setModelIdeas([]);
        setStatus('local');
      });
    }, 280);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [kind, text, selectedKey, limit]);
  return { ideas: mergeSuggestionLists(localIdeas, modelIdeas, limit), status };
}
